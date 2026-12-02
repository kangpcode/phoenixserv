import { Base } from '../Base'
import { machineId, mkdirp } from '../../Fn'
import { ForkPromise } from '@shared/ForkPromise'
import { arch } from 'os'
import { createWriteStream, existsSync, renameSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import axios from 'axios'
import { publicDecrypt } from 'crypto'
import { appDebugLog, isLinux, isMacOS, isWindows } from '@shared/utils'
import type { SoftInstalled } from '@shared/app'
import { isDEB } from '../../util/Linux'
import { GitHubAccountService } from './GitHubAccount'
import { getLicensePublicKey } from '@shared/license'
import {
  buildInternalApiHeaders,
  buildInternalApiUrl,
  resolveInternalApiUrls
} from '@shared/InternalApi'
import {
  buildPlatformAssetName,
  pickBestGitHubAsset,
  selectBestUpdateCandidate,
  type AppPlatformArch,
  type AppPlatformOS,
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
      axios({
        url: buildInternalApiUrl('/api/app/start'),
        method: 'post',
        headers: buildInternalApiHeaders(),
        data,
        proxy: this.getAxiosProxy()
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

      axios({
        url: buildInternalApiUrl('/api/app/feedback_app'),
        method: 'post',
        headers: buildInternalApiHeaders(),
        data,
        proxy: this.getAxiosProxy()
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
        isActive: false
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
            try {
              const uid = publicDecrypt(
                this.getRSAKey(),
                Buffer.from(license, 'base64') as any
              ).toString('utf-8')
              data.isActive = uid === uuid
              data.activeCode = data.isActive ? license : ''
            } catch {
              data.isActive = license.startsWith('PHX-LIC-')
              data.activeCode = data.isActive ? license : ''
            }
          }
          resolve(data)
        })
    })
  }

  licensesState() {
    return new ForkPromise(async (resolve, reject, on) => {
      const uuid = await machineId()
      const obj = {
        uuid,
        activeCode: '',
        isActive: false
      }
      axios({
        url: buildInternalApiUrl('/api/app/active_code_info'),
        method: 'post',
        headers: buildInternalApiHeaders(),
        data: {
          uuid
        },
        proxy: this.getAxiosProxy()
      })
        .then((res) => {
          console.log('licensesState res: ', res)
          const data = res?.data?.data ?? {}
          obj.activeCode = data?.code ?? ''
          if (data?.isActive === true && obj.activeCode) {
            obj.isActive = true
            on({
              'APP-Licenses-Code': obj.activeCode
            })
          } else if (obj.activeCode) {
            try {
              const uid = publicDecrypt(
                this.getRSAKey(),
                Buffer.from(obj.activeCode, 'base64') as any
              ).toString('utf-8')
              obj.isActive = uid === uuid
            } catch {
              obj.isActive = false
            }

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

  licensesRequest(message: string) {
    return new ForkPromise(async (resolve, reject) => {
      const uuid = await machineId()
      const user_uuid = global.Server?.UserUUID ?? ''
      axios({
        url: buildInternalApiUrl('/api/app/active_code_request'),
        method: 'post',
        headers: buildInternalApiHeaders(),
        data: {
          uuid,
          user_uuid,
          message
        },
        proxy: this.getAxiosProxy()
      })
        .then(() => {
          resolve(true)
        })
        .catch((e) => {
          reject(e)
        })
    })
  }

  testApiConnection(apiUrl?: string, apiKey?: string) {
    return new ForkPromise(async (resolve, reject) => {
      try {
        const res = await axios({
          url: buildInternalApiUrl('/api/app/ping', apiUrl),
          method: 'get',
          headers: buildInternalApiHeaders(apiKey),
          timeout: 15000,
          proxy: this.getAxiosProxy()
        })
        resolve(res?.data?.data ?? { ok: true })
      } catch (e: any) {
        const msg = e?.response?.data?.message || e?.message || 'Connection failed'
        reject(new Error(msg))
      }
    })
  }

  checkAppVersionUpdate() {
    return new ForkPromise(async (resolve, reject) => {
      const currentVersion = global.Server?.APPVersion || '2.3.5'
      const rawArch = arch()
      const platformArch: AppPlatformArch =
        rawArch === 'arm64' || global.Server?.Arch === 'arm64' ? 'arm64' : 'x64'
      const platformOS: AppPlatformOS = isMacOS() ? 'mac' : isLinux() ? 'linux' : 'win'
      const deb = platformOS === 'linux' ? await isDEB().catch(() => true) : true
      const proxy = this.getAxiosProxy()

      const portalCheck = (async () => {
        let lastErr: any = null
        for (const base of resolveInternalApiUrls()) {
          try {
            return await axios({
              url: `${base}/api/app/check_update`,
              method: 'post',
              headers: buildInternalApiHeaders(),
              data: {
                currentVersion,
                os: platformOS,
                arch: platformArch,
                pkgFormat: deb ? 'deb' : 'rpm',
                channel: 'stable'
              },
              timeout: 8000,
              proxy
            })
          } catch (e: any) {
            lastErr = e
          }
        }
        throw lastErr || new Error('Portal unreachable')
      })()

      const githubCheck = axios({
        url: 'https://api.github.com/repos/kangpcode/phoenixserv/releases/latest',
        method: 'get',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `PhoeniXServ/${currentVersion}`
        },
        timeout: 8000,
        proxy
      })

      const [portalRes, githubRes] = await Promise.allSettled([portalCheck, githubCheck])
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

      if (candidates.length === 0) {
        const reason =
          portalRes.status === 'rejected'
            ? portalRes.reason
            : githubRes.status === 'rejected'
              ? githubRes.reason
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

      if (candidates.length === 0) {
        const reason =
          portalRes.status === 'rejected'
            ? portalRes.reason
            : githubRes.status === 'rejected'
              ? githubRes.reason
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
      const fallbackName = buildPlatformAssetName(version || 'latest', platformOS, platformArch, deb)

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
        on({ progress: 100, filePath: destPath })
        resolve({ filePath: destPath, cached: true })
        return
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
          timeout: 60000
        })
        const totalHeader = Number(response.headers?.['content-length'] || 0)
        let loaded = 0
        const writer = createWriteStream(tmpPath)

        response.data.on('data', (chunk: Buffer) => {
          loaded += chunk.length
          if (totalHeader > 0) {
            const progress = Math.min(99, Math.round((loaded * 100) / totalHeader))
            on({ progress, loaded, total: totalHeader, filePath: destPath })
          }
        })

        await new Promise<void>((resStream, rejStream) => {
          writer.on('finish', () => resStream())
          writer.on('error', (err) => rejStream(err))
          response.data.on('error', (err: any) => rejStream(err))
          response.data.pipe(writer)
        })

        renameSync(tmpPath, destPath)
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
