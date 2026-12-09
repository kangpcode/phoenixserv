import { ForkPromise } from '@shared/ForkPromise'
import {
  chmod,
  copyFile,
  execPromiseWithEnv,
  hostAlias,
  mkdirp,
  readFile,
  remove,
  writeFile
} from '../../Fn'
import { delimiter, dirname, join } from 'path'
import { existsSync, readdirSync } from 'fs'
import { EOL, homedir } from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import type { AppHost } from '@shared/app'
import { defaultSSLProviderForHost, isLocalDevHostname } from '@shared/siteRuntime'
import Helper from '../../Helper'
import { appDebugLog, isWindows } from '@shared/utils'
import { isAppHelperError } from '@shared/WindowsHelperState'
import { issueLetsEncryptCert } from './LetsEncrypt'
import { inspectCertificateFile, resolveOpenSslBin } from './CertInspector'

// Mutex tail for certificate issuance — see makeAutoSSL. (#700)
let sslQueue: Promise<unknown> = Promise.resolve()

const execFileAsync = promisify(execFile)
const ROOT_CA_NAME = 'PhoeniXServ-Root-CA'

// Chrome/Chromium/Edge on Linux and Firefox on Linux/macOS ignore the OS trust
// store and read their own NSS database, so a CA trusted via
// update-ca-certificates or the macOS keychain still yields
// net::ERR_CERT_AUTHORITY_INVALID there. Import the root CA into every browser
// database we can find. Windows is exempt: certutil fills the Windows store,
// which Chrome/Edge read directly and Firefox imports as an enterprise root.
const findCertutil = (): string | null => {
  const candidates = [
    '/usr/bin/certutil',
    '/usr/local/bin/certutil',
    '/opt/homebrew/bin/certutil',
    '/bin/certutil'
  ]
  const fromPath = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, 'certutil'))
  return [...candidates, ...fromPath].find((file) => existsSync(file)) ?? null
}

// The bundled helper lives inside app.asar, which cannot be executed in place,
// so copy it into the writable data directory once and run it from there.
const bundledCertutil = async (): Promise<string | null> => {
  if (process.platform !== 'linux') return null
  const arch = process.arch === 'x64' ? 'x64' : process.arch === 'arm64' ? 'arm64' : null
  const staticDir = global.Server?.Static
  const baseDir = global.Server?.BaseDir
  if (!arch || !staticDir || !baseDir) return null
  const source = join(staticDir, 'bin', `linux-${arch}`, 'certutil')
  const target = join(baseDir, 'bin', `certutil-${arch}`)
  try {
    if (!existsSync(source)) return null
    if (!existsSync(target)) {
      await mkdirp(dirname(target))
      await copyFile(source, target)
    }
    await chmod(target, 0o755)
    return target
  } catch (e) {
    await appDebugLog('[makeAutoSSL][browser-trust]', `bundled certutil unavailable: ${e}`).catch(
      () => {}
    )
    return null
  }
}

const resolveCertutil = async (): Promise<string | null> =>
  findCertutil() ?? (await bundledCertutil())

// Compare the certificate already stored under the nickname with the current
// root CA so a regenerated CA replaces a stale entry instead of being skipped.
const pemBody = (pem: string): string =>
  pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '')

const isRootCAInstalled = async (
  certutil: string,
  database: string,
  expected: string,
  caName = ROOT_CA_NAME
): Promise<boolean> => {
  try {
    const { stdout } = await execFileAsync(certutil, ['-d', database, '-L', '-n', caName, '-a'])
    const body = pemBody(String(stdout))
    return body.length > 0 && body.includes(expected)
  } catch {
    return false
  }
}

