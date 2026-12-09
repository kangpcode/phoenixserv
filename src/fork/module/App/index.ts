import { Base } from '../Base'
import { machineId, mkdirp } from '../../Fn'
import { ForkPromise } from '@shared/ForkPromise'
import { arch } from 'os'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, join } from 'node:path'
import axios from 'axios'
import { publicDecrypt } from 'crypto'
import { appDebugLog, isLinux, isMacOS, isWindows } from '@shared/utils'
import type { SoftInstalled } from '@shared/app'
import { isDEB } from '../../util/Linux'
import { GitHubAccountService } from './GitHubAccount'
import { getLicensePublicKey } from '@shared/license'
import { requestInternalApi } from '@shared/InternalApi'
import {
  buildPlatformAssetName,
  CLOUD_DEFAULT_DIR,
  normalizeVersionTag,
  parseLatestAppFromRss,
  parseLatestCloudFromRss,
  pickBestGitHubAsset,
  pickLatestGitHubAppRelease,
  selectBestCloudUpdateCandidate,
  selectBestUpdateCandidate,
  type AppPlatformArch,
  type AppPlatformOS,
  type CloudUpdateCandidate,
  type UpdateCandidate
} from '@shared/AppUpdate'

class App extends Base {
  private readonly githubAccount = new GitHubAccountService()

  constructor() {
    super()
  }

  githubUserFetch() {
    return new ForkPromise(async (resolve) => {
      resolve(await this.githubAccount.fetchUser(global.Server.UserUUID ?? ''))
    })
  }

  githubLicenseFetch() {
    return new ForkPromise(async (resolve) => {
      resolve(await this.githubAccount.fetchLicenses(global.Server.UserUUID ?? ''))
    })
  }

  githubLicenseDelete(uuid: string, license: string) {
    return new ForkPromise(async (resolve) => {
      resolve(await this.githubAccount.deleteBinding(global.Server.UserUUID ?? '', uuid, license))
    })
  }

  githubLicenseAdd(uuid: string, license: string) {
    return new ForkPromise(async (resolve) => {
      resolve(await this.githubAccount.addBinding(global.Server.UserUUID ?? '', uuid, license))
    })
  }

  private getRSAKey() {
    return getLicensePublicKey()
  }

  private getInstalledAppVersion(): string {
    const fromGlobal = normalizeVersionTag(global.Server?.APPVersion)
    if (fromGlobal) return fromGlobal
    for (const base of [global.Server?.AppDir, process.cwd()]) {
      if (!base) continue
      const pkgPath = join(base, 'package.json')
      try {
        if (!existsSync(pkgPath)) continue
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
        const ver = normalizeVersionTag(pkg?.version)
        if (ver) return ver
      } catch {}
    }
    return '0.0.0'
  }

  private verifyOfflineLicense(license: string, uuid: string): boolean {
    try {
      const uid = publicDecrypt(this.getRSAKey(), Buffer.from(license, 'base64') as any).toString(
        'utf-8'
      )
      return uid === uuid
    } catch {
      return false
    }
  }

  private requestPortal(options: {
    path: string
    method: 'get' | 'post'
    data?: any
    apiUrl?: string
    apiKey?: string
    timeout?: number
    allowAnonymousFallback?: boolean
  }) {
    return requestInternalApi({
      ...options,
      request: (config) => axios(config),
      proxy: this.getAxiosProxy()
    })
  }

  start(version: string) {
    return new ForkPromise(async (resolve, reject) => {
      const uuid_new = await machineId()
      const uuid = '#########'

      let os = ''
      if (isWindows()) {
        os = `Windows ${arch()}`
      } else if (isMacOS()) {
        os = `macOS ${arch()}`
      } else {
        os = `Linux ${arch()}`
      }

      const data = {
        uuid,
        uuid_new,
        os,
        version
      }

      console.log('data: ', data)
      this.requestPortal({
        path: '/api/app/start',
        method: 'post',
        data
      })
        .then((res) => {
          if (res?.data?.code === 200) {
            const license = res?.data?.data?.license ?? ''
            resolve({
              'APP-Licenses-Code': license
            })
            return
          }

          resolve(true)
        })
        .catch((err) => {
          reject(err)
        })
    })
  }

