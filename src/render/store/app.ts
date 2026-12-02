import { defineStore } from 'pinia'
import { reactive } from 'vue'
import IPC from '@/util/IPC'
import { I18nT } from '@lang/index'
import EditorBaseConfig, { EditorConfig } from '@/store/module/EditorConfig'
import { MessageError } from '@/util/Element'
import type { AllAppModule } from '@/core/type'
import { HostStore } from '@/components/Host/store'
import type { AppServiceAliasItem } from '@shared/app'
import { shell, app } from '@/util/NodeFn'
import { AsyncComponentShow } from '@/util/AsyncComponent'
import {
  CLOUD_CHANGELOG_URL,
  CLOUD_DEFAULT_DIR,
  CLOUD_INSTALL_CMD,
  CLOUD_UPDATE_CMD,
  PHOENIXSERV_CHANGELOG_URL,
  PHOENIXSERV_RELEASES_PAGE
} from '@shared/AppUpdate'
import {
  DEFAULT_WINDOWS_ELEVATION_METHOD,
  type WindowsElevationMethod
} from '@shared/WindowsHelperState'
import { MODULE_ONBOARDING_VERSION } from '@shared/ModuleOnboarding'

export interface AppHost {
  id: number
  isAppPHPMyAdmin?: boolean
  isTop?: boolean
  isSorting?: boolean
  projectName?: string
  type?: string
  name: string
  alias: string
  useSSL: boolean
  autoSSL: boolean
  projectPort?: number
  subType?: string
  ssl: {
    cert: string
    key: string
  }
  port: {
    nginx: number
    apache: number
    tomcat: number
    nginx_ssl: number
    apache_ssl: number
    caddy: number
    caddy_ssl: number
    tomcat_ssl: number
    frankenphp?: number
    frankenphp_ssl?: number
  }
  nginx: {
    rewrite: string
  }
  url: string
  root: string
  phpVersion?: number
  phpVersionFull?: string
  mark?: string
  bookmark?: string
}

export interface AppServerCurrent {
  version?: string
  bin?: string
  path?: string
  fetching?: boolean
  running?: boolean
  flag?: string
  num?: number
  enable?: boolean
  run?: boolean
}

export type AppShowItem = Partial<Record<AllAppModule | string, boolean>>

type ServerBase = Partial<
  Record<
    AllAppModule,
    {
      current: AppServerCurrent
    }
  >
>

type SetupBase = Partial<
  Record<
    AllAppModule,
    {
      dirs?: Array<string>
      write?: boolean
    }
  >
>

type StateBase = SetupBase & {
  alias?: Record<string, AppServiceAliasItem[]>
  common: {
    showItem: AppShowItem
  }
  hosts: {
    write: boolean
    ipv6?: boolean
  }
  proxy: {
    on: boolean
    fastProxy: string
    proxy: string
  }
  lang: string
  theme?: string
  autoCheck: boolean
  forceStart: boolean
  showAIRobot: boolean
  showTool?: boolean
  consulBrewInitiated?: boolean
  typesenseBrewInitiated?: boolean
  phpBrewInitiated: boolean
  mongodbBrewInitiated: boolean
  currentNodeTool: 'fnm' | 'nvm' | 'default'
  editorConfig: EditorConfig
  autoStartService?: boolean
  autoHide?: boolean
  autoLaunch?: boolean
  license?: string
  user_uuid?: string
  apiUrl?: string
  apiKey?: string
  trayMenuBarStyle?: 'classic' | 'modern'
  windowsElevationMethod?: WindowsElevationMethod
  // 沿用已有应用域设置；没有此标记时 UI 展示“未选择”，不展示旧默认 helper 为已同意。
  windowsElevationChoiceVersion?: number
  appFont?: string
  codeFont?: string
}