const nssDatabases = (home: string): { dir: string; init: boolean }[] => {
  const databases: { dir: string; init: boolean }[] = []
  // Chromium keeps a single shared database: the legacy path still wins when it
  // exists, while M146+ creates the XDG data directory on a fresh install.
  // macOS Chrome reads the keychain instead, so only Linux has a shared NSS DB.
  if (process.platform === 'linux') {
    const chromiumDbs = [
      join(home, '.pki', 'nssdb'),
      join(home, '.local', 'share', 'pki', 'nssdb'),
      join(home, 'snap', 'chromium', 'common', '.pki', 'nssdb'),
      join(home, 'snap', 'chromium', 'current', '.pki', 'nssdb')
    ]
    const existingDbs = chromiumDbs.filter((dir) => existsSync(join(dir, 'cert9.db')))
    if (existingDbs.length > 0) {
      existingDbs.forEach((dir) => databases.push({ dir, init: false }))
    } else {
      databases.push({ dir: chromiumDbs[0], init: true })
    }
    // Flatpak Chromium-family browsers keep a private database per app id.
    const flatpakRoot = join(home, '.var', 'app')
    if (existsSync(flatpakRoot)) {
      readdirSync(flatpakRoot, { withFileTypes: true }).forEach((entry) => {
        if (!entry.isDirectory()) return
        const dir = join(flatpakRoot, entry.name, '.pki', 'nssdb')
        if (existsSync(join(dir, 'cert9.db'))) databases.push({ dir, init: false })
      })
    }
  }

  const firefoxRoots = [
    join(home, '.mozilla', 'firefox'),
    join(home, '.config', 'mozilla', 'firefox'),
    join(home, 'snap', 'firefox', 'common', '.mozilla', 'firefox'),
    join(home, '.var', 'app', 'org.mozilla.firefox', '.mozilla', 'firefox'),
    join(home, 'Library', 'Application Support', 'Firefox', 'Profiles')
  ]
  firefoxRoots.forEach((root) => {
    if (!existsSync(root)) return
    readdirSync(root, { withFileTypes: true }).forEach((entry) => {
      if (!entry.isDirectory()) return
      const dir = join(root, entry.name)
      if (existsSync(join(dir, 'cert9.db'))) databases.push({ dir, init: false })
    })
  })
  return databases
}

const browserTrustedCAs = new Set<string>()

export const trustBrowserCertificates = async (
  caFile: string,
  caName = ROOT_CA_NAME
): Promise<void> => {
  const cacheKey = `${caName}::${caFile}`
  if (isWindows() || browserTrustedCAs.has(cacheKey)) return
  const certutil = await resolveCertutil()
  if (!certutil) {
    // Nothing to import with; keep the system trust result and record why the
    // browsers still complain so the failure is diagnosable.
    await appDebugLog(
      '[makeAutoSSL][browser-trust]',
      'certutil (libnss3-tools / nss) not found; Chrome on Linux and Firefox keep rejecting the CA'
    ).catch(() => {})
    return
  }
  let expected = ''
  try {
    expected = pemBody(await readFile(caFile, 'utf8'))
  } catch {}

  for (const db of nssDatabases(homedir())) {
    const database = `sql:${db.dir}`
    try {
      if (db.init) {
        await mkdirp(db.dir)
        await execFileAsync(certutil, ['-d', database, '-N', '--empty-password'])
      }
      // Skip databases that already hold this exact root CA (startup runs on
      // every launch); otherwise drop a stale entry with the same nickname.
      if (expected && (await isRootCAInstalled(certutil, database, expected, caName))) continue
      await execFileAsync(certutil, ['-d', database, '-D', '-n', caName]).catch(() => {})
      await execFileAsync(certutil, ['-d', database, '-A', '-t', 'C,,', '-n', caName, '-i', caFile])
      await appDebugLog('[makeAutoSSL][browser-trust]', `trusted ${caName} in ${db.dir}`).catch(
        () => {}
      )
    } catch (e) {
      await appDebugLog('[makeAutoSSL][browser-trust]', `failed for ${db.dir}: ${e}`).catch(
        () => {}
      )
    }
  }
  browserTrustedCAs.add(cacheKey)
}

// Re-import the root CA that already exists on disk into the browser NSS
// databases. Called once on application start so existing installations start
// working without editing a site first.
export const trustRootCAAtStartup = async (): Promise<void> => {
  if (isWindows()) return
  const baseDir = global.Server?.BaseDir
  if (baseDir) {
    const CARoot = join(baseDir, 'CA/PhoeniXServ-Root-CA.crt')
    if (existsSync(CARoot)) {
      await trustBrowserCertificates(CARoot)
    }
  }
  const mkcertRoots = [
    join(homedir(), '.local', 'share', 'mkcert', 'rootCA.pem'),
    join(homedir(), 'Library', 'Application Support', 'mkcert', 'rootCA.pem')
  ]
  for (const mkRoot of mkcertRoots) {
    if (existsSync(mkRoot)) {
      await trustBrowserCertificates(mkRoot, 'mkcert development CA')
    }
  }
}

// 生成证书文件和加入系统信任是两个步骤；Windows 信任取消必须向外传递。
const initCARoot = async (): Promise<boolean> => {
  const CARoot = join(global.Server.BaseDir!, 'CA/PhoeniXServ-Root-CA.crt')
  await Helper.send('host', 'sslAddTrustedCert', dirname(CARoot), 'PhoeniXServ-Root-CA.crt')
  return true
}

