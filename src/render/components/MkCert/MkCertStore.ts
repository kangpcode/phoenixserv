import { reactiveBind } from '@/util/Index'
import { nextTick, Ref } from 'vue'
import XTerm from '@/util/XTerm'
import IPC from '@/util/IPC'
import { AppHost, AppStore } from '@/store/app'
import type { SoftInstalled } from '@shared/app'
import { handleHost, hostAlias, hostDefaultSSLCert, type HostSSLProvider } from '@/util/Host'
import { MessageError, MessageSuccess } from '@/util/Element'
import { I18nT } from '@lang/index'
import localForage from 'localforage'

const MKCERT_STORE_KEY = 'phoenixserv-mkcert-store'

export interface InspectedHostCert {
  path: string
  exists: boolean
  provider: 'letsencrypt' | 'mkcert' | 'phoenixserv-ca' | 'custom' | 'unknown'
  subject: string
  issuer: string
  validFrom: string
  validTo: string
  daysRemaining: number
  expired: boolean
  serialNumber: string
  fingerprint256: string
  subjectAltName: string
  sans: string[]
  isSelfSigned: boolean
  isLetsEncrypt: boolean
  isMkcert: boolean
  isStaging: boolean
  error?: string
}

class MkCertStore {
  mkcertBin: string = 'mkcert'
  mkcertVersion: string = ''
  caroot: string = ''
  caInstalled: boolean = false
  defaultSSLProvider: HostSSLProvider = 'letsencrypt'
  defaultAcmeEmail: string = ''
  defaultAcmeStaging: boolean = false
  inited: boolean = false
  installing: boolean = false
  installEnd: boolean = false
  issuingHostId: string | number | null = null
  xterm: XTerm | undefined
  editHost?: AppHost | null
  inspectedCerts: Record<string, InspectedHostCert> = {}

  async load() {
    if (this.inited) return
    try {
      const saved: any = await localForage.getItem(MKCERT_STORE_KEY)
      if (saved && typeof saved === 'object') {
        if (saved.mkcertBin) this.mkcertBin = saved.mkcertBin
        if (saved.mkcertVersion) this.mkcertVersion = saved.mkcertVersion
        if (saved.caroot) this.caroot = saved.caroot
        if (typeof saved.caInstalled === 'boolean') this.caInstalled = saved.caInstalled
        if (
          saved.defaultSSLProvider === 'letsencrypt' ||
          saved.defaultSSLProvider === 'mkcert' ||
          saved.defaultSSLProvider === 'phoenixserv-ca'
        ) {
          this.defaultSSLProvider = saved.defaultSSLProvider
        } else {
          this.defaultSSLProvider = 'letsencrypt'
        }
        if (typeof saved.defaultAcmeEmail === 'string') {
          this.defaultAcmeEmail = saved.defaultAcmeEmail
        }
        if (typeof saved.defaultAcmeStaging === 'boolean') {
          this.defaultAcmeStaging = saved.defaultAcmeStaging
        }
      }
    } catch {
      // ignore storage read error and retain defaults
    } finally {
      this.inited = true
    }
  }