interface State {
  asideExpanded: boolean
  envIndex: number
  hosts: Array<AppHost>
  config: {
    moduleOnboardingVersion: number
    server: ServerBase
    password: string
    setup: StateBase
  }
  httpServe: Array<string>
  versionInitiated: boolean
  httpServeService: {
    [k: string]: {
      run: boolean
      port: number
      host: Array<string>
    }
  }
  currentPage: string
  floatBtnShow: boolean
  checkingUpdate: boolean
  downloadingUpdate: boolean
  updateDownloadProgress: number
  updateDownloadedFile: string
  updateDownloadError: string
  updatePopupOpen: boolean
  updateDialogMode: 'app' | 'cloud'
  appVersion: {
    app: string
    online: string
    check: number
    url: string
    releaseUrl?: string
    changelogUrl?: string
    notes?: string
    source?: string
    error?: string
  }
  checkingCloudUpdate: boolean
  updatingCloudPanel: boolean
  cloudUpdateLogs: string
  cloudUpdateError: string
  cloudVersion: {
    current: string
    online: string
    check: number
    installed: boolean
    dir: string
    url: string
    releaseUrl?: string
    changelogUrl?: string
    installCmd: string
    updateCmd: string
    notes?: string
    source?: string
    error?: string
  }
}

const state: State = {
  asideExpanded: true,
  envIndex: 1,
  hosts: [],
  config: {
    moduleOnboardingVersion: MODULE_ONBOARDING_VERSION,
    server: {},
    password: '',
    setup: {
      common: {
        showItem: {} as any
      },
      hosts: {
        write: true
      },
      proxy: {
        on: false,
        fastProxy: '',
        proxy: ''
      },
      lang: '',
      autoCheck: true,
      windowsElevationMethod: DEFAULT_WINDOWS_ELEVATION_METHOD,
      forceStart: false,
      showAIRobot: true,
      phpBrewInitiated: false,
      mongodbBrewInitiated: false,
      editorConfig: EditorBaseConfig,
      currentNodeTool: 'default'
      // SetupBase gained a module-flag index signature for plugin ids; the
      // named keys above legitimately don't match it.
    } as any
  },
  httpServe: [],
  versionInitiated: false,
  httpServeService: {},
  currentPage: '/startup-group',
  floatBtnShow: true,
  checkingUpdate: false,
  downloadingUpdate: false,
  updateDownloadProgress: 0,
  updateDownloadedFile: '',
  updateDownloadError: '',
  updatePopupOpen: false,
  updateDialogMode: 'app',
  appVersion: {
    app: '',
    online: '',
    check: 0,
    url: '',
    releaseUrl: PHOENIXSERV_RELEASES_PAGE,
    changelogUrl: PHOENIXSERV_CHANGELOG_URL,
    notes: '',
    source: 'none',
    error: ''
  },
  checkingCloudUpdate: false,
  updatingCloudPanel: false,
  cloudUpdateLogs: '',
  cloudUpdateError: '',
  cloudVersion: {
    current: '1.1.2',
    online: '1.1.2',
    check: 0,
    installed: false,
    dir: CLOUD_DEFAULT_DIR,
    url: CLOUD_CHANGELOG_URL,
    releaseUrl: PHOENIXSERV_RELEASES_PAGE,
    changelogUrl: CLOUD_CHANGELOG_URL,
    installCmd: CLOUD_INSTALL_CMD,
    updateCmd: CLOUD_UPDATE_CMD,
    notes: '',
    source: 'none',
    error: ''
  }
}

