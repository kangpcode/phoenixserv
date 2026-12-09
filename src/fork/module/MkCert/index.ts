import { Base } from '../Base'
import { ForkPromise } from '@shared/ForkPromise'
import { delimiter, dirname, join } from 'path'
import { createWriteStream, existsSync, readdirSync } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { chmod, copyFile, mkdirp, remove, rename } from '@shared/fs-extra'
import {
  binXattrFix,
  brewInfoJson,
  hostAlias,
  versionFilterSame,
  versionLocalFetch
} from '../../Fn'
import { isLocalDevHostname } from '@shared/siteRuntime'
import { versionBinVersion, versionFixed, versionSort } from '../../util/Version'
import TaskQueue from '../../TaskQueue'
import type { AppHost, OnlineVersionItem, SoftInstalled } from '@shared/app'
import { isMacOS, isWindows } from '@shared/utils'
import { trustBrowserCertificates } from '../Host/SSL'
import { inspectCertificateFile, type InspectedCertificate } from '../Host/CertInspector'
import { issueLetsEncryptCert } from '../Host/LetsEncrypt'

const execFileAsync = promisify(execFile)

const MKCERT_FALLBACK_VERSION = 'v1.4.4'

export const getMkCertDownloadUrl = (): string => {
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64'
  if (isWindows()) {
    return `https://github.com/FiloSottile/mkcert/releases/download/${MKCERT_FALLBACK_VERSION}/mkcert-${MKCERT_FALLBACK_VERSION}-windows-${arch}.exe`
  }
  if (isMacOS()) {
    return `https://github.com/FiloSottile/mkcert/releases/download/${MKCERT_FALLBACK_VERSION}/mkcert-${MKCERT_FALLBACK_VERSION}-darwin-${arch}`
  }
  return `https://github.com/FiloSottile/mkcert/releases/download/${MKCERT_FALLBACK_VERSION}/mkcert-${MKCERT_FALLBACK_VERSION}-linux-${arch}`
}

export const buildMkCertArgs = (domains: string[], certFile: string, keyFile: string): string[] => {
  const uniqueDomains = Array.from(new Set(domains.map((d) => d.trim()).filter(Boolean)))
  if (uniqueDomains.length === 0) {
    throw new Error('At least one domain is required to issue an mkcert certificate')
  }
  return ['-cert-file', certFile, '-key-file', keyFile, ...uniqueDomains]
}

export const resolveMkCertBinaryPath = (preferredBin?: string): string | null => {
  if (preferredBin && existsSync(preferredBin)) {
    return preferredBin
  }
  const exe = isWindows() ? 'mkcert.exe' : 'mkcert'
  const appMkcertDir = global.Server?.AppDir ? join(global.Server.AppDir, 'mkcert') : ''
  if (appMkcertDir && existsSync(appMkcertDir)) {
    try {
      const dirs = readdirSync(appMkcertDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => join(appMkcertDir, d.name, exe))
        .filter((f) => existsSync(f))
        .sort()
        .reverse()
      if (dirs[0]) return dirs[0]
    } catch {}
  }
  const sysCandidates = isWindows()
    ? ['C:\\ProgramData\\chocolatey\\bin\\mkcert.exe', 'C:\\Program Files\\mkcert\\mkcert.exe']
    : ['/usr/bin/mkcert', '/usr/local/bin/mkcert', '/opt/homebrew/bin/mkcert']
  const fromPath = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, exe))
  return [...sysCandidates, ...fromPath].find((f) => existsSync(f)) ?? null
}