  feedback(info: any) {
    return new ForkPromise(async (resolve, reject) => {
      const uuid = await machineId()

      const data = {
        uuid,
        ...info
      }

      console.log('data: ', data)

      this.requestPortal({
        path: '/api/app/feedback_app',
        method: 'post',
        data
      })
        .then(() => {
          resolve(true)
        })
        .catch((e) => {
          reject(e)
        })
    })
  }

  licensesInit() {
    return new ForkPromise(async (resolve, reject, on) => {
      let uuid = ''
      try {
        uuid = await machineId()
      } catch (e) {
        appDebugLog(`[machineId][error]`, `${e}`).catch()
      }
      const data = {
        requestSuccess: false,
        uuid,
        activeCode: '',
        isActive: false,
        plan: 'community'
      }

      this.licensesState()
        .then((res) => {
          Object.assign(data, res)
          data.requestSuccess = true
          on({
            'APP-Licenses-Code': data?.activeCode ?? ''
          })
          resolve(data)
        })
        .catch(() => {
          data.requestSuccess = false
          const license = global.Server?.Licenses
          if (license) {
            if (this.verifyOfflineLicense(license, uuid)) {
              data.isActive = true
              data.activeCode = license
            } else {
              data.isActive = license.startsWith('PHX-LIC-')
              data.activeCode = data.isActive ? license : ''
            }
          }
          resolve(data)
        })
    })
  }