export const AppStore = defineStore('app', {
  state: (): State => state,
  getters: {
    editorConfig(): EditorConfig {
      return this.config.setup.editorConfig
    }
  },
  actions: {
    serverCurrent(flag: AllAppModule): {
      current: AppServerCurrent
    } {
      if (!this.config.server?.[flag]) {
        this.config.server[flag] = reactive({
          current: {}
        })
      }
      return this.config.server[flag]
    },
    UPDATE_SERVER_CURRENT({ flag, data }: { flag: AllAppModule; data: AppServerCurrent }) {
      const server = JSON.parse(JSON.stringify(this.config.server))
      const current = JSON.parse(JSON.stringify(data))
      delete current.note
      if (!server[flag]) {
        server[flag] = {}
      }
      server[flag].current = reactive(current)
      this.config.server = reactive(server)
    },
    UPDATE_HOSTS(hosts: Array<AppHost>) {
      this.hosts.splice(0)
      hosts.forEach((host) => {
        if (!host?.type) {
          host.type = 'php'
        }
        this.hosts.push(reactive(host))
      })
      console.log('UPDATE_HOSTS: ', this.hosts)
    },
    INIT_CONFIG(obj: any) {
      this.config = reactive(obj)
      const editorConfig = this.config.setup.editorConfig
      EditorBaseConfig.init(editorConfig)
      this.config.setup.editorConfig = EditorBaseConfig
    },
    INIT_HTTP_SERVE(obj: any) {
      this.httpServe = reactive(obj)
    },
    initHost() {
      return new Promise((resolve) => {
        IPC.send('app-fork:host', 'hostList').then((key: string, res: any) => {
          IPC.off(key)
          if (res?.code === 0) {
            if (res?.data?.hostBackFile) {
              MessageError(I18nT('base.hostParseErr'))
              shell.showItemInFolder(res?.data?.hostBackFile)
            } else if (res?.data?.host) {
              this.UPDATE_HOSTS(res?.data?.host)
            }
            HostStore.updateCurrentList()
          }
          resolve(true)
        })
      })
    },
    initConfig() {
      return new Promise(async (resolve) => {
        const config = await app.getConfig()
        console.log('initConfig config: ', config)
        if (!config.password) {
          config.password = ''
        }
        this.INIT_CONFIG({
          moduleOnboardingVersion: config?.moduleOnboardingVersion ?? MODULE_ONBOARDING_VERSION,
          server: config.server,
          password: config.password,
          setup: config.setup,
          showTour: config?.showTour ?? true
        })
        this.INIT_HTTP_SERVE(config.httpServe ?? [])
        app
          .getVersion()
          .then((ver: string) => {
            if (ver) {
              if (window.Server) {
                window.Server.APPVersion = ver
              }
              if (!this.appVersion.app) {
                this.appVersion.app = ver
              }
            }
          })
          .catch(() => {})
        if (this.config.setup?.autoCheck) {
          this.checkUpdate(true)
        }
        resolve(true)
      })
    },
    saveConfig() {
      return new Promise((resolve) => {
        const server = JSON.parse(JSON.stringify(this.config.server))
        Object.values(server).forEach((item: any) => {
          if (item?.current) {
            delete item.current.note
          }
        })
        const setup = JSON.parse(JSON.stringify(this.config.setup))
        const args = JSON.parse(
          JSON.stringify({
            moduleOnboardingVersion: this.config.moduleOnboardingVersion,
            server,
            password: this.config.password,
            setup,
            httpServe: this.httpServe
          })
        )
        IPC.send('application:save-preference', args).then((key: string) => {
          IPC.off(key)
          resolve(true)
        })
      })
    },
    chechAutoHide() {
      const auto = this.config.setup?.autoHide
      if (auto === true) {
        IPC.send('APP:Auto-Hide').then((key: string) => {
          IPC.off(key)
        })
      }
    },
    checkUpdate(isAutoCheck?: boolean) {
      if (this.checkingUpdate) {
        return
      }
      this.checkingUpdate = true
      IPC.send('app-fork:app', 'checkAppVersionUpdate').then((key: string, res?: any) => {
        IPC.off(key)
        this.checkingUpdate = false
        if (res?.code === 0 && res?.data) {
          this.appVersion = {
            ...res.data,
            error: ''
          }
          const skipped = localStorage.getItem('phoenixserv-skip-update-version') || ''
          if (isAutoCheck) {
            if (
              this.appVersion.check > 0 &&
              this.appVersion.online &&
              this.appVersion.online !== skipped &&
              !this.updatePopupOpen
            ) {
              this.openUpdateDialog()
            }
            return
          }
          this.openUpdateDialog('app')
        } else {
          const installed = window.Server?.APPVersion || this.appVersion?.app || ''
          const errMsg = res?.msg || I18nT('base.fail')
          this.appVersion = {
            app: installed,
            online: this.appVersion?.online || '',
            check: 0,
            url: PHOENIXSERV_RELEASES_PAGE,
            releaseUrl: PHOENIXSERV_RELEASES_PAGE,
            changelogUrl: PHOENIXSERV_CHANGELOG_URL,
            notes: '',
            source: 'none',
            error: errMsg
          }
          if (!isAutoCheck) {
            this.openUpdateDialog('app')
          }
        }
      })
    },
    checkCloudUpdate(isAutoCheck?: boolean, cloudDir?: string) {
      if (this.checkingCloudUpdate) {
        return
      }
      this.checkingCloudUpdate = true
      const currentCloud =
        localStorage.getItem('phoenixserv-cloud-version') || this.cloudVersion?.current || '1.1.2'
      const targetDir =
        (cloudDir ?? localStorage.getItem('phoenixserv-cloud-dir') ?? '').trim() ||
        CLOUD_DEFAULT_DIR
      if (cloudDir !== undefined) {
        localStorage.setItem('phoenixserv-cloud-dir', targetDir)
      }
      IPC.send('app-fork:app', 'checkCloudVersionUpdate', currentCloud, targetDir).then(
        (key: string, res?: any) => {
          IPC.off(key)
          this.checkingCloudUpdate = false
          if (res?.code === 0 && res?.data) {
            this.cloudVersion = {
              ...res.data,
              error: ''
            }
            if (res.data.installed && res.data.current) {
              localStorage.setItem('phoenixserv-cloud-version', res.data.current)
            }
            if (!isAutoCheck) {
              this.openUpdateDialog('cloud')
            }
          } else {
            const errMsg = res?.msg || I18nT('base.fail')
            this.cloudVersion = {
              ...this.cloudVersion,
              current: currentCloud,
              check: 0,
              dir: targetDir,
              source: 'none',
              error: errMsg
            }
            if (!isAutoCheck) {
              this.openUpdateDialog('cloud')
            }
          }
        }
      )
    },
    runCloudPanelUpdate(cloudDir?: string) {
      if (this.updatingCloudPanel) {
        return
      }
      this.updatingCloudPanel = true
      this.cloudUpdateLogs = ''
      this.cloudUpdateError = ''
      const targetDir =
        (cloudDir ?? this.cloudVersion?.dir ?? '').trim() || CLOUD_DEFAULT_DIR
      IPC.send('app-fork:app', 'updateCloudPanel', targetDir).then((key: string, res?: any) => {
        if (res?.code === 200) {
          const line = String(res?.msg?.log || '')
          if (line) {
            this.cloudUpdateLogs += line
          }
          return
        }
        IPC.off(key)
        this.updatingCloudPanel = false
        if (res?.code === 0 && res?.data?.updated) {
          const nextVer = res.data.version || this.cloudVersion.online || this.cloudVersion.current
          localStorage.setItem('phoenixserv-cloud-version', nextVer)
          this.cloudVersion = {
            ...this.cloudVersion,
            current: nextVer,
            check: 0,
            installed: true,
            dir: res.data.dir || targetDir,
            error: ''
          }
        } else {
          const errMsg = res?.msg || I18nT('base.fail')
          this.cloudUpdateError = errMsg
          MessageError(errMsg)
        }
      })
    },
    openUpdateDialog(mode: 'app' | 'cloud' = 'app') {
      this.updateDialogMode = mode
      if (this.updatePopupOpen) return
      this.updatePopupOpen = true
      import('@/components/About/update.vue')
        .then((res) => AsyncComponentShow(res.default))
        .catch(() => {
          this.updatePopupOpen = false
        })
    },
    skipUpdateVersion(version?: string) {
      const target = version || this.appVersion?.online
      if (target) {
        localStorage.setItem('phoenixserv-skip-update-version', target)
      }
    },
    downloadAndInstallUpdate() {
      if (this.downloadingUpdate || !this.appVersion?.url) {
        return
      }
      this.downloadingUpdate = true
      this.updateDownloadProgress = 0
      this.updateDownloadError = ''
      this.updateDownloadedFile = ''
      IPC.send(
        'app-fork:app',
        'downloadAppUpdate',
        this.appVersion.url,
        this.appVersion.online
      ).then((key: string, res?: any) => {
        if (res?.code === 200) {
          const pct = Number(res?.msg?.progress ?? 0)
          if (!Number.isNaN(pct)) {
            this.updateDownloadProgress = pct
          }
          return
        }
        IPC.off(key)
        this.downloadingUpdate = false
        if (res?.code === 0 && res?.data?.filePath) {
          this.updateDownloadProgress = 100
          this.updateDownloadedFile = res.data.filePath
          shell
            .openPath(res.data.filePath)
            .then((openErr) => {
              if (openErr) {
                shell.showItemInFolder(res.data.filePath)
              }
            })
            .catch(() => {
              shell.showItemInFolder(res.data.filePath)
            })
        } else {
          const errMsg = res?.msg || I18nT('base.fail')
          this.updateDownloadError = errMsg
          MessageError(errMsg)
        }
      })
    }
  }
})