export const ensureMkCertBinary = async (preferredBin?: string): Promise<string> => {
  const existing = resolveMkCertBinaryPath(preferredBin)
  if (existing) return existing

  const baseAppDir = global.Server?.AppDir || global.Server?.BaseDir
  if (!baseAppDir) {
    throw new Error('mkcert binary not found and PhoeniXServ AppDir is not initialized')
  }
  const exe = isWindows() ? 'mkcert.exe' : 'mkcert'
  const installDir = join(baseAppDir, 'mkcert', MKCERT_FALLBACK_VERSION)
  const targetBin = join(installDir, exe)
  if (existsSync(targetBin)) return targetBin

  const url = getMkCertDownloadUrl()
  const tmpFile = `${targetBin}.download`
  await mkdirp(installDir)
  try {
    const res = await fetch(url, { redirect: 'follow' })
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} downloading mkcert from ${url}`)
    }
    const writer = createWriteStream(tmpFile)
    const reader = res.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          await new Promise<void>((resolve, reject) => {
            writer.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()))
          })
        }
      }
    } finally {
      await new Promise<void>((resolve) => writer.end(() => resolve()))
    }
    await rename(tmpFile, targetBin)
    if (isMacOS()) {
      await binXattrFix(targetBin).catch(() => {})
    }
    if (!isWindows()) {
      await chmod(targetBin, '0755')
    }
    return targetBin
  } catch (err: any) {
    await remove(tmpFile).catch(() => {})
    throw new Error(
      `mkcert is required for local SSL domains but auto-download failed (${err?.message || err}). Install mkcert manually or via Software Management -> mkcert.`
    )
  }
}

class MkCertBase extends Base {
  constructor() {
    super()
    this.type = 'mkcert'
  }

  fetchAllOnlineVersion() {
    return new ForkPromise(async (resolve) => {
      try {
        const all: OnlineVersionItem[] = await this._fetchOnlineVersion('mkcert')
        all.forEach((a: any) => {
          let dir = ''
          let zip = ''
          if (isWindows()) {
            dir = join(global.Server.AppDir!, `mkcert`, a.version, 'mkcert.exe')
            zip = join(global.Server.Cache!, `mkcert-${a.version}`)
            a.appDir = join(global.Server.AppDir!, `mkcert`, a.version)
          } else {
            dir = join(global.Server.AppDir!, `mkcert`, a.version, 'mkcert')
            zip = join(global.Server.Cache!, `mkcert-${a.version}`)
            a.appDir = join(global.Server.AppDir!, `mkcert`, a.version)
          }

          a.zip = zip
          a.bin = dir
          a.downloaded = existsSync(zip)
          a.installed = existsSync(dir)
          a.name = `mkcert-${a.version}`
        })
        resolve(all)
      } catch {
        resolve({})
      }
    })
  }

  allInstalledVersions(setup: any) {
    return new ForkPromise(async (resolve) => {
      let versions: SoftInstalled[] = []
      let all: Promise<SoftInstalled[]>[] = []
      const customDirs = [...(setup?.mkcert?.dirs ?? [])]
      if (isWindows()) {
        all = [versionLocalFetch(customDirs, 'mkcert.exe')]
      } else {
        all = [versionLocalFetch(customDirs, 'mkcert', 'mkcert')]
      }
      Promise.all(all)
        .then(async (list) => {
          versions = list.flat()
          versions = versionFilterSame(versions)
          const all = versions.map((item) =>
            TaskQueue.run(
              versionBinVersion,
              item.bin,
              `"${item.bin}" --version`,
              /(v)(\d+(\.\d+){1,4})(.*?)/g
            )
          )
          return Promise.all(all)
        })
        .then((list) => {
          list.forEach((v, i) => {
            const { error, version } = v
            const num = version
              ? Number(versionFixed(version).split('.').slice(0, 2).join(''))
              : null
            const item = versions[i]

            Object.assign(item, {
              version: version,
              num,
              enable: version !== null,
              error
            })
          })
          resolve(versionSort(versions))
        })
        .catch(() => {
          resolve([])
        })
    })
  }

  async _installSoftHandle(row: any): Promise<void> {
    await remove(row.appDir)
    await mkdirp(row.appDir)
    await copyFile(row.zip, row.bin)

    if (isMacOS()) {
      try {
        await binXattrFix(row.bin)
      } catch {}
    }
    if (!isWindows()) {
      await chmod(row.bin, '0755')
    }
  }

  brewinfo() {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const all: Array<string> = ['mkcert']
        const info = await brewInfoJson(all)
        resolve(info)
      } catch (e) {
        reject(e)
        return
      }
    })
  }

  /**
   * Checks whether mkcert binary is available and returns its version/path/CAROOT.
   */
  checkBin(item?: { mkcertBin?: string }) {
    return new ForkPromise(async (resolve) => {
      const bin = resolveMkCertBinaryPath(item?.mkcertBin)
      if (!bin) {
        resolve({ found: false, bin: '', version: '', caroot: '', caInstalled: false })
        return
      }
      try {
        const [verRes, carootRes] = await Promise.all([
          execFileAsync(bin, ['--version']),
          execFileAsync(bin, ['-CAROOT'])
        ])
        const caroot = carootRes.stdout?.trim() ?? ''
        const rootCA = caroot ? join(caroot, 'rootCA.pem') : ''
        resolve({
          found: true,
          bin,
          version: (verRes.stdout || verRes.stderr || '').trim(),
          caroot,
          caInstalled: Boolean(rootCA && existsSync(rootCA))
        })
      } catch {
        resolve({ found: false, bin, version: '', caroot: '', caInstalled: false })
      }
    })
  }

  /**
   * Returns the path where mkcert stores the root CA files.
   */
  getCAROOT(item?: { mkcertBin?: string }) {
    return new ForkPromise(async (resolve) => {
      const bin = resolveMkCertBinaryPath(item?.mkcertBin) || 'mkcert'
      try {
        const result = await execFileAsync(bin, ['-CAROOT'])
        const caroot = result.stdout?.trim() ?? ''
        const rootCA = caroot ? join(caroot, 'rootCA.pem') : ''
        resolve({
          caroot,
          rootCA,
          installed: Boolean(rootCA && existsSync(rootCA)),
          bin: resolveMkCertBinaryPath(item?.mkcertBin) ?? ''
        })
      } catch {
        resolve({
          caroot: '',
          rootCA: '',
          installed: false,
          bin: resolveMkCertBinaryPath(item?.mkcertBin) ?? ''
        })
      }
    })
  }

  /**
   * Installs the mkcert local CA into OS trust stores and browser NSS databases.
   */
  installCA(item?: { mkcertBin?: string }) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const bin = await ensureMkCertBinary(item?.mkcertBin)
        let installErr: any = null
        try {
          await execFileAsync(bin, ['-install'])
        } catch (err) {
          // On Linux desktop without a TTY, `mkcert -install` creates rootCA.pem and updates
          // user NSS DBs before failing on `sudo update-ca-certificates`. Proceed if rootCA.pem exists.
          installErr = err
        }
        const carootRes = await execFileAsync(bin, ['-CAROOT'])
        const caroot = carootRes.stdout?.trim() ?? ''
        const rootCA = caroot ? join(caroot, 'rootCA.pem') : ''
        if (!rootCA || !existsSync(rootCA)) {
          throw installErr || new Error('mkcert -install failed to generate rootCA.pem')
        }
        await trustBrowserCertificates(rootCA, 'mkcert development CA')
        resolve({
          caroot,
          rootCA,
          installed: true,
          bin
        })
      } catch (err: any) {
        reject(new Error(err?.stderr || err?.message || String(err)))
      }
    })
  }

  /**
   * Issues a locally-trusted TLS certificate via mkcert for one or more domains.
   */
  issueHostCert(item: {
    domains: string[]
    certFile: string
    keyFile: string
    mkcertBin?: string
  }) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const bin = await ensureMkCertBinary(item?.mkcertBin)
        const carootRes = await execFileAsync(bin, ['-CAROOT'])
        const caroot = carootRes.stdout?.trim() ?? ''
        const rootCA = caroot ? join(caroot, 'rootCA.pem') : ''
        if (!rootCA || !existsSync(rootCA)) {
          // -install creates rootCA.pem first; catch sudo exit on Linux GUI and verify file below
          await execFileAsync(bin, ['-install']).catch(() => {})
        }
        if (!rootCA || !existsSync(rootCA)) {
          throw new Error('mkcert could not initialize rootCA.pem in ' + (caroot || 'CAROOT'))
        }
        await trustBrowserCertificates(rootCA, 'mkcert development CA')

        await mkdirp(dirname(item.certFile))
        await mkdirp(dirname(item.keyFile))
        const args = buildMkCertArgs(item.domains, item.certFile, item.keyFile)
        await execFileAsync(bin, args)

        if (!existsSync(item.certFile) || !existsSync(item.keyFile)) {
          throw new Error('mkcert completed without producing certificate files')
        }
        const inspected = inspectCertificateFile(item.certFile)
        if (!inspected.isMkcert && inspected.provider !== 'mkcert') {
          throw new Error(`Certificate was not issued by mkcert CA (issuer: ${inspected.issuer})`)
        }
        resolve({
          cert: item.certFile,
          key: item.keyFile,
          inspected
        })
      } catch (err: any) {
        reject(new Error(err?.stderr || err?.message || String(err)))
      }
    })
  }

  /**
   * Issues an ACMEv2 Let's Encrypt certificate for public domains, or seamlessly
   * delegates local development domains (.local, .test, .localhost) to mkcert.
   */
  issueLetsEncrypt(item: { host: AppHost }) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const domains = hostAlias(item.host)
        const hasLocalDomain = domains.some((d) => isLocalDevHostname(d))
        const hasWildcard = domains.some((d) => d.includes('*'))
        if (hasLocalDomain && !hasWildcard) {
          const baseDir = global.Server.BaseDir!
          const mkcertDir = join(baseDir, 'CA', 'mkcert', `${item.host.id}`)
          const mkRes: any = await this.issueHostCert({
            domains,
            certFile: join(mkcertDir, 'cert.pem'),
            keyFile: join(mkcertDir, 'key.pem')
          })
          resolve({
            cert: mkRes.cert,
            key: mkRes.key,
            reused: false,
            staging: false,
            effectiveProvider: 'mkcert',
            routedToMkcert: true,
            inspected: mkRes.inspected
          })
          return
        }

        const res = await issueLetsEncryptCert(item.host)
        const inspected = inspectCertificateFile(res.crt)
        resolve({
          cert: res.crt,
          key: res.key,
          reused: res.reused,
          staging: res.staging,
          effectiveProvider: 'letsencrypt',
          routedToMkcert: false,
          inspected
        })
      } catch (err: any) {
        reject(new Error(err?.message || String(err)))
      }
    })
  }

  /**
   * Inspects X.509 certificate metadata (issuer provider, SANs, expiry, serial).
   */
  inspectHostCerts(item: { paths: Array<{ id: string | number; cert: string }> }) {
    return new ForkPromise(async (resolve) => {
      const results: Record<string, InspectedCertificate> = {}
      for (const entry of item?.paths ?? []) {
        results[String(entry.id)] = inspectCertificateFile(entry.cert)
      }
      resolve(results)
    })
  }

  getConfigFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    // mkcert is a one-shot CLI tool; PhoeniXServ does not generate or manage config files for it.
    return []
  }

  getLogFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    // mkcert does not keep persistent log files.
    return []
  }
}

export default new MkCertBase()