  licensesState(apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject, on) => {
      const uuid = await machineId()
      const obj = {
        uuid,
        activeCode: '',
        isActive: false,
        plan: 'community'
      }
      this.requestPortal({
        path: '/api/app/active_code_info',
        method: 'post',
        data: { uuid },
        apiUrl,
        apiKey,
        allowAnonymousFallback: true
      })
        .then((res) => {
          console.log('licensesState res: ', res)
          const data = res?.data?.data ?? {}
          obj.activeCode = data?.code ?? ''
          obj.plan = data?.plan || 'community'
          if (data?.isActive === true && obj.activeCode) {
            obj.isActive = true
            on({
              'APP-Licenses-Code': obj.activeCode
            })
          } else if (obj.activeCode) {
            obj.isActive = this.verifyOfflineLicense(obj.activeCode, uuid)
            on({
              'APP-Licenses-Code': obj.isActive ? obj.activeCode : ''
            })
          } else {
            on({
              'APP-Licenses-Code': ''
            })
          }
          resolve(obj)
        })
        .catch((e) => {
          console.log('licensesState err: ', e)
          reject(e)
        })
    })
  }

  licensesRequest(message: string, apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject) => {
      const uuid = await machineId()
      const user_uuid = global.Server?.UserUUID ?? ''
      this.requestPortal({
        path: '/api/app/active_code_request',
        method: 'post',
        data: {
          uuid,
          user_uuid,
          message
        },
        apiUrl,
        apiKey,
        allowAnonymousFallback: true
      })
        .then(() => {
          resolve(true)
        })
        .catch((e) => {
          reject(e)
        })
    })
  }

  activateLicenseCode(licenseCode: string, apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject, on) => {
      const cleanCode = (licenseCode || '').trim()
      if (!cleanCode) {
        reject(new Error('Kode lisensi tidak boleh kosong'))
        return
      }
      const uuid = await machineId()
      const user_uuid = global.Server?.UserUUID ?? ''

      // Fast path for RSA-signed offline codes matching this device UUID
      if (this.verifyOfflineLicense(cleanCode, uuid)) {
        on({ 'APP-Licenses-Code': cleanCode })
        resolve({ uuid, activeCode: cleanCode, isActive: true })
        return
      }

      this.requestPortal({
        path: '/api/app/license_activate',
        method: 'post',
        data: {
          uuid,
          user_uuid,
          license: cleanCode
        },
        apiUrl,
        apiKey,
        allowAnonymousFallback: true
      })
        .then((res) => {
          const data = res?.data?.data ?? {}
          const activeCode = data?.code || cleanCode
          const isActive = data?.isActive === true && Boolean(activeCode)
          if (!isActive) {
            reject(new Error(res?.data?.message || 'Kode lisensi tidak valid'))
            return
          }
          on({ 'APP-Licenses-Code': activeCode })
          resolve({
            uuid,
            activeCode,
            isActive: true,
            plan: data?.plan
          })
        })
        .catch((e) => {
          reject(e)
        })
    })
  }

  fetchPaymentInfo(apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const res = await this.requestPortal({
          path: '/api/app/payment_info',
          method: 'get',
          apiUrl,
          apiKey,
          timeout: 15000,
          allowAnonymousFallback: true
        })
        resolve(res?.data?.data ?? { manual: true, note: '', accounts: [], plans: [] })
      } catch (e: any) {
        reject(e instanceof Error ? e : new Error('Failed to load payment info'))
      }
    })
  }

  submitPaymentRequest(
    payload: {
      plan: string
      method?: string
      account_id?: string
      amount?: string
      sender_name?: string
      proof_url?: string
      note?: string
    },
    apiUrl?: string,
    apiKey?: string
  ) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const uuid = await machineId()
        const user_uuid = global.Server?.UserUUID ?? ''
        const res = await this.requestPortal({
          path: '/api/app/payment_request',
          method: 'post',
          data: {
            uuid,
            user_uuid,
            ...payload
          },
          apiUrl,
          apiKey,
          timeout: 15000,
          allowAnonymousFallback: true
        })
        resolve(res?.data?.data ?? { ok: true })
      } catch (e: any) {
        reject(e instanceof Error ? e : new Error('Failed to submit payment request'))
      }
    })
  }

  testApiConnection(apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const res = await this.requestPortal({
          path: '/api/app/ping',
          method: 'get',
          apiUrl,
          apiKey,
          timeout: 15000
        })
        resolve(res?.data?.data ?? { ok: true })
      } catch (e: any) {
        reject(e instanceof Error ? e : new Error('Connection failed'))
      }
    })
  }

  checkAppVersionUpdate() {
    return new ForkPromise(async (resolve, reject) => {
      const currentVersion = this.getInstalledAppVersion()
      const rawArch = arch()
      const platformArch: AppPlatformArch =
        rawArch === 'arm64' || global.Server?.Arch === 'arm64' ? 'arm64' : 'x64'
      const platformOS: AppPlatformOS = isMacOS() ? 'mac' : isLinux() ? 'linux' : 'win'
      const deb = platformOS === 'linux' ? await isDEB().catch(() => true) : true
      const proxy = this.getAxiosProxy()

      const portalCheck = this.requestPortal({
        path: '/api/app/check_update',
        method: 'post',
        data: {
          currentVersion,
          os: platformOS,
          arch: platformArch,
          pkgFormat: deb ? 'deb' : 'rpm',
          channel: 'stable'
        },
        timeout: 8000,
        allowAnonymousFallback: true
      })

      const githubCheck = (async () => {
        const headers = {
          Accept: 'application/vnd.github+json',
          'User-Agent': `PhoeniXServ/${currentVersion}`
        }
        try {
          return await axios({
            url: 'https://api.github.com/repos/kangpcode/phoenixserv/releases/latest',
            method: 'get',
            headers,
            timeout: 8000,
            proxy
          })
        } catch {
          const listRes = await axios({
            url: 'https://api.github.com/repos/kangpcode/phoenixserv/releases?per_page=30',
            method: 'get',
            headers,
            timeout: 8000,
            proxy
          })
          const releases = Array.isArray(listRes.data) ? listRes.data : []
          const appRelease = pickLatestGitHubAppRelease(releases)
          if (!appRelease) {
            throw new Error('No GitHub app release found')
          }
          return { data: appRelease }
        }
      })()

      const feedCheck = axios({
        url: 'https://kangpcode.github.io/phoenixserv/rss.xml',
        method: 'get',
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml',
          'User-Agent': `PhoeniXServ/${currentVersion}`
        },
        timeout: 8000,
        proxy
      })

      const [portalRes, githubRes, feedRes] = await Promise.allSettled([
        portalCheck,
        githubCheck,
        feedCheck
      ])
      const candidates: UpdateCandidate[] = []

      if (portalRes.status === 'fulfilled') {
        const payload = portalRes.value?.data?.data
        if (payload?.version) {
          candidates.push({
            version: String(payload.version),
            url: payload.downloadUrl || undefined,
            releaseUrl: payload.releaseUrl || undefined,
            changelogUrl: payload.changelogUrl || undefined,
            notes: payload.notes || '',
            source: 'portal'
          })
        }
      }

      if (githubRes.status === 'fulfilled') {
        const gh = githubRes.value?.data
        const ghVersion = String(gh?.tag_name || gh?.name || '').trim()
        if (ghVersion) {
          const assetUrl = pickBestGitHubAsset(gh?.assets, platformOS, platformArch, deb)
          candidates.push({
            version: ghVersion,
            url: assetUrl,
            releaseUrl: gh?.html_url || undefined,
            notes: typeof gh?.body === 'string' ? gh.body.slice(0, 600) : '',
            source: 'github'
          })
        }
      }

      if (feedRes.status === 'fulfilled') {
        const parsed = parseLatestAppFromRss(String(feedRes.value?.data || ''))
        if (parsed) {
          candidates.push(parsed)
        }
      }

      if (candidates.length === 0) {
        const reason =
          portalRes.status === 'rejected'
            ? portalRes.reason
            : githubRes.status === 'rejected'
              ? githubRes.reason
              : feedRes.status === 'rejected'
                ? feedRes.reason
                : new Error('Unable to reach update servers')
        reject(reason)
        return
      }

      resolve(selectBestUpdateCandidate(currentVersion, candidates, platformOS, platformArch, deb))
    })
  }

  downloadAppUpdate(downloadUrl: string, version: string) {
    return new ForkPromise(async (resolve, reject, on) => {
      if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
        reject(new Error('Invalid update download URL'))
        return
      }

      const rawArch = arch()
      const platformArch: AppPlatformArch =
        rawArch === 'arm64' || global.Server?.Arch === 'arm64' ? 'arm64' : 'x64'
      const platformOS: AppPlatformOS = isMacOS() ? 'mac' : isLinux() ? 'linux' : 'win'
      const deb = platformOS === 'linux' ? await isDEB().catch(() => true) : true
      const fallbackName = buildPlatformAssetName(
        version || 'latest',
        platformOS,
        platformArch,
        deb
      )

      let filename = fallbackName
      try {
        const parsed = new URL(downloadUrl)
        const base = basename(parsed.pathname)
        if (base && /\.(deb|rpm|appimage|exe|dmg|zip)$/i.test(base)) {
          filename = base
        }
      } catch {}

      const cacheDir = global.Server?.Cache || '/tmp'
      await mkdirp(cacheDir)
      const destPath = join(cacheDir, filename)
      const tmpPath = `${destPath}.part`

      if (existsSync(destPath)) {
        let cachedSize = 0
        try {
          cachedSize = statSync(destPath).size
        } catch {}
        if (cachedSize > 0) {
          if (isLinux() && /\.appimage$/i.test(destPath)) {
            try {
              chmodSync(destPath, 0o755)
            } catch {}
          }
          on({ progress: 100, loaded: cachedSize, total: cachedSize, filePath: destPath })
          resolve({ filePath: destPath, cached: true })
          return
        }
        try {
          unlinkSync(destPath)
        } catch {}
      }

      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath)
      } catch {}

      try {
        const response = await axios({
          method: 'get',
          url: downloadUrl,
          proxy: this.getAxiosProxy(),
          responseType: 'stream',
          timeout: 60000,
          headers: {
            'User-Agent': `PhoeniXServ/${global.Server?.APPVersion || '2.5.4'}`
          }
        })
        const contentType = String(response.headers?.['content-type'] || '').toLowerCase()
        if (contentType.includes('text/html')) {
          response.data?.destroy?.()
          throw new Error('Download URL returned an HTML page instead of an installer file')
        }
        const totalHeader = Number(response.headers?.['content-length'] || 0)
        let loaded = 0
        const writer = createWriteStream(tmpPath)

        response.data.on('data', (chunk: Buffer) => {
          loaded += chunk.length
          const progress =
            totalHeader > 0
              ? Math.min(99, Math.round((loaded * 100) / totalHeader))
              : Math.min(95, Math.max(5, Math.round(loaded / (1024 * 1024))))
          on({ progress, loaded, total: totalHeader || loaded, filePath: destPath })
        })

        await new Promise<void>((resStream, rejStream) => {
          writer.on('finish', () => resStream())
          writer.on('error', (err) => rejStream(err))
          response.data.on('error', (err: any) => rejStream(err))
          response.data.pipe(writer)
        })

        renameSync(tmpPath, destPath)
        if (isLinux() && /\.appimage$/i.test(destPath)) {
          try {
            chmodSync(destPath, 0o755)
          } catch {}
        }
        on({ progress: 100, loaded, total: totalHeader || loaded, filePath: destPath })
        resolve({ filePath: destPath, cached: false })
      } catch (e) {
        try {
          if (existsSync(tmpPath)) unlinkSync(tmpPath)
        } catch {}
        reject(e)
      }
    })
  }

  private detectLocalCloudPanel(cloudDir?: string): {
    installed: boolean
    dir: string
    version: string
  } {
    const dir = (cloudDir || '').trim() || CLOUD_DEFAULT_DIR
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
        const ver = normalizeVersionTag(String(pkg?.version || ''))
        if (ver) {
          return { installed: true, dir, version: ver }
        }
      } catch {}
    }
    return { installed: false, dir, version: '' }
  }

  checkCloudVersionUpdate(currentCloudVersion?: string, cloudDir?: string) {
    return new ForkPromise(async (resolve, reject) => {
      const local = this.detectLocalCloudPanel(cloudDir)
      const currentVersion = local.version || normalizeVersionTag(currentCloudVersion) || '1.1.3'
      const proxy = this.getAxiosProxy()

      const appVer = this.getInstalledAppVersion()
      const portalCheck = (async () => {
        try {
          return await this.requestPortal({
            path: '/api/cloud/check_update',
            method: 'post',
            data: {
              currentVersion,
              channel: 'stable'
            },
            timeout: 8000,
            allowAnonymousFallback: true
          })
        } catch {
          const fallbackRes = await this.requestPortal({
            path: '/api/app/check_update',
            method: 'post',
            data: {
              currentVersion: appVer,
              currentCloudVersion: currentVersion,
              channel: 'stable'
            },
            timeout: 8000,
            allowAnonymousFallback: true
          })
          const d = fallbackRes?.data?.data
          const cloudObj =
            d?.cloud || (d?.latestCloudVersion ? { version: d.latestCloudVersion } : null)
          return { data: { data: cloudObj } }
        }
      })()

      const githubCheck = axios({
        url: 'https://api.github.com/repos/kangpcode/phoenixserv/releases?per_page=30',
        method: 'get',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `PhoeniXServ/${appVer}`
        },
        timeout: 8000,
        proxy
      })

      const feedCheck = axios({
        url: 'https://kangpcode.github.io/phoenixserv/rss.xml',
        method: 'get',
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml',
          'User-Agent': `PhoeniXServ/${appVer}`
        },
        timeout: 8000,
        proxy
      })

      const [portalRes, githubRes, feedRes] = await Promise.allSettled([
        portalCheck,
        githubCheck,
        feedCheck
      ])
      const candidates: CloudUpdateCandidate[] = []

      if (portalRes.status === 'fulfilled') {
        const payload = portalRes.value?.data?.data
        if (payload?.version) {
          candidates.push({
            version: String(payload.version),
            url: payload.downloadUrl || undefined,
            releaseUrl: payload.releaseUrl || undefined,
            changelogUrl: payload.changelogUrl || undefined,
            notes: payload.notes || '',
            source: 'portal'
          })
        }
      }

      if (githubRes.status === 'fulfilled') {
        const releases = Array.isArray(githubRes.value?.data) ? githubRes.value.data : []
        const cloudRelease = releases.find(
          (r: any) => !r?.draft && /^phxserv-cloud-v/i.test(String(r?.tag_name || ''))
        )
        if (cloudRelease?.tag_name) {
          candidates.push({
            version: String(cloudRelease.tag_name),
            url: cloudRelease.html_url || undefined,
            releaseUrl: cloudRelease.html_url || undefined,
            notes: typeof cloudRelease.body === 'string' ? cloudRelease.body.slice(0, 600) : '',
            source: 'github'
          })
        }
      }

      if (feedRes.status === 'fulfilled') {
        const parsed = parseLatestCloudFromRss(String(feedRes.value?.data || ''))
        if (parsed) {
          candidates.push(parsed)
        }
      }

      if (candidates.length === 0) {
        const reason =
          portalRes.status === 'rejected'
            ? portalRes.reason
            : githubRes.status === 'rejected'
              ? githubRes.reason
              : feedRes.status === 'rejected'
                ? feedRes.reason
                : new Error('Unable to reach Cloud Panel update servers')
        reject(reason)
        return
      }

      resolve(
        selectBestCloudUpdateCandidate(currentVersion, candidates, local.installed, local.dir)
      )
    })
  }

  updateCloudPanel(cloudDir?: string) {
    return new ForkPromise(async (resolve, reject, on) => {
      const local = this.detectLocalCloudPanel(cloudDir)
      const targetDir = local.dir
      const updateScript = join(targetDir, 'scripts', 'update.sh')
      const hasGit = existsSync(join(targetDir, '.git'))

      if (!existsSync(targetDir) || (!existsSync(updateScript) && !hasGit)) {
        reject(
          new Error(
            `Instalasi lokal phxserv-cloud tidak ditemukan di ${targetDir}. Jalankan perintah update langsung di server Cloud Panel.`
          )
        )
        return
      }

      const cmd = existsSync(updateScript)
        ? `bash "${updateScript}"`
        : 'git fetch --depth 1 origin main && git reset --hard origin/main && npm install --omit=dev && npm run build'

      const child = spawn('bash', ['-lc', cmd], {
        cwd: targetDir,
        env: { ...process.env, CLOUD_DIR: targetDir }
      })

      let output = ''
      const pushLog = (chunk: Buffer) => {
        const text = chunk.toString('utf8')
        output += text
        on({ log: text })
      }

      child.stdout?.on('data', pushLog)
      child.stderr?.on('data', pushLog)

      child.on('error', (err) => {
        reject(err)
      })

      child.on('close', (code) => {
        if (code === 0) {
          const updated = this.detectLocalCloudPanel(targetDir)
          resolve({
            updated: true,
            dir: targetDir,
            version: updated.version || local.version,
            output
          })
          return
        }
        reject(new Error(`Update Cloud Panel gagal (exit code ${code}).\n${output.slice(-800)}`))
      })
    })
  }

  getConfigFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    // App 模块负责启动上报/许可证/更新检查，不管理任何服务的配置文件
    return []
  }

  getLogFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    // App 模块没有独立的运行时日志文件
    return []
  }
}

export default new App()