export const makeAutoSSL = (host: AppHost): ForkPromise<{ crt: string; key: string } | false> => {
  // Serialize all certificate issuance. Without this, batch site creation
  // (park / Promise.all over many hosts) races on (a) first-time Root CA
  // generation and (b) the shared CA serial (.srl) file, producing a
  // corrupted root CA or duplicate serial numbers. (#700)
  const run = sslQueue.then(() => _makeAutoSSL(host))
  // Keep the queue alive regardless of individual success/failure.
  sslQueue = run.then(
    () => undefined,
    () => undefined
  )
  return new ForkPromise<{ crt: string; key: string } | false>((resolve, reject) => {
    // 保留权限错误终态给站点调用方，避免证书信任被拒绝却仍返回泛化 false。
    run.then(resolve, reject)
  })
}

const _makeAutoSSL = (host: AppHost): ForkPromise<{ crt: string; key: string } | false> => {
  return new ForkPromise(async (resolve, reject) => {
    try {
      const alias = hostAlias(host)
      let provider = host.sslProvider ?? defaultSSLProviderForHost(host)
      const hasLocalDomain = alias.some((d) => isLocalDevHostname(d))
      const hasWildcardDomain = alias.some((d) => d.includes('*'))

      // Local development domains (.local, .test, .localhost, localhost, IPs) cannot be validated
      // by Let's Encrypt HTTP-01 over the public internet; route seamlessly to mkcert instead.
      if (provider === 'letsencrypt' && hasLocalDomain && !hasWildcardDomain) {
        provider = 'mkcert'
        host.sslProvider = 'mkcert'
      }

      if (provider === 'letsencrypt') {
        const leResult = await issueLetsEncryptCert(host)
        host.sslProvider = 'letsencrypt'
        resolve({
          crt: leResult.crt,
          key: leResult.key
        })
        return
      }

      if (provider === 'mkcert') {
        const baseDir = global.Server.BaseDir!
        const mkcertDir = join(baseDir, 'CA', 'mkcert', `${host.id}`)
        const certFile = join(mkcertDir, 'cert.pem')
        const keyFile = join(mkcertDir, 'key.pem')
        const { default: mkcertModule } = await import('../MkCert')
        const mkRes: any = await mkcertModule.issueHostCert({
          domains: alias,
          certFile,
          keyFile
        })
        host.sslProvider = 'mkcert'
        resolve({
          crt: mkRes.cert,
          key: mkRes.key
        })
        return
      }

      const CARoot = join(global.Server.BaseDir!, 'CA/PhoeniXServ-Root-CA.crt')
      const CADir = dirname(CARoot)
      const hostCADir = join(CADir, `${host.id}`)
      const rootCA = join(CADir, 'PhoeniXServ-Root-CA')
      const caFileName = 'PhoeniXServ-Root-CA'

      if (isWindows()) {
        const { bin: openssl, config: resolvedCnf } = await resolveOpenSslBin()
        const opensslCnf = resolvedCnf ?? join(global.Server.AppDir!, 'openssl/openssl.cnf')

        if (!existsSync(CARoot)) {
          await mkdirp(CADir)
          let command = `"${openssl}" genrsa -out ${caFileName}.key 2048`
          await execPromiseWithEnv(command, {
            cwd: CADir
          })
          command = `"${openssl}" req -new -key ${caFileName}.key -out ${caFileName}.csr -sha256 -subj "/CN=${caFileName}" -config "${opensslCnf}"`
          await execPromiseWithEnv(command, {
            cwd: CADir
          })
          const cnf = `basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always,issuer`
          await writeFile(join(CADir, `${caFileName}.cnf`), cnf)
          command = `"${openssl}" x509 -req -in ${caFileName}.csr -signkey ${caFileName}.key -out ${caFileName}.crt -extfile ${caFileName}.cnf -sha256 -days 3650`
          await execPromiseWithEnv(command, {
            cwd: CADir
          })
          if (!existsSync(CARoot)) {
            resolve(false)
            return
          }
        }
        // 已存在 .crt 不等于已信任；每次重试按固定名称查询，再决定是否申请导入。
        // A cancelled trust operation leaves the generated CA on disk. Check
        // trust again on retry instead of treating the existing file as proof.
        const trust: any = await Helper.send('host', 'sslFindCertificate', CADir)
        if (!trust.stdout.includes('PhoeniXServ-Root-CA')) await initCARoot()
        await trustBrowserCertificates(CARoot)

        const hostCAName = `CA-${host.id}`

        if (existsSync(hostCADir)) {
          await remove(hostCADir)
        }
        await mkdirp(hostCADir)
        const ext = `authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature, nonRepudiation, keyEncipherment, dataEncipherment
extendedKeyUsage=serverAuth
subjectKeyIdentifier=hash
subjectAltName=@alt_names

[alt_names]${EOL}${alias
          .map((item, index) => `DNS.${index + 1} = ${item}${EOL}`)
          .join('')}IP.1 = 127.0.0.1${EOL}`
        await writeFile(join(hostCADir, `${hostCAName}.ext`), ext)

        // Call openssl by full path with an explicit cwd instead of mutating
        // the whole fork process working dir via process.chdir (which has a
        // global side effect and races under concurrent issuance). (#700)
        const caKey = join(hostCADir, `${hostCAName}.key`)
        const caCSR = join(hostCADir, `${hostCAName}.csr`)
        let command = `"${openssl}" req -new -newkey rsa:2048 -nodes -keyout "${caKey}" -out "${caCSR}" -sha256 -subj "/CN=${hostCAName}" -config "${opensslCnf}"`
        console.log('command: ', command)
        await execPromiseWithEnv(command, { cwd: hostCADir })

        const caCRT = join(hostCADir, `${hostCAName}.crt`)
        const caEXT = join(hostCADir, `${hostCAName}.ext`)
        command = `"${openssl}" x509 -req -in "${caCSR}" -out "${caCRT}" -extfile "${caEXT}" -CA "${rootCA}.crt" -CAkey "${rootCA}.key" -CAcreateserial -CAserial "${rootCA}.srl" -sha256 -days 3650`
        console.log('command: ', command)
        await execPromiseWithEnv(command, { cwd: hostCADir })

        const crt = join(hostCADir, `${hostCAName}.crt`)
        if (!existsSync(crt)) {
          resolve(false)
          return
        }
        resolve({
          crt,
          key: join(hostCADir, `${hostCAName}.key`)
        })
      } else {
        if (!existsSync(CARoot)) {
          await mkdirp(CADir)
          let command = `openssl genrsa -out ${caFileName}.key 2048;`
          command += `openssl req -new -key ${caFileName}.key -out ${caFileName}.csr -sha256 -subj "/CN=${caFileName}";`
          command += `echo "basicConstraints = critical,CA:TRUE\nkeyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid:always,issuer" > ${caFileName}.cnf;`
          command += `openssl x509 -req -in ${caFileName}.csr -signkey ${caFileName}.key -out ${caFileName}.crt -extfile ${caFileName}.cnf -sha256 -days 3650;`
          await execPromiseWithEnv(command, {
            cwd: CADir
          })
          if (!existsSync(CARoot)) {
            resolve(false)
            return
          }
        }
        const trust: any = await Helper.send('host', 'sslFindCertificate', CADir)
        if (!trust.stdout.includes(caFileName)) await initCARoot()
        await trustBrowserCertificates(CARoot)
        const hostCAName = `CA-${host.id}`
        const hostCADir = join(CADir, `${host.id}`)
        if (existsSync(hostCADir)) {
          await remove(hostCADir)
        }
        await mkdirp(hostCADir)
        const ext = `authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature, nonRepudiation, keyEncipherment, dataEncipherment
extendedKeyUsage=serverAuth
subjectKeyIdentifier=hash
subjectAltName=@alt_names

[alt_names]${EOL}${alias
          .map((item, index) => `DNS.${index + 1} = ${item}${EOL}`)
          .join('')}IP.1 = 127.0.0.1${EOL}`
        await writeFile(join(hostCADir, `${hostCAName}.ext`), ext)

        let command = `openssl req -new -newkey rsa:2048 -nodes -keyout ${hostCAName}.key -out ${hostCAName}.csr -sha256 -subj "/CN=${hostCAName}";`
        command += `openssl x509 -req -in ${hostCAName}.csr -out ${hostCAName}.crt -extfile ${hostCAName}.ext -CA "${rootCA}.crt" -CAkey "${rootCA}.key" -CAcreateserial -CAserial "${rootCA}.srl" -sha256 -days 3650;`
        console.log('makeAutoSSL command: ', command)
        await execPromiseWithEnv(command, {
          cwd: hostCADir
        })
        const crt = join(hostCADir, `${hostCAName}.crt`)
        if (!existsSync(crt)) {
          resolve(false)
          return
        }
        resolve({
          crt,
          key: join(hostCADir, `${hostCAName}.key`)
        })
      }
    } catch (e) {
      void appDebugLog('[makeAutoSSL][error]', `${e}`).catch(() => {})
      console.log('makeAutoSSL error: ', e)
      const alias = hostAlias(host)
      const provider = host.sslProvider ?? defaultSSLProviderForHost(host)
      if (
        provider === 'letsencrypt' ||
        provider === 'mkcert' ||
        (alias.some((d) => isLocalDevHostname(d)) && provider !== 'phoenixserv-ca') ||
        !isWindows() ||
        isAppHelperError(e)
      ) {
        reject(e)
        return
      }
      resolve(false)
    }
  })
}

export { inspectCertificateFile }