  async installCA(domRefOrBin?: Ref<HTMLElement> | string, binPath?: string) {
    if (this.installing) return false
    const resolvedBin =
      typeof domRefOrBin === 'string' ? domRefOrBin : binPath || this.mkcertBin || 'mkcert'
    this.editHost = null
    this.installing = true
    this.installEnd = false
    try {
      const result = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        IPC.send('app-fork:mkcert', 'installCA', { mkcertBin: resolvedBin }).then(
          (key: string, res: any) => {
            IPC.off(key)
            if (res?.code === 0) {
              this.caroot = res.data?.caroot ?? this.caroot
              this.caInstalled = Boolean(res.data?.installed)
              if (res.data?.bin) {
                this.mkcertBin = res.data.bin
              }
              this.save()
              resolve({ ok: true })
            } else {
              resolve({ ok: false, error: res?.msg ?? 'Failed to install mkcert CA' })
            }
          }
        )
      })
      if (result.ok) {
        MessageSuccess(I18nT('base.success'))
        return true
      }
      MessageError(result.error || 'Failed to install mkcert CA')
      return false
    } finally {
      this.installing = false
      this.installEnd = false
    }
  }

  async issueMkCertHost(host: AppHost, binPath?: string) {
    if (this.issuingHostId !== null) return false
    this.issuingHostId = host.id
    const ssl = hostDefaultSSLCert(host, 'mkcert')
    const certFile = ssl.cert
    const keyFile = ssl.key
    const domains = hostAlias(host)
    try {
      const res: any = await new Promise((resolve) => {
        IPC.send('app-fork:mkcert', 'issueHostCert', {
          domains,
          certFile,
          keyFile,
          mkcertBin: binPath || this.mkcertBin
        }).then((key: string, data: any) => {
          IPC.off(key)
          resolve(data)
        })
      })
      if (res?.code !== 0) {
        MessageError(res?.msg ?? 'Failed to issue mkcert certificate')
        return false
      }
      const appStore = AppStore()
      const find = appStore.hosts.find((h) => h.id === host.id)
      if (find) {
        const old = JSON.parse(JSON.stringify(find))
        find.useSSL = true
        find.autoSSL = true
        find.sslProvider = 'mkcert'
        find.ssl = { cert: res.data.cert, key: res.data.key }
        await handleHost(JSON.parse(JSON.stringify(find)), 'edit', old)
      }
      if (res.data?.inspected) {
        this.inspectedCerts[String(host.id)] = res.data.inspected
      } else {
        await this.inspectHosts(appStore.hosts)
      }
      this.fetchCARoot()
      return true
    } finally {
      this.issuingHostId = null
    }
  }

  async issueLetsEncryptHost(host: AppHost) {
    if (this.issuingHostId !== null) return false
    this.issuingHostId = host.id
    try {
      const payloadHost = JSON.parse(JSON.stringify(host)) as AppHost
      payloadHost.sslProvider = 'letsencrypt'
      if (!payloadHost.acmeEmail && this.defaultAcmeEmail) {
        payloadHost.acmeEmail = this.defaultAcmeEmail
      }
      if (payloadHost.acmeStaging === undefined) {
        payloadHost.acmeStaging = this.defaultAcmeStaging
      }
      const res: any = await new Promise((resolve) => {
        IPC.send('app-fork:mkcert', 'issueLetsEncrypt', { host: payloadHost }).then(
          (key: string, data: any) => {
            IPC.off(key)
            resolve(data)
          }
        )
      })
      if (res?.code !== 0) {
        MessageError(res?.msg ?? "Failed to issue Let's Encrypt certificate")
        return false
      }
      const appStore = AppStore()
      const find = appStore.hosts.find((h) => h.id === host.id)
      if (find) {
        const old = JSON.parse(JSON.stringify(find))
        find.useSSL = true
        find.autoSSL = true
        find.sslProvider = res.data?.effectiveProvider || 'letsencrypt'
        find.acmeEmail = payloadHost.acmeEmail
        find.acmeStaging = payloadHost.acmeStaging
        find.ssl = { cert: res.data.cert, key: res.data.key }
        await handleHost(JSON.parse(JSON.stringify(find)), 'edit', old)
      }
      if (res.data?.effectiveProvider === 'mkcert') {
        this.fetchCARoot()
      }
      if (res.data?.inspected) {
        this.inspectedCerts[String(host.id)] = res.data.inspected
      } else {
        await this.inspectHosts(appStore.hosts)
      }
      return true
    } finally {
      this.issuingHostId = null
    }
  }

  async inspectHosts(hosts: AppHost[]) {
    const paths = hosts
      .filter((h) => Boolean(h?.ssl?.cert))
      .map((h) => ({ id: h.id, cert: h.ssl.cert }))
    if (paths.length === 0) {
      this.inspectedCerts = {}
      return
    }
    return new Promise<void>((resolve) => {
      IPC.send('app-fork:mkcert', 'inspectHostCerts', { paths }).then((key: string, res: any) => {
        IPC.off(key)
        if (res?.code === 0 && res?.data) {
          this.inspectedCerts = res.data
        }
        resolve()
      })
    })
  }

  async bindStandardPorts(host: AppHost, serverFlag: 'nginx' | 'apache' | 'caddy' | 'frankenphp') {
    if (this.issuingHostId !== null) return false
    this.issuingHostId = host.id
    try {
      const appStore = AppStore()
      const find = appStore.hosts.find((h) => h.id === host.id)
      if (!find) return false
      const old = JSON.parse(JSON.stringify(find))
      find.port[serverFlag] = 80
      find.port[`${serverFlag}_ssl`] = 443
      await handleHost(JSON.parse(JSON.stringify(find)), 'edit', old)
      return true
    } finally {
      this.issuingHostId = null
    }
  }

  async generateCert(host: AppHost, domRef: Ref<HTMLElement>, binPath: string) {
    if (domRef?.value) {
      return this.issueMkCertHost(host, binPath)
    }
    return this.issueMkCertHost(host, binPath)
  }

  taskConfirm() {
    this.installing = false
    this.installEnd = false
    this.xterm?.destroy()
    delete this.xterm
  }

  taskCancel() {
    this.installing = false
    this.installEnd = false
    this.xterm?.stop()?.then(() => {
      this.xterm?.destroy()
      delete this.xterm
    })
  }

  onMounted(domRef: Ref<HTMLElement | undefined>) {
    if (this.installing && this.xterm && domRef.value) {
      nextTick().then(() => {
        if (domRef.value) {
          this.xterm?.mount(domRef.value).catch()
        }
      })
    }
  }

  onUnmounted() {
    this.xterm?.unmounted?.()
  }

  save() {
    return localForage.setItem(
      MKCERT_STORE_KEY,
      JSON.parse(
        JSON.stringify({
          mkcertBin: this.mkcertBin,
          mkcertVersion: this.mkcertVersion,
          caroot: this.caroot,
          caInstalled: this.caInstalled,
          defaultSSLProvider: this.defaultSSLProvider,
          defaultAcmeEmail: this.defaultAcmeEmail,
          defaultAcmeStaging: this.defaultAcmeStaging
        })
      )
    )
  }

  fetchCARoot(version?: SoftInstalled) {
    IPC.send('app-fork:mkcert', 'getCAROOT', { mkcertBin: version?.bin || this.mkcertBin }).then(
      (key: string, res: any) => {
        IPC.off(key)
        if (res?.code === 0) {
          this.caroot = res.data?.caroot ?? ''
          this.caInstalled = Boolean(res.data?.installed)
          if (res.data?.bin) {
            this.mkcertBin = res.data.bin
          }
        }
      }
    )
  }
}

const mkCertStore = reactiveBind(new MkCertStore())
void mkCertStore.load()

export default mkCertStore
