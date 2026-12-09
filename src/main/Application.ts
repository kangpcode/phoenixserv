import {
  performanceDiagnosticNow,
  performanceDiagnosticElapsed
} from '@shared/PerformanceDiagnostics'
import { EventEmitter } from 'events'
import { app, BrowserWindow, globalShortcut, safeStorage, session } from 'electron'
import is from 'electron-is'
import WindowManager from './ui/WindowManager'
import MenuManager from './ui/MenuManager'
import TrayManager from './ui/TrayManager'
import { getLanguage, getLocale, logger } from './utils'
import { applyLanguagePayload, I18nT } from '@lang/runtime'
import { ForkManager } from './core/ForkManager'
import AppHelper from './core/AppHelper'
import { WindowsPrivilegeCoordinator } from './core/WindowsPrivilegeCoordinator'
import { WindowsPrivilegeBridge } from './core/WindowsPrivilegeBridge'
import {
  applyWindowsPrivilegeSnapshot,
  isWindowsProcessElevated,
  setWindowsPrivilegeProvider,
  withWindowsPrivilegeInteraction,
  type WindowsPrivilegeSnapshot
} from '@shared/WindowsPrivilege'
import { WINDOWS_ELEVATION_CHOICE_VERSION } from '@shared/WindowsHelperState'
import ScreenManager from './core/ScreenManager'
import AppLog from './core/AppLog'
import { join, resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import AppNodeFnManager from './core/AppNodeFn'
import ServiceProcessManager from './core/ServiceProcess'
import ServiceVersionManager from './core/ServiceVersionManager'
import { AppHelperCheck } from '@shared/AppHelperCheck'
import Helper from '../fork/Helper'
import ConfigManager from './core/ConfigManager'
import MCPConfigManager from './core/MCPConfigManager'
import MCPBridgeManager from './core/MCPBridgeManager'
import { MCPRuntime } from './core/MCPRuntime'
import { PluginMCPRegistry } from './core/PluginMCPRegistry'
import ServerManager from './core/ServerManager'
import IPCHandler from './core/IPCHandler'
import { CheckBrewOrPort } from './utils/CheckBrew'
import { setServerDirectoryPermissionDeniedHandler } from './utils/ServerPath'
import {
  createDeferredHelperInstallRequest,
  type DirectoryPermissionFailureReason
} from './utils/ServerDirectory'
import { reactive, watch } from 'vue'
import { debounce } from '@shared/debounce'
import { LanguageRepository } from './core/LanguageRepository'
import { LanguageCoordinator } from './core/LanguageCoordinator'
import type { LanguageChanged } from '@shared/LanguageProtocol'
import {
  capturerRuntime,
  httpServerRuntime,
  nodePtyRuntime,
  oauthRuntime,
  siteSuckerRuntime
} from './core/lazy/OptionalRuntimes'
import { getElectronResourcePath } from './utils/AppRuntimePath'
import type { TrayAction, TrayPopupSide } from '@shared/Tray'
import PluginManager from './plugins/PluginManager'
import { appDebugLog, isLinux, isWindows } from '@shared/utils'
import { randomUUID } from 'node:crypto'
import {
  logServiceStopBoundary,
  timeServiceStopBoundary,
  withServiceStopDiagnostics
} from '@shared/ServiceStopDiagnostics'

export default class Application extends EventEmitter {
  isReady: boolean = false
  configManager: ConfigManager
  mcpConfigManager: MCPConfigManager
  mcpRuntime?: MCPRuntime
  mcpBridgeManager?: MCPBridgeManager
  menuManager!: MenuManager
  trayManager!: TrayManager
  windowManager!: WindowManager
  mainWindow?: BrowserWindow
  trayWindow?: BrowserWindow
  forkManager?: ForkManager
  languageRepository: LanguageRepository
  languageCoordinator: LanguageCoordinator
  pluginManager: PluginManager

  // Managers extracted in this pass
  private serverManager: ServerManager
  private ipcHandler!: IPCHandler
  private stopPromise?: Promise<void>
  private serverDirectoryInitialization!: Promise<boolean>
  private serverDirectoryRetry?: Promise<boolean>
  // The privilege choice must wait for the main window to mount and finish IPC; a cold start only keeps the pending choice.
  private rendererReady = false
  private windowsPrivilege!: WindowsPrivilegeCoordinator
  private serverDirectoryHelperInstall = createDeferredHelperInstallRequest(
    () => {
      void withWindowsPrivilegeInteraction(true, () => this.retryServerDataDirectory())
    },
    (reason) => this.notifyDataDirectoryFailure(reason)
  )

  constructor() {
    super()
    this.setupInitialConfig()
    this.configManager = new ConfigManager()
    // Wire the provider before the data directory is initialized; startup recovery follows the same split and never installs Helper directly.
    this.windowsPrivilege = new WindowsPrivilegeCoordinator({
      read: () => ({
        method: this.configManager.getConfig('setup.windowsElevationMethod'),
        choiceVersion: this.configManager.getConfig('setup.windowsElevationChoiceVersion')
      }),
      save: (method, version) => this.configManager.setWindowsElevationChoice(method, version),
      elevated: isWindowsProcessElevated,
      onNotificationError: (error) => {
        void appDebugLog('[WindowsPrivilege][notify]', String(error)).catch(() => {})
      },
      publish: (snapshot) => this.publishWindowsPrivilege(snapshot),
      dismiss: (id) => {
        if (!this.mainWindow || this.mainWindow.isDestroyed()) return
        const command = 'APP-Windows-Privilege-Choice-Closed'
        this.windowManager.sendCommandTo(this.mainWindow, command, command, id)
      },
      prompt: (choice) => {
        if (!this.rendererReady || !this.mainWindow || this.mainWindow.isDestroyed()) return false
        void this.windowManager.showWindow('index')
        const command = 'APP-Windows-Privilege-Choice'
        this.windowManager.sendCommandTo(this.mainWindow, command, command, choice)
        return true
      }
    })
    if (isWindows()) {
      setWindowsPrivilegeProvider({
        resolve: async (request) => {
          const method = await this.windowsPrivilege.resolve(request)
          if (method === 'helper' && request.operation === 'helper/ready')
            await this.ensureWindowsHelper(request.interactive)
          return method
        },
        acquire: () => this.windowsPrivilege.acquire(this),
        release: (lease) => this.windowsPrivilege.release(lease, this)
      })
      // Launcher delays before-quit until stop finishes; disposing the coordinator here
      // would make hosts cleanup unable to request UAC. The normal path disposes at the end of doStop with an idempotent fallback on real exit.
      app.once('will-quit', () => this.windowsPrivilege.dispose())
    }
    this.mcpConfigManager = new MCPConfigManager()
    this.mcpBridgeManager = new MCPBridgeManager()
    this.serverManager = new ServerManager(this.configManager)
    this.pluginManager = new PluginManager({
      stopPluginServices: (moduleId) => this.stopPluginServices(moduleId),
      recoverPluginRuntime: (moduleId) =>
        this.forkManager?.reopenPluginWorker(moduleId) ?? Promise.resolve(),
      licenseCheck: process.env.PHOENIXSERV_PLUGIN_SMOKE === '1' ? async () => true : undefined,
      // OS account keychain (Keychain / DPAPI / system keyring) encryption for
      // the plugin install secret, so copying the secret file to another
      // machine yields undecryptable ciphertext. Falls back to plain storage
      // where no system encryption is available.
      // Resolve only when a plugin secret needs encryption/decryption: checking
      // availability itself can prompt for Keychain access on macOS.
      secretProtect: () =>
        safeStorage.isEncryptionAvailable()
          ? {
              encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
              decrypt: (data) => safeStorage.decryptString(Buffer.from(data, 'base64'))
            }
          : undefined
    })
    setServerDirectoryPermissionDeniedHandler((reason) => {
      this.serverDirectoryHelperInstall.notifyPermissionDenied(reason)
    })
    this.serverDirectoryInitialization = this.serverManager.initServerDir().then((ready) => {
      global.Server.DataDirectoryReady = ready
      return ready
    })

    this.languageRepository = new LanguageRepository({
      builtInRoot: resolve(global.Server.Static!, 'lang'),
      customRoot: resolve(global.Server.BaseDir!, '../lang')
    })
    this.languageCoordinator = new LanguageCoordinator({
      repository: this.languageRepository,
      runtime: { apply: applyLanguagePayload },
      persist: (locale) => this.configManager.setConfig('setup.lang', locale),
      setServerLocale: (locale) => {
        global.Server.Lang = locale
      },
      refreshNativeUi: () => {
        this.menuManager?.rebuild()
        if (this.trayManager?.status) {
          this.trayManager.menuChange(this.trayManager.status)
        }
      },
      publish: (message) => this.publishLanguage(message),
      onError: (error) => logger.error('[Language]', error)
    })
  }

  async init() {
    const requestedLocale = getLanguage(this.configManager.getConfig('setup.lang'))
    await this.languageRepository.ready()
    await this.languageCoordinator.initialize(requestedLocale)
    await this.serverDirectoryInitialization
    // Plugin scans may migrate legacy install records using the saved license.
    // Publish it before scanning, rather than after invalidating those records.
    this.serverManager.updateGlobalConfig()
    this.serverManager.setProxy()
    if (isWindows()) this.publishWindowsPrivilege(await this.windowsPrivilege.snapshot())
    await this.pluginManager.refresh().catch((error) => {
      // Keep the application usable; market requests report the registry error
      // instead of advertising an empty, writable installation.
      logger.warn('[PluginManager] unable to load installed plugins', error)
    })
    for (const diagnostic of this.pluginManager.getDiagnostics()) {
      logger.warn('[PluginManager] plugin skipped at startup', diagnostic)
    }
    if (process.env.PHOENIXSERV_PLUGIN_SMOKE === '1') {
      await this.preparePluginRuntimeSmoke()
    }
    ;(global.Server as any).Plugins = this.pluginManager.getForkSnapshot()

    AppNodeFnManager.nativeTheme_watch()
    AppNodeFnManager.configManager = this.configManager

    this.menuManager = new MenuManager()
    this.menuManager.setup()

    this.windowManager = new WindowManager({
      configManager: this.configManager
    })
    this.initWindowManager()

    ScreenManager.initWatch()
    this.trayManager = new TrayManager()
    this.windowManager.trayManager = this.trayManager

    this.ipcHandler = new IPCHandler({
      configManager: this.configManager,
      mcpConfigManager: this.mcpConfigManager,
      mcpBridgeManager: this.mcpBridgeManager,
      windowManager: this.windowManager,
      trayManager: this.trayManager,
      serverManager: this.serverManager,
      languageCoordinator: this.languageCoordinator,
      appNodeFnManager: AppNodeFnManager,
      pluginManager: this.pluginManager,
      onPluginsChanged: () => this.syncPlugins(),
      retryDataDirectory: () => this.retryServerDataDirectory(),
      windowsPrivilege: this.windowsPrivilege
    })

    this.setupEventHandlers()
    this.ipcHandler.init()
    this.initFontAccessPermission()
    this.initAppHelper()
    this.initForkManager()
    if (process.env.PHOENIXSERV_PLUGIN_SMOKE === '1') {
      void this.runPluginRuntimeSmoke()
    }

    if (!is.dev()) {
      this.ipcHandler.handleCommand('app-fork:app', 'App-Start', 'start', this.resolveAppVersion())
    }

    console.log('Application inited !!!')
    return this
  }

  private async publishLanguage(message: LanguageChanged) {
    const command = 'APP-Language-Changed'
    if (this.trayWindow) {
      this.windowManager.sendCommandTo(this.trayWindow, command, command, message.payload)
    }
    if (this.forkManager) {
      void this.forkManager.broadcastLanguage(message).then((results) => {
        if (results.some((result) => !result)) {
          logger.warn('[Language] one or more forks missed the locale acknowledgement')
        }
      })
    }
  }

  private resolveAppVersion(): string {
    const electronVer = app.getVersion()
    if (electronVer && electronVer !== process.versions.electron) {
      return electronVer
    }
    const candidates = [join(app.getAppPath(), 'package.json'), join(process.cwd(), 'package.json')]
    for (const file of candidates) {
      try {
        if (!existsSync(file)) continue
        const pkg = JSON.parse(readFileSync(file, 'utf8'))
        if (pkg?.version && typeof pkg.version === 'string') {
          return pkg.version
        }
      } catch {}
    }
    return electronVer || '0.0.0'
  }

  /**
   * Set up the initial global configuration
   */
  private setupInitialConfig() {
    global.Server = reactive({
      Local: getLocale(),
      APPVersion: this.resolveAppVersion()
    }) as any
    watch(global.Server, debounce(this.sendGlobalServerUpdate, 350).bind(this))
    this.isReady = false
  }

  /**
   * Initialize window manager events
   */
  private initWindowManager() {
    this.windowManager.on('window-resized', (data) => {
      this.storeWindowState(data)
    })
    this.windowManager.on('window-moved', (data) => {
      this.storeWindowState(data)
    })
    this.windowManager.on('window-closed', (data) => {
      this.storeWindowState(data)
    })
  }

  private async stopPluginServices(moduleId: string): Promise<{ stopped: true }> {
    return ServiceProcessManager.runLifecycle(moduleId, 'stop', () =>
      this.stopPluginServicesImpl(moduleId)
    )
  }

  private async stopPluginServicesImpl(moduleId: string): Promise<{ stopped: true }> {
    // statusOf is display-only and hides separately opened companion panels; uninstalling or disabling a plugin must clear both services
    // and companions from the original registration, otherwise a panel that can no longer be managed stays behind after the module code is removed.
    const registered = [...(ServiceProcessManager.servicePID[moduleId] ?? [])].filter(
      ({ pid }) => !!pid
    )
    if (!registered.length) {
      // Dedicated data runtimes have no service PID, but still own their data directory.
      await this.forkManager?.closePluginWorker(moduleId)
      return { stopped: true }
    }
    if (!this.forkManager) throw new Error(`Fork manager is not ready for ${moduleId}`)

    // The module barrier already waited for all previous lifecycle requests; parallel stop and dispatch-generation guards are shared with exit/MCP.
    // Uninstall is allowed only after every item settles; one failure must not remove the module code of the other items.
    const results = await ServiceProcessManager.stopRegisteredInstances([moduleId])
    const failures = results
      .filter(({ status }) => status === 'failed')
      .map(({ pid, error }) => `PID=${pid}: ${error}`)

    if (failures.length || ServiceProcessManager.servicePID[moduleId]?.some(({ pid }) => !!pid)) {
      throw new Error(`Service or companion ${moduleId} is still running: ${failures.join('\n')}`)
    }
    await this.forkManager.closePluginWorker(moduleId)
    return { stopped: true }
  }

  private async preparePluginRuntimeSmoke() {
    if (process.env.PHOENIXSERV_PLUGIN_SMOKE_PHASE !== 'install') return
    const resultPath = process.env.PHOENIXSERV_PLUGIN_SMOKE_RESULT
    try {
      const item = (await this.pluginManager.listCatalog()).find(
        (candidate) => candidate.id === 'runtime-smoke-plugin'
      )
      if (!item?.artifact.sha256) throw new Error('runtime smoke catalog item is missing checksum')
      await this.pluginManager.install({
        id: item.id,
        version: item.version,
        url: item.artifact.url,
        sha256: item.artifact.sha256,
        source: 'official'
      })
      const dataPath = join(global.Server.BaseDir!, 'plugins-data/runtime-smoke-plugin/state.txt')
      await mkdir(resolve(dataPath, '..'), { recursive: true })
      await writeFile(dataPath, 'preserve-me\n')
      if (resultPath) {
        await writeFile(
          resultPath,
          JSON.stringify({ ok: true, phase: 'installed', checkpoints: ['install'] })
        )
      }
      setTimeout(() => app.quit(), 250)
    } catch (error) {
      if (resultPath) {
        await writeFile(
          resultPath,
          JSON.stringify({ ok: false, phase: 'install', checkpoints: [], error: String(error) })
        )
      }
      setTimeout(() => app.quit(), 250)
    }
  }

  private async runPluginRuntimeSmoke() {
    if (process.env.PHOENIXSERV_PLUGIN_SMOKE_PHASE !== 'verify') return
    const resultPath = process.env.PHOENIXSERV_PLUGIN_SMOKE_RESULT
    const checkpoints: string[] = ['install', 'relaunch']
    try {
      await new Promise<void>((resolveReady) => {
        if (this.isReady) {
          resolveReady()
          return
        }
        this.once('ready', () => resolveReady())
        setTimeout(resolveReady, 30_000)
      })
      const routeResult = await this.mainWindow?.webContents.executeJavaScript(
        `(async () => { let routes = []; for (let i = 0; i < 40; i += 1) { const router = window.__PHOENIXSERV_PLUGIN_ROUTER__; routes = router?.getRoutes?.().map((item) => item.path) ?? []; if (routes.includes('/runtime-smoke-plugin')) break; await new Promise((r) => setTimeout(r, 250)); } const route = routes.includes('/runtime-smoke-plugin'); location.hash = '#/runtime-smoke-plugin'; return { hash: location.hash, ready: route === true, routes } })()`,
        true
      )
      if (!routeResult?.ready || !String(routeResult.hash).includes('runtime-smoke-plugin')) {
        throw new Error(`renderer plugin route was not loaded: ${JSON.stringify(routeResult)}`)
      }
      checkpoints.push('renderer-route')

      ;(global.Server as any).Plugins = this.pluginManager.getForkSnapshot()
      const versions = await this.runPluginRuntimeFork('allInstalledVersions', {
        runtime: true
      })
      if (!Array.isArray(versions) || versions[0]?.version !== '1.0.0') {
        throw new Error(`Fork plugin version scan did not return v1: ${JSON.stringify(versions)}`)
      }
      checkpoints.push('fork-version-scan')
      // The smoke check uses the real service registration chain as well: register after start returns the PID and the original stop args, then
      // send stop. If exit starts concurrently it waits for the whole consumer; a failed stop keeps the registration for the exit retry.
      await ServiceProcessManager.runLifecycle('runtime-smoke-plugin', 'start', async () => {
        const startItem = { version: '1.0.0', bin: 'runtime-smoke' }
        const startResult = await this.runPluginRuntimeFork('startService', startItem)
        const pid = startResult?.['APP-Service-Start-PID']
        if (pid) {
          ServiceProcessManager.addPid(
            'runtime-smoke-plugin',
            `${pid}`,
            startResult?.['APP-Service-Start-Item'] ?? startItem,
            startResult?.['APP-Service-Stop-Args'] ?? [{ ...startItem, pid: `${pid}` }]
          )
        }
        const snapshot = pid
          ? ServiceProcessManager.stopSnapshotFor('runtime-smoke-plugin', `${pid}`)
          : undefined
        const stopResult = await this.runPluginRuntimeForkArgs(
          'stopService',
          ...(snapshot?.args ?? [startItem])
        )
        if (snapshot)
          ServiceProcessManager.finishStopSnapshot(
            'runtime-smoke-plugin',
            snapshot,
            (stopResult?.['APP-Service-Stop-PID'] ?? []).map(String)
          )
      })
      checkpoints.push('start-stop')

      // VersionManager data flow (renderer): the static version list must load
      // through brewStore.module(typeFlag).fetchStatic() while the plugin is enabled.
      await this.expectPluginSmokeVersionList('enabled')
      checkpoints.push('version-list')

      await this.pluginManager.update('runtime-smoke-plugin')
      await this.syncPlugins()
      if (
        (await this.pluginManager.listInstalled()).find(
          (item) => item.id === 'runtime-smoke-plugin'
        )?.version !== '2.0.0'
      ) {
        throw new Error('plugin update did not activate v2')
      }
      checkpoints.push('update')

      // Hot reload, no restart: fork dispatch must pick up the updated plugin
      // code (Node import() cache busted), and the renderer route must stay.
      const hotVersions = await this.runPluginRuntimeFork('allInstalledVersions', {
        runtime: true
      })
      if (!Array.isArray(hotVersions) || hotVersions[0]?.version !== '2.0.0') {
        throw new Error(`Fork plugin hot update did not return v2: ${JSON.stringify(hotVersions)}`)
      }
      await this.expectPluginSmokeRoute(true)
      checkpoints.push('hot-fork-update')

      await this.pluginManager.setEnabled('runtime-smoke-plugin', false)
      await this.syncPlugins()
      checkpoints.push('disable')
      // Disabled without restart: fork dispatch must stop resolving the module
      // and the renderer route must disappear.
      await this.expectPluginSmokeForkRejected('allInstalledVersions')
      await this.expectPluginSmokeRoute(false)
      checkpoints.push('hot-disable')
      // Regression guard: while the plugin is disabled, any still-alive caller
      // (a not-yet-unmounted computed, a group card, ...) can recreate the
      // BrewStore module record with isPlugin=false. Re-enable must heal that
      // stale record instead of leaving every fetch on the wrong fork channel.
      await this.poisonPluginSmokeBrewModule()
      checkpoints.push('poison-brew-module')

      await this.pluginManager.setEnabled('runtime-smoke-plugin', true)
      await this.syncPlugins()
      checkpoints.push('re-enable')
      const reenabledVersions = await this.runPluginRuntimeFork('allInstalledVersions', {
        runtime: true
      })
      if (!Array.isArray(reenabledVersions) || reenabledVersions[0]?.version !== '2.0.0') {
        throw new Error(
          `Fork plugin re-enable did not restore dispatch: ${JSON.stringify(reenabledVersions)}`
        )
      }
      await this.expectPluginSmokeRoute(true)
      checkpoints.push('hot-reenable')
      // Re-enabled without restart: the renderer module record was dropped on
      // disable, so the VersionManager fetch path must rebuild it and still
      // load the version list.
      await this.expectPluginSmokeVersionList('re-enabled')
      checkpoints.push('hot-reenable-version-list')
      await this.expectPluginSmokeInstalledList('re-enabled')
      checkpoints.push('hot-reenable-installed-list')

      await this.pluginManager.uninstall('runtime-smoke-plugin')
      await this.syncPlugins()
      checkpoints.push('uninstall')
      await this.expectPluginSmokeForkRejected('allInstalledVersions')
      await this.expectPluginSmokeRoute(false)
      checkpoints.push('hot-uninstall')
      await this.pluginManager.refresh()
      if (
        (await this.pluginManager.listInstalled()).some(
          (item) => item.id === 'runtime-smoke-plugin'
        )
      ) {
        throw new Error('plugin remained installed after uninstall')
      }
      checkpoints.push('pending-cleanup')

      const dataPath = join(global.Server.BaseDir!, 'plugins-data/runtime-smoke-plugin/state.txt')
      if ((await readFile(dataPath, 'utf8')) !== 'preserve-me\n') {
        throw new Error('plugin runtime data was not preserved')
      }
      checkpoints.push('runtime-data-preserved')
      if (resultPath) await writeFile(resultPath, JSON.stringify({ ok: true, checkpoints }))
    } catch (error) {
      if (resultPath)
        await writeFile(
          resultPath,
          JSON.stringify({ ok: false, checkpoints, error: String(error) })
        )
    } finally {
      setTimeout(() => app.quit(), 250)
    }
  }

  private runPluginRuntimeFork(fn: string, item: unknown) {
    return this.runPluginRuntimeForkArgs(fn, item)
  }

  private runPluginRuntimeForkArgs(fn: string, ...args: unknown[]) {
    if (!this.forkManager) return Promise.reject(new Error('Fork manager is not initialized'))
    return new Promise<any>((resolveFork, rejectFork) => {
      this.forkManager!.send('runtime-smoke-plugin', fn, ...args)
        .on(() => {})
        .then((result: any) => {
          if (result?.code === 0) {
            resolveFork(result?.data?.code !== undefined ? result.data.data : result.data)
          } else rejectFork(new Error(result?.msg ?? `Fork ${fn} failed`))
        })
        .catch(rejectFork)
    })
  }

  private async expectPluginSmokeForkRejected(fn: string) {
    let resolved = false
    try {
      await this.runPluginRuntimeFork(fn, { runtime: true })
      resolved = true
    } catch {}
    if (resolved) {
      throw new Error(`Fork ${fn} unexpectedly resolved after the plugin was disabled/removed`)
    }
  }

  private async expectPluginSmokeRoute(expectPresent: boolean) {
    const result = await this.mainWindow?.webContents.executeJavaScript(
      `(async () => { for (let i = 0; i < 40; i += 1) { const router = window.__PHOENIXSERV_PLUGIN_ROUTER__; const routes = router?.getRoutes?.().map((item) => item.path) ?? []; if (routes.includes('/runtime-smoke-plugin') === ${expectPresent}) return { ok: true }; await new Promise((r) => setTimeout(r, 250)); } const router = window.__PHOENIXSERV_PLUGIN_ROUTER__; return { ok: false, routes: router?.getRoutes?.().map((item) => item.path) ?? [] } })()`,
      true
    )
    if (!result?.ok) {
      throw new Error(
        `renderer plugin route hot-sync failed (expectPresent=${expectPresent}): ${JSON.stringify(result)}`
      )
    }
  }

  /**
   * Drives the same renderer data flow the VersionManager static tab uses:
   * brewStore.module(typeFlag).fetchStatic() -> IPC fetchAllOnlineVersion.
   * The localStorage fetchVerion cache is cleared first so the assertion always
   * exercises the live IPC path, not a cached response.
   */
  private async expectPluginSmokeVersionList(label: string) {
    const result = await this.mainWindow?.webContents.executeJavaScript(
      `(async () => {
        try {
          localStorage.removeItem('fetchVerion-runtime-smoke-plugin')
          const storeFn = window.__PHOENIXSERV_PLUGIN_BREW_STORE__
          if (!storeFn) return { ok: false, error: 'BrewStore global missing' }
          const brewStore = storeFn()
          const mod = brewStore.module('runtime-smoke-plugin')
          if (!mod.isPlugin) return { ok: false, error: 'module was not recreated as a plugin module', isPlugin: mod.isPlugin }
          mod.fetchStatic()
          for (let i = 0; i < 40; i += 1) {
            if (!mod.staticFetching) break
            await new Promise((r) => setTimeout(r, 250))
          }
          return { ok: true, count: mod.static.length, fetching: mod.staticFetching }
        } catch (e) {
          return { ok: false, error: String(e) }
        }
      })()`,
      true
    )
    if (!result?.ok || !(result?.count > 0)) {
      throw new Error(
        `renderer plugin version list failed to load (${label}): ${JSON.stringify(result)}`
      )
    }
  }

  /**
   * Simulates the renderer state that caused the disable/re-enable installed
   * version bug: while the plugin is disabled, a still-alive caller recreates
   * the BrewStore module record, and because AppModules no longer contains the
   * plugin the record is created with isPlugin=false.
   */
  private async poisonPluginSmokeBrewModule() {
    const result = await this.mainWindow?.webContents.executeJavaScript(
      `(async () => {
        try {
          const storeFn = window.__PHOENIXSERV_PLUGIN_BREW_STORE__
          if (!storeFn) return { ok: false, error: 'BrewStore global missing' }
          const mod = storeFn().module('runtime-smoke-plugin')
          return { ok: mod.isPlugin === false, isPlugin: mod.isPlugin }
        } catch (e) {
          return { ok: false, error: String(e) }
        }
      })()`,
      true
    )
    if (!result?.ok) {
      throw new Error(`failed to poison brew module while disabled: ${JSON.stringify(result)}`)
    }
  }

  /**
   * After re-enable, the poisoned BrewStore record must be reconciled back to a
   * plugin module and fetchInstalled must go through the plugin fork channel
   * (app-fork:<typeFlag>) again, returning the installed versions.
   */
  private async expectPluginSmokeInstalledList(label: string) {
    const result = await this.mainWindow?.webContents.executeJavaScript(
      `(async () => {
        try {
          const storeFn = window.__PHOENIXSERV_PLUGIN_BREW_STORE__
          if (!storeFn) return { ok: false, error: 'BrewStore global missing' }
          const mod = storeFn().module('runtime-smoke-plugin')
          if (!mod.isPlugin) {
            return { ok: false, error: 'stale module record was not reconciled to a plugin module' }
          }
          mod.installedFetched = false
          await mod.fetchInstalled()
          return { ok: mod.installed.length > 0, count: mod.installed.length }
        } catch (e) {
          return { ok: false, error: String(e) }
        }
      })()`,
      true
    )
    if (!result?.ok) {
      throw new Error(
        `renderer plugin installed list failed to load (${label}): ${JSON.stringify(result)}`
      )
    }
  }

  /**
   * Persist window state
   */
  private storeWindowState(data: any = {}) {
    const state = this.configManager.getConfig('window-state', {})
    const { page, bounds } = data
    const newState = {
      ...state,
      [page]: bounds
    }
    this.configManager.setConfig('window-state', newState)
  }

  /**
   * Initialize the PhoeniXServ Helper
   */
  private initAppHelper() {
    Helper.appHelper = AppHelper

    AppHelper.onStatusMessage((message) => {
      this.handleHelperStatusMessage(message)
    })

    AppHelper.onSuduExecSuccess(() => {
      // The Windows installation holds a lease for the current privilege request; recovering the directory from this callback would take a lease recursively and deadlock.
      if (isWindows()) return
      return this.serverManager.initServerDir().then((ready) => {
        global.Server.DataDirectoryReady = ready
        if (ready && this.mainWindow) {
          this.windowManager.sendCommandTo(
            this.mainWindow!,
            'APP-Data-Directory-Ready',
            'APP-Data-Directory-Ready',
            true
          )
        }
      })
    })
  }

  /** Background only checks health; an interactive request may recover an existing instance and notifies the UI before installing. */
  private async ensureWindowsHelper(interactive = true) {
    if (!interactive || this.windowsPrivilege.isClosing()) {
      // Exit only uses an installed, healthy Helper; closing the window must not start an install/repair flow.
      await AppHelperCheck()
      return
    }
    const lease = await this.windowsPrivilege.acquire(this)
    try {
      // Settings may have changed while the request was queued; re-read the main-process config before preparing so an old request cannot revive the Helper.
      if (
        (await this.windowsPrivilege.resolve({ operation: 'helper/install', interactive })) !==
        'helper'
      )
        throw new Error('Authorization method changed before Helper installation')
      await AppHelper.ensureReady()
    } finally {
      this.windowsPrivilege.release(lease, this)
    }
  }

  /** The main-process config is the single authority; broadcast it to the main window, tray and all forks, never silently change the user method. */
  private publishWindowsPrivilege(snapshot: WindowsPrivilegeSnapshot) {
    applyWindowsPrivilegeSnapshot(snapshot)
    this.forkManager?.broadcastWindowsPrivilege(snapshot)
    const command = 'APP-Windows-Elevation-Method-Changed'
    // The privilege controller is registered on the main window only; the tray gets display data from its own status broadcast.
    for (const win of [this.mainWindow]) {
      if (!win || win.isDestroyed()) continue
      try {
        // A failed send to one window still notifies the rest; every receiver filters stale revisions itself.
        this.windowManager.sendCommandTo(win, command, command, snapshot)
      } catch (error) {
        void appDebugLog('[WindowsPrivilege][publish]', String(error)).catch(() => {})
      }
    }
  }

  private retryServerDataDirectory(): Promise<boolean> {
    if (global.Server.DataDirectoryReady) {
      return Promise.resolve(true)
    }
    if (this.serverDirectoryRetry) {
      return this.serverDirectoryRetry
    }

    this.serverDirectoryHelperInstall.resetRequest()
    const retry = this.serverManager
      .initServerDir()
      .then((ready) => {
        global.Server.DataDirectoryReady = ready
        if (ready && this.mainWindow) {
          this.windowManager.sendCommandTo(
            this.mainWindow,
            'APP-Data-Directory-Ready',
            'APP-Data-Directory-Ready',
            true
          )
        }
        return ready
      })
      .finally(() => {
        if (this.serverDirectoryRetry === retry) {
          this.serverDirectoryRetry = undefined
        }
      })
    this.serverDirectoryRetry = retry
    return retry
  }

  private notifyDataDirectoryFailure(reason: DirectoryPermissionFailureReason) {
    if (!this.mainWindow) {
      return
    }
    const key = 'APP-Data-Directory-Failure'
    this.windowManager.sendCommandTo(this.mainWindow, key, key, { reason })
  }

  /**
   * Handle Helper status messages
   */
  private handleHelperStatusMessage(message: {
    state: string
    reason?: string
    stderr?: string
    installationPerformed?: boolean
  }) {
    // Windows business requests re-check Helper health constantly; a successful check or recovery is not another installation.
    // Switching or repairing the setting is reported as ready by its controller after the response; the first real installation still
    // broadcasts success, keeping the renderer busy filter so settings operations never show two success notices.
    if (isWindows() && message.state === 'checkSuccess' && !message.installationPerformed) return
    if (!this.mainWindow) {
      return
    }

    const key = 'APP-PhoeniXServ-Helper-Notice'
    const messages: Record<string, { code: number; msg: string; status?: string }> = {
      needInstall: { code: 1, msg: I18nT('menu.needInstallHelper') },
      installed: { code: 2, msg: I18nT('menu.waitHelper') },
      installing: { code: 2, msg: I18nT('menu.helperInstalling') },
      installFaild: { code: 1, msg: I18nT('menu.helperInstallFailTips'), status: 'installFaild' },
      checkSuccess: { code: 0, msg: I18nT('menu.helperInstallSuccessTips') }
    }

    const base = messages[message.state]
    if (base) {
      this.windowManager.sendCommandTo(this.mainWindow!, key, key, {
        ...base,
        // The renderer filters notices by the explicit choice; a failure notice no longer triggers an implicit UAC switch.
        status: message.state,
        reason: message.reason,
        ...(message.stderr ? { stderr: message.stderr } : {})
      })
    }
  }

  /**
   * Initialize the fork manager
   */
  private initForkManager() {
    this.forkManager = new ForkManager(getElectronResourcePath('fork.mjs'))
    // Inject the bridge before any worker is created lazily, otherwise early workers cannot wait for the first privilege choice.
    this.forkManager.windowsPrivilegeBridge = new WindowsPrivilegeBridge(
      this.windowsPrivilege,
      (interactive) => this.ensureWindowsHelper(interactive)
    )
    this.forkManager.setLanguageSnapshotProvider(() => this.languageCoordinator.snapshot())
    this.forkManager.on(({ key, info }: { key: string; info: any }) => {
      // Kept for compatibility but no automatic fallback is applied; a mode change only comes from an explicit choice.
      if (key === 'App-Windows-Elevation-Method-Fallback') {
        return
      }
      // A legacy init request only applies to Windows users with a confirmed Helper; no choice or UAC means no install prompt.
      if (key === 'App-Need-Init-PhoeniXServ-Helper') {
        if (
          !isWindows() ||
          (global.Server.WindowsElevationChoiceVersion === WINDOWS_ELEVATION_CHOICE_VERSION &&
            global.Server.WindowsElevationMethod === 'helper')
        )
          AppHelper.needInstall()
        return
      }
      this.windowManager.sendCommandTo(this.mainWindow!, key, key, info)
    })
    ServiceProcessManager.forkManager = this.forkManager

    // Broadcast service state changes to the renderer so starts/stops from elsewhere (MCP / tray / other windows) also reach the UI
    ServiceProcessManager.onStatusChange((status) => {
      if (!this.mainWindow) {
        return
      }
      this.windowManager.sendCommandTo(this.mainWindow, 'APP-MCP-Notify', 'APP-MCP-Notify', {
        type: 'service-status-changed',
        ...status
      })
    })

    // The MCP server needs the forkManager handle; load the implementation only on auto start or the first manual start.
    const pluginMCP = new PluginMCPRegistry(this.forkManager.pluginWorkers, (key, fallback) =>
      this.mcpConfigManager.getConfig(key, fallback)
    )
    pluginMCP.replace(this.pluginManager.getMCPRegistrations())
    this.mcpRuntime = new MCPRuntime(
      this.mcpConfigManager,
      async () => {
        const { default: MCPServer } = await import('./core/MCPServer')
        return new MCPServer(
          this.forkManager!,
          this.mcpConfigManager,
          this.configManager,
          pluginMCP
        )
      },
      pluginMCP
    )
    this.ipcHandler.updateDependencies({
      forkManager: this.forkManager,
      mcpRuntime: this.mcpRuntime
    })
    void this.mcpRuntime.startOnLaunch()

    // MCP notifications go through ServiceVersionManager and are then broadcast to the renderer process
    ServiceVersionManager.onMcpNotify((payload) => {
      if (this.mainWindow) {
        this.windowManager.sendCommandTo(
          this.mainWindow,
          'APP-MCP-Notify',
          'APP-MCP-Notify',
          payload
        )
      }
    })
  }

  /**
   * Set up event handlers
   */
  private setupEventHandlers() {
    // Application command events
    this.ipcHandler.on('application:save-preference', (config) => {
      console.log('application:save-preference.config====>', config)
      this.configManager.setConfig(config)
      this.menuManager.rebuild()
      this.trayManager.setStyle(
        config?.setup?.trayMenuBarStyle ?? (isLinux() ? 'classic' : 'modern')
      )
      this.serverManager.setProxy()
      this.serverManager.updateGlobalConfig()
      this.forkManager?.broadcastServer(global.Server)
    })

    this.ipcHandler.on('application:relaunch', () => {
      this.relaunch()
    })

    this.ipcHandler.on('application:exit', () => {
      console.log('application:exit !!!!!')
      this.windowManager.setWillQuit(true)
      this?.mainWindow?.hide()
      this?.trayWindow?.hide()
      // Cleanup errors must still exit, otherwise the hidden window leaves a zombie process behind.
      this.stop()
        .catch((error) => {
          logger.error('[PhoeniXServ] exit stop error:', error)
        })
        .finally(() => {
          app.exit(0)
          process.exit(0)
        })
    })

    this.ipcHandler.on('application:show', (page) => {
      this.show(page)
    })

    this.ipcHandler.on('application:hide', (page) => {
      this.hide(page)
    })

    this.ipcHandler.on('application:reset', () => {
      this.configManager.reset()
      this.relaunch()
    })

    this.ipcHandler.on(
      'application:change-menu-states',
      (visibleStates, enabledStates, checkedStates) => {
        this.menuManager.updateMenuStates(visibleStates, enabledStates, checkedStates)
      }
    )

    this.ipcHandler.on('application:window-size-change', (size) => {
      console.log('application:window-size-change: ', size)
      this.windowManager
        ?.getFocusedWindow()
        ?.setSize(Math.round(size.width), Math.round(size.height), true)
    })

    this.ipcHandler.on('application:window-open-new', (page) => {
      console.log('application:window-open-new: ', page)
    })

    this.ipcHandler.on('application:renderer-initialized', () => {
      // Delay presenting the choice and restoring the directory so an authorization request never loses its host at startup.
      this.rendererReady = true
      this.windowsPrivilege.present()
      this.serverDirectoryHelperInstall.markReady()
    })
  }

  /**
   * Initialize font access permission
   */
  private initFontAccessPermission() {
    session.defaultSession.setPermissionCheckHandler((webContents, permission: any) => {
      if (permission === 'local-fonts') {
        return true
      }
      return true
    })
    session.defaultSession.setPermissionRequestHandler((webContents, permission: any, callback) => {
      if (permission === 'local-fonts') {
        callback(true)
        return
      }
      callback(true)
    })
  }

  // ===== Window management =====

  start(page: string) {
    this.showPage(page)
    this.mainWindow?.setIgnoreMouseEvents(false)
  }

  showPage(page: string) {
    // A closed window stays referenced here; recreate instead of forwarding to a dead window.
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      void this.windowManager.showWindow(page)
      return
    }
    this.mainWindow = undefined
    AppNodeFnManager.mainWindow = undefined
    // Wait for the new renderer before sending privileged commands to it.
    this.rendererReady = false

    const win = this.windowManager.openWindow(page)
    this.mainWindow = win
    AppNodeFnManager.mainWindow = win

    console.log('showPage checkBrewOrPort !!!')
    CheckBrewOrPort(() => {})

    AppLog.init(this.mainWindow)
    this.sendGlobalServerUpdate()

    win.once('ready-to-show', () => {
      this.isReady = true
      this.emit('ready')
      this.windowManager.sendCommandTo(
        win,
        'APP-Ready-To-Show',
        'APP-Ready-To-Show',
        this.serverManager.getGlobalServer()
      )
    })

    ScreenManager.initWindow(win)
    ScreenManager.repositionAllWindows()
    this.initTrayManager()

    // Update the window references held by the IPC handler
    this.ipcHandler.updateDependencies({
      mainWindow: this.mainWindow,
      trayWindow: this.trayWindow
    })
  }

  /**
   * Send the global server configuration update
   */
  private sendGlobalServerUpdate() {
    if (!this.windowManager || !this.mainWindow || !this.serverManager) {
      return
    }
    this.windowManager.sendCommandTo(
      this.mainWindow!,
      'APP-Update-Global-Server',
      'APP-Update-Global-Server',
      this.serverManager.getGlobalServer()
    )
  }

  private async syncPlugins() {
    await this.pluginManager.refresh()
    ;(global.Server as any).Plugins = this.pluginManager.getForkSnapshot()
    this.mcpRuntime?.plugins?.replace(this.pluginManager.getMCPRegistrations())
    if (this.forkManager) {
      this.forkManager.broadcastServer(this.serverManager.getGlobalServer())
    }
    this.sendGlobalServerUpdate()
  }

  show(page = 'index') {
    if (page === 'index') {
      this.trayManager?.closePopup()
    }
    this.windowManager.showWindow(page)
  }

  hide(page: string) {
    if (page) {
      this.windowManager.hideWindow(page)
    } else {
      this.windowManager.hideAllWindow()
    }
  }

  toggle(page = 'index') {
    this.windowManager.toggleWindow(page)
  }

  closePage(page: string) {
    this.windowManager.destroyWindow(page)
  }

  // ===== Tray management =====

  private initTrayManager() {
    this.trayManager.on('style-changed', (style: 'modern' | 'classic') => {
      console.log('style-changed !!!', style)
      if (style === 'modern') {
        this.setupModernTray()
      } else {
        this.destroyModernTray()
      }
    })

    this.trayManager.on('click', (x, y, arrowOffset, show, side) => {
      this.handleTrayClick(x, y, arrowOffset, show, side)
    })

    this.trayManager.on('double-click', () => {
      this.show('index')
    })

    this.trayManager.on('action', (action: TrayAction, typeFlag?: string) => {
      this.handleTrayAction(action, typeFlag)
    })

    const style =
      this.configManager.getConfig('setup.trayMenuBarStyle') ?? (isLinux() ? 'classic' : 'modern')
    this.trayManager.setStyle(style)
  }

  private setupModernTray() {
    if (!this?.trayWindow) {
      this.trayWindow = this.windowManager.openTrayWindow()
      AppNodeFnManager.trayWindow = this.trayWindow
      this.trayWindow.webContents.once('dom-ready', () => {
        console.log('DOM is ready')
        const command = 'APP:Tray-Store-Sync'
        this.windowManager.sendCommandTo(
          this.trayWindow!,
          command,
          command,
          this.trayManager.status
        )
        const languageCommand = 'APP-Language-Changed'
        this.windowManager.sendCommandTo(
          this.trayWindow!,
          languageCommand,
          languageCommand,
          this.languageCoordinator.snapshot()
        )
        this.trayManager.addModernStyleListener()
        // Sync the popup direction/arrow to the renderer before its first show
        this.trayManager.pushPopupLayout()
      })

      // Update the trayWindow reference held by the IPC handler
      this.ipcHandler.updateDependencies({ trayWindow: this.trayWindow })
    }
  }

  private destroyModernTray() {
    this.windowManager.destroyWindow('tray')
    this.trayWindow = undefined
    AppNodeFnManager.trayWindow = undefined
    this.ipcHandler.updateDependencies({ trayWindow: undefined })
  }

  private handleTrayClick(
    x: number,
    y: number,
    arrowOffset: number,
    show: boolean,
    side: TrayPopupSide
  ) {
    if (show) {
      // Layout sync, move, show and blur-close are all owned by TrayManager
      this.trayManager.openPopup(x, y, side, arrowOffset)
    } else {
      this.trayManager.closePopup()
    }
  }

  private handleTrayAction(action: TrayAction, typeFlag?: string) {
    console.log('TrayManager action: ', action, typeFlag)
    switch (action) {
      case 'exit':
        this.ipcHandler.emit('application:exit')
        break
      case 'show':
        this.ipcHandler.emit('application:show', 'index')
        break
      case 'groupDo':
        this.windowManager.sendCommandTo(
          this.mainWindow!,
          'APP:Tray-Command',
          'APP:Tray-Command',
          'groupDo'
        )
        break
      case 'startupGroupDo':
        this.windowManager.sendCommandTo(
          this.mainWindow!,
          'APP:Tray-Command',
          'APP:Tray-Command',
          'startupGroupDo',
          typeFlag
        )
        break
      case 'switchChange':
        this.windowManager.sendCommandTo(
          this.mainWindow!,
          'APP:Tray-Command',
          'APP:Tray-Command',
          'switchChange',
          typeFlag
        )
        break
    }
  }

  // ===== Application lifecycle =====

  async stop() {
    if (this.stopPromise) {
      return this.stopPromise
    }

    this.stopPromise = this.doStop()
    return this.stopPromise
  }

  private async doStop() {
    // Create a diagnostic id for this exit only; stopPromise still prevents duplicates and no exit state machine or batch protocol is added.
    const quitId = randomUUID()
    const quitStarted = performanceDiagnosticNow()
    const quitData = { quitId }
    logServiceStopBoundary('quit.begin', quitData)
    logger.info('[PhoeniXServ] application stop !!!')
    // Menu exit, app.quit and relaunch share this order; confirmed authorizations stay valid during parallel cleanup.
    this.windowManager?.setWillQuit(true)
    // Old async callbacks of Node functions send IPC directly, so drop their UI targets on exit.
    AppNodeFnManager.mainWindow = undefined
    AppNodeFnManager.trayWindow = undefined
    this.windowsPrivilege.beginShutdown()
    // Close both entry layers synchronously, then wait for the full terminal consumers of accepted requests; in particular a late start PID
    // must be registered before parallel stop can take its final table. Queued requests keep running with an AsyncLocalStorage permit;
    // requests that never chose a privilege method are cancelled and settled by beginShutdown, while chosen ones may finish.
    ServiceProcessManager.beginLifecycleShutdown()
    this.forkManager?.beginServiceLifecycleShutdown()
    await timeServiceStopBoundary('quit.service-drain', quitData, () =>
      ServiceProcessManager.drainLifecycleRequests()
    )
    // Keep the order of the two barriers: service terminal consumers may still dispatch config/hosts requests.
    // Draining forks only after those consumers finish guarantees no old writes flow back during the parallel hosts cleanup.
    await timeServiceStopBoundary('quit.fork-drain', quitData, () =>
      this.forkManager?.drainServiceLifecycleRequests()
    )
    try {
      globalShortcut.unregisterAll()
    } catch (e) {
      console.log('globalShortcut.unregisterAll e: ', e)
    }
    try {
      ScreenManager.destroy()
    } catch (e) {
      console.log('ScreenManager.destroy e: ', e)
    }
    try {
      siteSuckerRuntime.peek()?.destroy()
    } catch (e) {
      console.log('SiteSuckerManager.destroy e: ', e)
    }
    try {
      oauthRuntime.peek()?.cancel()
    } catch (e) {
      console.log('OAuth.cancel e: ', e)
    }
    try {
      nodePtyRuntime.peek()?.exitAllPty()
    } catch (e) {
      console.log('NodePTY.exitAllPty e: ', e)
    }
    try {
      capturerRuntime.peek()?.stopCapturer()
    } catch (e) {
      console.log('Capturer.stopCapturer e: ', e)
    }
    // Gates and drains are done: HTTP/MCP shutdown, service stop and main hosts cleanup are independent.
    // Each task keeps its own timing and error receiver; allSettled waits for all of them, and an unexpected rejection in one task or
    // error log must not tear down the worker/privilege coordinator still used by the other tasks.
    // parallel-cleanup.completed only means the group finished waiting; per-item failures are still recorded in the matching failed log.
    // The synchronous cleanup above (shortcuts/screen/PTY) has no await to overlap, so it keeps running directly.
    try {
      await timeServiceStopBoundary('quit.parallel-cleanup', quitData, () =>
        Promise.allSettled([
          (async () => {
            try {
              await timeServiceStopBoundary('quit.http-stop', quitData, () =>
                httpServerRuntime.peek()?.stopAll()
              )
            } catch (e) {
              console.log('HttpServer.stopAll e: ', e)
            }
          })(),
          (async () => {
            try {
              await timeServiceStopBoundary('quit.mcp-stop', quitData, () =>
                this.mcpRuntime?.stopLoaded()
              )
            } catch (e) {
              console.log('mcpRuntime.stop e: ', e)
            }
          })(),
          (async () => {
            try {
              // Windows services are still killed with regular privileges; hosts UAC is timed separately.
              // Service instances are already parallel, reusing the existing first table and stop-result registration.
              await timeServiceStopBoundary('quit.services-stop', quitData, () =>
                withWindowsPrivilegeInteraction(true, () => this.serverManager.stopServer())
              )
            } catch (e) {
              console.log('serverManager.stopServer e: ', e)
            }
          })(),
          (async () => {
            try {
              // A user-initiated exit may request the chosen UAC; closing forbids new privilege choices.
              // Main-process file operations do not use service workers; the drain closed old hosts writes, so this
              // can overlap with service stop. Diagnostic/interaction context is bound to this branch only.
              await withServiceStopDiagnostics({ module: 'quit-hosts', quitId }, () =>
                timeServiceStopBoundary('quit.hosts-cleanup', quitData, () =>
                  withWindowsPrivilegeInteraction(true, () => this.serverManager.cleanHosts())
                )
              )
            } catch (error) {
              // A cancelled, rejected or unknown UAC still records the real failure and keeps exiting without replaying the write.
              logger.warn('[PhoeniXServ][quit][hosts-cleanup]', error)
            }
          })()
        ])
      )
      try {
        // Service stop depends on workers; destroy also releases the EnvSync provider. Reclaim only after the parallel group
        // settles, so no stop request is truncated or hosts dependency lifecycle changed mid-cleanup.
        await timeServiceStopBoundary('quit.forks-destroy', quitData, () =>
          this.forkManager?.destroy()
        )
      } catch (e) {
        console.log('forkManager.destroy e: ', e)
      }
    } finally {
      // hosts may finish before services; a single hosts branch must not revoke the elevation lease of the other tasks in its
      // finally. Release the exit privilege resources only after the parallel group and fork reclaim are done.
      this.windowsPrivilege.dispose()
    }
    try {
      this.trayManager?.destroy()
    } catch (e) {
      console.log('trayManager.destroy e: ', e)
    }
    // returned only means doStop finished; failures recorded by the original catch are not reported as a full service/hosts success.
    logServiceStopBoundary('quit.returned', {
      quitId,
      durationMs: performanceDiagnosticElapsed(quitStarted)
    })
  }

  relaunch() {
    this.stop()
      .then(() => {
        app.relaunch()
        app.exit()
      })
      .catch((e) => {
        console.log('relaunch e: ', e)
        app.relaunch()
        app.exit()
      })
  }
}
