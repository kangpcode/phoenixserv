import {
  performanceDiagnosticNow,
  performanceDiagnosticElapsed
} from '@shared/PerformanceDiagnostics'
import { ipcMain, shell, app } from 'electron'
import { EventEmitter } from 'events'
import { isMacOS, isWindows, isLinux } from '@shared/utils'
import { execPromiseSudo } from '@shared/child-process'
import AppHelper from './AppHelper'
import { AppHelperCheck } from '@shared/AppHelperCheck'
import {
  buildHelperCheckResponse,
  WINDOWS_ELEVATION_CHOICE_VERSION
} from '@shared/WindowsHelperState'
import type { WindowsPrivilegeCoordinator } from './WindowsPrivilegeCoordinator'
import { withWindowsPrivilegeInteraction } from '@shared/WindowsPrivilege'
import {
  isWindowsPathCommand,
  logWindowsPath,
  withWindowsPathDiagnostics
} from '@shared/WindowsPathDiagnostics'
import { timeOperationSync } from '@shared/OperationTiming'
import ConfigManager from './ConfigManager'
import type MCPConfigManager from './MCPConfigManager'
import type { MCPRuntime } from './MCPRuntime'
import type MCPBridgeManager from './MCPBridgeManager'
import type WindowManager from '../ui/WindowManager'
import type TrayManager from '../ui/TrayManager'
import type { ForkManager } from './ForkManager'
import type { AppNodeFn } from './AppNodeFn'
import type ServerManager from './ServerManager'
import type { BrowserWindow } from 'electron'
import type AppNodeFnManager from './AppNodeFn'
import ServiceProcessManager from './ServiceProcess'
import {
  serviceLifecycleAction,
  isServiceLifecycleContextExpired,
  captureServiceLifecycleValidity
} from './ServiceLifecycle'
import ServiceVersionManager from './ServiceVersionManager'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, readFileSync } from 'node:fs'
import { CheckBrewOrPort } from '../utils/CheckBrew'
import type { LanguageCoordinator } from './LanguageCoordinator'
import type PluginManager from '../plugins/PluginManager'
import {
  capturerRuntime,
  httpServerRuntime,
  mcpAuditRuntime,
  nodePtyRuntime,
  oauthRuntime,
  siteSuckerRuntime,
  syncCapturerConfig
} from './lazy/OptionalRuntimes'

export interface IPCHandlerDependencies {
  configManager: ConfigManager
  mcpConfigManager?: MCPConfigManager
  mcpRuntime?: MCPRuntime
  mcpBridgeManager?: MCPBridgeManager
  windowManager: WindowManager
  trayManager: TrayManager
  forkManager?: ForkManager
  serverManager: ServerManager
  languageCoordinator: LanguageCoordinator
  mainWindow?: BrowserWindow
  trayWindow?: BrowserWindow
  appNodeFnManager: typeof AppNodeFnManager
  pluginManager?: PluginManager
  onPluginsChanged?: () => Promise<void> | void
  retryDataDirectory?: () => Promise<boolean>
  windowsPrivilege?: WindowsPrivilegeCoordinator
}

export default class IPCHandler extends EventEmitter {
  private deps: IPCHandlerDependencies
  private capturerConfig?: any
  private pluginRecovery?: Promise<void>

  constructor(dependencies: IPCHandlerDependencies) {
    super()
    this.deps = dependencies
  }

  private loadCapturer() {
    return capturerRuntime.load().then((capturer) => {
      if (this.capturerConfig) capturer.configUpdate(this.capturerConfig)
      return capturer
    })
  }

  private loadNodePty() {
    return nodePtyRuntime.load().then((nodePty) => {
      nodePty.onSendCommand((command: string, ...args: any[]) => {
        if (this.deps.mainWindow) {
          this.deps.windowManager.sendCommandTo(this.deps.mainWindow, command, ...args)
        }
      })
      return nodePty
    })
  }

  private loadSiteSucker() {
    return siteSuckerRuntime.load().then((siteSucker) => {
      siteSucker.setCallback((link: any) => this.handleSiteSuckerLink(link))
      return siteSucker
    })
  }

  private handleSiteSuckerLink(link: any) {
    if (!this.deps.mainWindow) return
    if (link === 'window-close') {
      this.deps.windowManager.sendCommandTo(
        this.deps.mainWindow,
        'App-SiteSucker-Link-Stop',
        'App-SiteSucker-Link-Stop',
        true
      )
      return
    }
    this.deps.windowManager.sendCommandTo(
      this.deps.mainWindow,
      'App-SiteSucker-Link',
      'App-SiteSucker-Link',
      link
    )
  }

  private sendRuntimeError(command: string, key: string, error: unknown) {
    const message = error instanceof Error ? error.message : `${error}`
    this.sendToMainWindow(command, key, { code: 1, msg: message })
  }

  /**
   * Initialize IPC message listeners
   */
  init() {
    ipcMain.on('command', (event, command, key, ...args) => {
      this.handleCommand(command, key, ...args)
    })

    ipcMain.on('event', (event, eventName, ...args) => {
      if (this.deps.windowManager.willQuit) return
      console.log('receive event', eventName, ...args)
      this.emit(eventName, ...args)
    })
  }

  /**
   * Handle commands
   */
  handleCommand(command: string, key: string, ...args: any[]) {
    // The UI dispatches no new work while exiting; fork callbacks of accepted requests keep registering terminal states for cleanup.
    if (this.deps.windowManager.willQuit) return
    this.emit(command, ...args)

    // Handle app-fork commands
    // Background commands reuse the original dispatch chain and only carry a no-interactive-authorization intent, without a second lifecycle.
    if (command.startsWith('app-fork:') || command.startsWith('app-fork-background:')) {
      this.handleForkCommand(command, key, ...args)
      return
    }

    // Handle ordinary commands
    this.handleRegularCommand(command, key, ...args)
  }

  /**
   * Handle fork commands
   */
  private handleForkCommand(command: string, key: string, ...args: any[]) {
    const module = command.replace(/^app-fork(?:-background)?:/, '')
    // The scope starts when main receives the tool command and includes proxy/config preparation, so it is not lost before the worker is chosen.
    const dispatch = () => this.dispatchForkCommand(command, key, module, args)
    if (isWindowsPathCommand(module, args[0])) {
      withWindowsPathDiagnostics({ rendererKey: key, command: args[0] }, dispatch)
    } else {
      dispatch()
    }
  }

  private dispatchForkCommand(command: string, key: string, module: string, args: any[]) {
    const pathStarted = performanceDiagnosticNow()
    logWindowsPath('main.ipc-received')
    const action = args?.[0]
    const debugAction = {
      command,
      module,
      action: typeof action === 'string' ? action : undefined,
      key,
      startedAt: Date.now()
    }
    global.Server.DebugForkActions = [...(global.Server.DebugForkActions ?? []), debugAction].slice(
      -10
    )

    // Special command: open a path through the application
    if (module === 'tools' && args?.[0] === 'openPathByApp') {
      const openApps = this.getOpenApps()
      const appName = args?.[2]

      if (openApps[appName]) {
        this.clearDebugForkAction(debugAction)
        this.handleOpenPathByApp(command, key, args)
        return
      }
    }

    // Set the proxy and global configuration
    timeOperationSync('main.prepare-global-config', () => {
      this.deps.serverManager.setProxy()
      this.deps.serverManager.updateGlobalConfig()
    })

    const forkManager = this.deps.forkManager
    if (!forkManager) {
      this.clearDebugForkAction(debugAction)
      this.sendToMainWindow(command, key, { code: 1, msg: 'Fork manager not initialized' })
      return
    }

    // Send to the fork process
    // Auto start/MCP must not prompt the first choice or UAC; the authorization intent of a manual command is isolated along the async call chain.
    const dispatch = async () => {
      // rendererKey is correlated in the same scope as the requestKey generated by ForkItem; version/environment arguments are not serialized.
      // The snapshot is taken only after this request's turn in the instance queue/module barrier. If a stop is queued behind a start of the same instance,
      // the start's terminal consumer already registered the PID, so the snapshot points at the freshly started generation, not stale render arguments.
      let dispatchArgs = args
      // An ordinary command has no service generation snapshot; initialize it to undefined explicitly, and only relevant lifecycle requests
      // fill it when actually dispatching. Callbacks already guard against null and must not fake a sampled snapshot with an empty array.
      let stopSnapshot: ReturnType<typeof ServiceProcessManager.stopSnapshotFor> = undefined
      let registrationSnapshot:
        ReturnType<typeof ServiceProcessManager.registrationSnapshot> | undefined = undefined
      if (action === 'stopService') {
        stopSnapshot = ServiceProcessManager.stopSnapshotFor(module, args[1])
        if (stopSnapshot) dispatchArgs = [action, ...stopSnapshot.args]
        // When the root snapshot misses, capture the full generation at dispatch time; clean only the intersection with the PIDs the fork actually stopped,
        // never fill the snapshot from the current registry when the reply arrives, otherwise a late result would unregister a new instance.
        registrationSnapshot = ServiceProcessManager.registrationSnapshot(module)
      }
      if (action === 'stopGroupService') {
        // Keep legacy plugin command compatibility: a legacy group signature cannot guess the root by version, but it can unregister the real reply PID by dispatch generation.
        registrationSnapshot = ServiceProcessManager.registrationSnapshot(module)
      }
      if (serviceLifecycleAction(module, action) === 'start') {
        registrationSnapshot = ServiceProcessManager.registrationSnapshot(module)
      }
      try {
        if (module === 'brew' && (action === 'beginUpgrade' || action === 'packageOperation')) {
          await this.loadNodePty()
        }
        const request = withWindowsPrivilegeInteraction(
          !command.startsWith('app-fork-background:') && !(module === 'app' && action === 'start'),
          () => forkManager.send(module, ...dispatchArgs)
        )
        const isCurrentRequest = captureServiceLifecycleValidity()
        request.on((info: any) => {
          if (!isCurrentRequest()) return
          this.handleForkCallback(
            command,
            key,
            module,
            info,
            dispatchArgs,
            stopSnapshot,
            registrationSnapshot
          )
        })
        const info = await request
        logWindowsPath('main.ipc-terminal', {
          code: info?.code,
          durationMs: performanceDiagnosticElapsed(pathStarted)
        })
        this.handleForkCallback(
          command,
          key,
          module,
          info,
          dispatchArgs,
          stopSnapshot,
          registrationSnapshot
        )
        return info
      } catch (error) {
        logWindowsPath('main.ipc-failed', { durationMs: performanceDiagnosticElapsed(pathStarted) })
        const info = { code: 1, msg: error instanceof Error ? error.message : `${error}` }
        this.handleForkCallback(
          command,
          key,
          module,
          info,
          dispatchArgs,
          stopSnapshot,
          registrationSnapshot
        )
        return info
      } finally {
        this.clearDebugForkAction(debugAction)
      }
    }
    const lifecycle = serviceLifecycleAction(module, action)
    if (lifecycle) {
      // main determines the queue scope from the instance snapshot in the request; PHP multi-version starts and per-version stops are no longer
      // serialized across the whole module. Actual dispatch still binds the current registration generation and never reuses an older PID snapshot.
      ServiceProcessManager.runLifecycle(module, lifecycle, dispatch, args[1]).catch((error) => {
        this.sendToMainWindow(command, key, {
          code: 1,
          msg: error instanceof Error ? error.message : `${error}`
        })
        this.clearDebugForkAction(debugAction)
      })
    } else {
      void dispatch()
    }
  }

  private clearDebugForkAction(debugAction: { key: string; startedAt: number }) {
    global.Server.DebugForkActions = (global.Server.DebugForkActions ?? []).filter(
      (item) => item.key !== debugAction.key || item.startedAt !== debugAction.startedAt
    )
  }

  /**
   * Handle fork callbacks
   */
  private handleForkCallback(
    command: string,
    key: string,
    module: string,
    info: any,
    args: any[],
    stopSnapshot?: ReturnType<typeof ServiceProcessManager.stopSnapshotFor>,
    registrationSnapshot?: ReturnType<typeof ServiceProcessManager.registrationSnapshot>
  ) {
    // The main-process request watchdog already settled the failure, so late progress/terminal events must not touch the registration or notify the UI again.
    if (isServiceLifecycleContextExpired()) return
    const win = this.deps.mainWindow!

    // Sync installed versions from the renderer into the MCP cache
    if (
      module === 'version' &&
      args?.[0] === 'allInstalledVersions' &&
      info?.code === 0 &&
      info?.data
    ) {
      ServiceVersionManager.updateCache(info.data)
    }

    // Handle service stop PIDs
    if (
      info?.code === 0 &&
      Array.isArray(info?.data?.['APP-Service-Stop-PID']) &&
      (args[0] === 'stopService' || registrationSnapshot)
    ) {
      const arr: string[] = info.data['APP-Service-Stop-PID']
      // Unregister only after the PID confirmed by the fork intersects the dispatch generation; even if the parent exited naturally, a successful
      // terminal state may still clean the root generation of the request and must never delete by bin a same-version instance restarted later.
      if (args[0] === 'stopService' && stopSnapshot) {
        // Intersect fork-confirmed stopped PIDs with the immutable dispatch generation set.
        ServiceProcessManager.finishStopSnapshot(module, stopSnapshot, arr)
      } else if (registrationSnapshot)
        ServiceProcessManager.finishStoppedRegistrations(module, registrationSnapshot, arr)
    }

    // Clean only stale version registrations that cannot be unregistered by PID safely; bin is the unique key of a version instance.
    if (info?.code === 0 && info?.data?.['APP-Service-Stale-Bins']) {
      const bins: string[] = info.data['APP-Service-Stale-Bins']
      if (registrationSnapshot)
        ServiceProcessManager.finishStaleBins(module, bins, registrationSnapshot)
    }

    // Handle service start PIDs
    if (
      info?.code === 0 &&
      info?.data?.['APP-Service-Start-PID'] &&
      Array.isArray(info.data['APP-Service-Stop-Args'])
    ) {
      const item = info.data?.['APP-Service-Start-Item'] ?? args[1]
      // The arguments in the start terminal state come from the fork module; exit calls the same stopService unchanged,
      // preserving custom instance directories and project PID signatures so main never copies the module stop policy.
      ServiceProcessManager.addPid(
        module,
        info.data['APP-Service-Start-PID'],
        item,
        info.data['APP-Service-Stop-Args'],
        info.data['APP-Service-Stop-Companion'] === true
      )
    }

    if (info?.code === 0 || info?.code === 1) {
      info = { ...info, serviceStatusRevision: ServiceProcessManager.statusOf(module).revision }
    }
    this.deps.windowManager.sendCommandTo(win, command, key, info)

    // Handle license codes
    if (info?.data && 'APP-Licenses-Code' in info.data) {
      const prevCode = `${global.Server.Licenses ?? ''}`.trim()
      const code = `${info.data['APP-Licenses-Code'] ?? ''}`.trim()
      this.deps.configManager?.setConfig('setup.license', code)
      global.Server.Licenses = code
      this.deps.forkManager?.broadcastServer(global.Server)
      if (this.deps.mainWindow) {
        this.deps.windowManager.sendCommandTo(
          this.deps.mainWindow,
          'APP-Update-Global-Server',
          'APP-Update-Global-Server',
          global.Server
        )
        if (code !== prevCode) {
          this.deps.windowManager.sendCommandTo(
            this.deps.mainWindow,
            'APP-License-Need-Update',
            'APP-License-Need-Update',
            true
          )
        }
      }
    }

    // Handle logs
    if (info?.msg?.['APP-On-Log']) {
      this.deps.windowManager.sendCommandTo(
        this.deps.mainWindow!,
        'APP-On-Log',
        'APP-On-Log',
        info.msg['APP-On-Log']
      )
    }
  }

  /**
   * Handle opening a path through the application
   */
  private handleOpenPathByApp(command: string, key: string, args: any[]) {
    const openApps = this.getOpenApps()
    const appName = args?.[2]
    const filePath = args?.[1]

    const url = `${openApps[appName]}${encodeURIComponent(filePath)}`
    console.log('openPathByApp ', appName, url)

    shell
      .openExternal(url)
      .then(() => {
        this.sendToMainWindow(command, key, { code: 0, data: true })
      })
      .catch((e: any) => {
        this.sendToMainWindow(command, key, { code: 1, msg: e.toString() })
      })
  }

  /**
   * Get the list of applications that can be opened
   */
  private getOpenApps(): Record<string, string> {
    if (isMacOS() || isLinux()) {
      return {
        VSCode: 'vscode://file/',
        PhpStorm: 'phpstorm://open?file=',
        WebStorm: 'webstorm://open?file=',
        IntelliJ: 'idea://open?file=',
        HBuilderX: 'hbuilderx://open?file=',
        Sublime: 'subl://open?url=file://',
        PyCharm: 'pycharm://open?file=',
        RubyMine: 'rubymine://open?file=',
        CLion: 'clion://open?file=',
        GoLand: 'goland://open?file=',
        RustRover: 'rustrover://open?file=',
        Rider: 'rider://open?file=',
        AppCode: 'appcode://open?file=',
        DataGrip: 'datagrip://open?file=',
        AndroidStudio: 'androidstudio://open?file='
      }
    } else if (isWindows()) {
      return {
        VSCode: 'vscode://file/'
      }
    }
    return {}
  }

  /**
   * Handle ordinary commands
   */
  private handleRegularCommand(command: string, key: string, ...args: any[]) {
    switch (command) {
      // Selection/snapshot/cancellation are coordinated by main; the renderer never stores privilege config or runs system commands directly.
      case 'application:windows-privilege-snapshot':
        this.deps.windowsPrivilege
          ?.snapshot()
          .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
          .catch((error) => this.sendRuntimeError(command, key, error))
        break
      case 'application:windows-privilege-select':
        this.deps.windowsPrivilege
          ?.select(args[0], args[1])
          .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
          .catch((error) => this.sendToMainWindow(command, key, buildHelperCheckResponse(error)))
        break
      case 'application:windows-privilege-cancel':
        this.deps.windowsPrivilege?.cancel(args[0])
        this.sendToMainWindow(command, key, { code: 0, data: true })
        break
      // Standalone maintenance operation: keep installed files and stop only the verified task/process of the current SID; a failure reports its terminal state.
      case 'application:windows-helper-disable':
        withWindowsPrivilegeInteraction(true, () =>
          import('./WindowsHelperDisable').then(({ disableWindowsHelper }) =>
            disableWindowsHelper()
          )
        )
          .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
          .catch((error) => this.sendToMainWindow(command, key, buildHelperCheckResponse(error)))
        break
      case 'application:language-bootstrap':
        this.handleLanguageBootstrap(command, key)
        break
      case 'application:language-prepare':
        this.handleLanguagePrepare(command, key, args[0])
        break
      case 'application:language-commit':
        this.handleLanguageCommit(command, key, args[0])
        break
      case 'application:language-list-custom':
        this.handleLanguageListCustom(command, key)
        break
      case 'application:language-init-custom':
        this.handleLanguageInitCustom(command, key, args[0] === 'zh' ? 'zh' : 'en')
        break
      case 'application:language-invalidate':
        this.deps.languageCoordinator.invalidate(args[0])
        this.sendToMainWindow(command, key, { code: 0, data: true })
        break
      case 'application:plugins':
        if (!this.deps.pluginManager) {
          this.sendToMainWindow(command, key, { code: 0, data: [] })
          break
        }
        this.deps.pluginManager
          .getRendererPlugins()
          .then((plugins) => this.sendToMainWindow(command, key, { code: 0, data: plugins }))
          .catch((error) =>
            this.sendToMainWindow(command, key, {
              code: 1,
              msg: error instanceof Error ? error.message : String(error)
            })
          )
        break
      case 'application:plugin-installed':
        this.handlePluginInstalled(command, key)
        break
      case 'application:plugin-market-list':
        this.handlePluginMarketList(command, key)
        break
      case 'application:plugin-sources':
        this.handlePluginSources(command, key)
        break
      case 'application:plugin-source-add':
        this.handlePluginSourceAdd(command, key, args[0])
        break
      case 'application:plugin-source-remove':
        this.handlePluginSourceRemove(command, key, args[0])
        break
      case 'application:plugin-install':
        this.handlePluginInstall(command, key, args[0])
        break
      case 'application:plugin-update':
        this.handlePluginUpdate(command, key, args[0])
        break
      case 'application:plugin-toggle':
        this.handlePluginToggle(command, key, args[0], args[1])
        break
      case 'application:plugin-uninstall':
        this.handlePluginUninstall(command, key, args[0])
        break
      case 'application:data-directory-retry':
        if (!this.deps.retryDataDirectory) {
          this.sendToMainWindow(command, key, { code: 0, data: false })
          break
        }
        // Clicking the directory to retry is an interactive action; the first recovery at startup still follows the default background semantics.
        withWindowsPrivilegeInteraction(true, () => this.deps.retryDataDirectory!())
          .then((ready) => {
            this.sendToMainWindow(command, key, { code: 0, data: ready })
          })
          .catch((error) => {
            this.sendToMainWindow(command, key, { code: 1, msg: String(error) })
          })
        break

      // PhoeniXServ Helper related
      case 'APP-PhoeniXServ-Helper-Install':
        this.handleHelperInstall(command, key)
        break
      case 'APP:PhoeniXServ-Helper-Command':
        this.handleHelperCommand(command, key)
        break
      case 'APP:PhoeniXServ-Helper-Terminal-Install':
        this.handleHelperTerminalInstall(command, key, args[0])
        break
      case 'APP:PhoeniXServ-Helper-Check':
        this.handleHelperCheck(command, key, args[0] === true)
        break

      // Node function calls
      case 'App-Node-FN':
        this.handleNodeFn(command, key, ...args)
        break

      // Password check
      case 'app:password-check':
        this.handlePasswordCheck(command, key, args)
        break

      // Window control
      case 'APP:Auto-Hide':
        this.handleAutoHide()
        break
      case 'Application:APP-Minimize':
        this.handleMinimize()
        break
      case 'Application:APP-Maximize':
        this.handleMaximize()
        break
      case 'Application:APP-Close':
        this.handleClose()
        break

      // Tray related
      case 'Application:tray-status-change':
        this.handleTrayStatusChange(args)
        break
      case 'application:save-preference':
        this.handleSavePreference(command, key)
        break
      case 'APP:Tray-Store-Sync':
        this.handleTrayStoreSync(command, args)
        break
      case 'APP:Tray-Command':
        this.handleTrayCommand(command, args)
        break
      case 'APP:Tray-Popup-Layout-Applied':
        this.deps.trayManager.notifyLayoutApplied(args?.[0])
        break

      // Developer tools
      case 'application:open-dev-window':
        this.handleOpenDevWindow(command, key)
        break
      case 'application:about':
        this.handleAbout(command, key)
        break

      // Brew check
      case 'app-check-brewport':
        this.handleCheckBrewPort(command, key)
        break

      // HTTP service
      case 'app-http-serve-run':
        this.handleHttpServeRun(command, key, args)
        break
      case 'app-http-serve-stop':
        this.handleHttpServeStop(command, key, args)
        break

      // Screen capture
      case 'Capturer:doCapturer':
        this.handleCapturer(command, key, args)
        break
      case 'Capturer:doStopCapturer':
        this.handleStopCapturer(command, key)
        break
      case 'Capturer:getWindowCapturer':
        this.handleGetWindowCapturer(command, key, args)
        break
      case 'Capturer:stopCheckWindowInPoint':
        this.handleStopCheckWindowInPoint(command, key)
        break
      case 'Capturer:saveImage':
        this.handleSaveImage(command, key, args)
        break
      case 'Capturer:Config-Update':
        this.handleCapturerConfigUpdate(command, key, args)
        break

      // NodePty
      case 'NodePty:init':
        this.handleNodePtyInit(command, key)
        break
      case 'NodePty:exec':
        this.handleNodePtyExec(command, key, args)
        break
      case 'NodePty:write':
        this.handleNodePtyWrite(args)
        break
      case 'NodePty:clear':
        this.handleNodePtyClear(command, key, args)
        break
      case 'NodePty:resize':
        this.handleNodePtyResize(command, key, args)
        break
      case 'NodePty:stop':
        this.handleNodePtyStop(command, key, args)
        break

      // SiteSucker
      case 'app-sitesucker-run':
        this.handleSiteSuckerRun(command, key, args)
        break
      case 'app-sitesucker-setup':
        this.handleSiteSuckerSetup(command, key)
        break
      case 'app-sitesucker-setup-save':
        this.handleSiteSuckerSetupSave(command, key, args)
        break

      // OAuth
      case 'GitHub-OAuth-Start':
        this.handleOAuthStart(command, key)
        break
      case 'GitHub-OAuth-Cancel':
        this.handleOAuthCancel(command, key)
        break
      case 'GitHub-OAuth-License-Fetch':
        this.handleOAuthLicenseFetch(command, key)
        break
      case 'GitHub-OAuth-License-Del-Bind':
        this.handleOAuthLicenseDelBind(command, key, args)
        break
      case 'GitHub-OAuth-License-Add-Bind':
        this.handleOAuthLicenseAddBind(command, key, args)
        break

      // MCP Server
      case 'mcp:listTools':
        this.sendToMainWindow(command, key, {
          code: 0,
          data: this.deps.mcpRuntime?.listTools() ?? []
        })
        break
      case 'plugin:diagnostics':
        this.sendToMainWindow(command, key, {
          code: 0,
          data: this.deps.mcpRuntime?.plugins?.diagnostics(String(args[0] ?? '')) ?? []
        })
        break
      case 'mcp:start':
        this.handleMcpStart(command, key)
        break
      case 'mcp:stop':
        this.handleMcpStop(command, key)
        break
      case 'mcp:status':
        this.handleMcpStatus(command, key)
        break
      case 'mcp:getConfig':
        this.handleMcpGetConfig(command, key)
        break
      case 'mcp:setConfig':
        this.handleMcpSetConfig(command, key, args)
        break
      case 'mcp:setToolsEnabled': {
        const names = args[0]
        const enabled = args[1]
        const config = this.deps.mcpConfigManager
        const available = new Set(this.deps.mcpRuntime?.listTools().map((tool) => tool.name) ?? [])
        if (
          !config ||
          !Array.isArray(names) ||
          !names.length ||
          typeof enabled !== 'boolean' ||
          names.some((name) => typeof name !== 'string' || !available.has(name))
        ) {
          this.sendToMainWindow(command, key, { code: 1, msg: 'Invalid MCP tools' })
          break
        }
        try {
          const tools = new Set<string>(config.getConfig('enabledTools', []))
          for (const name of names) {
            if (enabled) tools.add(name)
            else tools.delete(name)
          }
          const enabledTools = [...tools]
          config.setConfig('enabledTools', enabledTools)
          this.sendToMainWindow(command, key, { code: 0, data: { enabledTools } })
        } catch {
          this.sendToMainWindow(command, key, { code: 1, msg: 'Unable to update MCP tools' })
        }
        break
      }
      case 'mcp:getBridgePath':
        this.handleMcpGetBridgePath(command, key)
        break
      case 'mcp:getAuditLog':
        this.handleMcpGetAuditLog(command, key)
        break
      case 'mcp:getAuditLogFile':
        this.handleMcpGetAuditLogFile(command, key)
        break

      default:
        console.log('Unknown command:', command)
    }
  }

  private handleLanguageBootstrap(command: string, key: string) {
    this.sendToMainWindow(command, key, {
      code: 0,
      data: this.deps.languageCoordinator.bootstrap()
    })
  }

  private handleLanguagePrepare(command: string, key: string, locale: string) {
    this.deps.languageCoordinator
      .prepare(locale)
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handleLanguageCommit(command: string, key: string, token: string) {
    this.deps.languageCoordinator
      .commit(token)
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handleLanguageListCustom(command: string, key: string) {
    this.deps.languageCoordinator
      .listCustom()
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handleLanguageInitCustom(command: string, key: string, locale: 'en' | 'zh') {
    this.deps.languageCoordinator
      .initializeCustomTemplate(locale)
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  // ===== PhoeniXServ Helper related =====

  /** An administrator process needs no installation; other users must have chosen Helper explicitly, and a manual repair also joins the shared queue. */
  private handleHelperInstall(command: string, key: string) {
    if (isWindows() && global.Server.WindowsProcessElevated) {
      this.sendToMainWindow(command, key, { code: 0, data: true })
      return
    }
    if (
      isWindows() &&
      (global.Server.WindowsElevationChoiceVersion !== WINDOWS_ELEVATION_CHOICE_VERSION ||
        global.Server.WindowsElevationMethod !== 'helper')
    ) {
      this.sendToMainWindow(command, key, {
        code: 1,
        reason: 'windows_authorization_required',
        msg: 'Choose Helper in Settings before installing it'
      })
      return
    }
    const installation =
      isWindows() && this.deps.windowsPrivilege
        ? this.deps.windowsPrivilege.acquire(this).then(async (lease) => {
            try {
              // A manual repair may also be queued; when the user has switched to UAC, the old installation request is not executed.
              if (
                (await this.deps.windowsPrivilege!.resolve({
                  operation: 'helper/install',
                  interactive: true
                })) !== 'helper'
              )
                throw new Error('Authorization method changed before Helper installation')
              return await AppHelper.initHelper()
            } finally {
              this.deps.windowsPrivilege!.release(lease, this)
            }
          })
        : AppHelper.initHelper()
    installation
      .then(() => this.sendToMainWindow(command, key, { code: 0, data: true }))
      .catch((error) => this.sendToMainWindow(command, key, buildHelperCheckResponse(error)))
  }

  /** The compatibility install entry checks the preference first; UAC users and administrator processes never read Helper install resources. */
  private handleHelperCommand(command: string, key: string) {
    if (AppHelper.state !== 'normal') {
      this.sendToMainWindow(command, key, {
        code: 1,
        reason: 'helper_execution_failed',
        msg: 'PhoeniXServ helper installation is already in progress'
      })
      return
    }
    if (
      isWindows() &&
      (global.Server.WindowsProcessElevated ||
        global.Server.WindowsElevationChoiceVersion !== WINDOWS_ELEVATION_CHOICE_VERSION ||
        global.Server.WindowsElevationMethod !== 'helper')
    ) {
      this.sendToMainWindow(command, key, {
        code: 1,
        reason: 'windows_authorization_required',
        msg: 'Choose Helper in Settings before preparing its installation'
      })
      return
    }
    AppHelper.command()
      .then((res) => {
        this.sendToMainWindow(command, key, {
          code: 0,
          ...res,
          command: isLinux() ? `sudo ${res.command}` : res.command
        })
      })
      .catch((error) => {
        this.sendToMainWindow(command, key, buildHelperCheckResponse(error))
      })
  }

  private handleHelperTerminalInstall(command: string, key: string, ptyKey: string) {
    if (isWindows()) {
      this.sendRuntimeError(command, key, new Error('Use the Windows Helper installer'))
      return
    }
    this.loadNodePty()
      .then((nodePty) =>
        AppHelper.installInTerminal(async (options) => {
          this.sendToMainWindow(command, key, {
            code: 200,
            command: options.command
          })
          await nodePty.execAndWait(ptyKey, [
            isLinux() ? `sudo ${options.command}` : options.command,
            'phoenixserv_terminal_exit_code=$?',
            'wait',
            'exit "$phoenixserv_terminal_exit_code"'
          ])
        })
      )
      .then(() => this.sendToMainWindow(command, key, { code: 0, data: true }))
      .catch((error) => this.sendToMainWindow(command, key, buildHelperCheckResponse(error)))
  }

  /** Keep UI health polling from touching the key, task or resident program of users without a choice or with UAC. */
  private handleHelperCheck(command: string, key: string, terminalInstallation = false) {
    if (
      isWindows() &&
      (global.Server.WindowsProcessElevated ||
        global.Server.WindowsElevationChoiceVersion !== WINDOWS_ELEVATION_CHOICE_VERSION ||
        global.Server.WindowsElevationMethod !== 'helper')
    ) {
      this.sendToMainWindow(command, key, {
        code: 0,
        data: false,
        reason: 'windows_authorization_required'
      })
      return
    }
    const check = terminalInstallation ? AppHelper.verifyHelperReady() : AppHelperCheck()
    check
      .then(() => {
        this.sendToMainWindow(command, key, { code: 0, data: true })
      })
      .catch((error) => {
        this.sendToMainWindow(command, key, buildHelperCheckResponse(error))
      })
  }

  // ===== Node function calls =====

  private handleNodeFn(command: string, key: string, ...args: any[]) {
    const namespace: string = args.shift()
    const method: string = args.shift()
    const fn: keyof AppNodeFn = `${namespace}_${method}` as any
    console.log('App-Node-FN: ', fn)

    try {
      if (typeof this.deps.appNodeFnManager[fn] === 'function') {
        const nodeFn = this.deps.appNodeFnManager[fn] as any
        // User-triggered main-process Node functions carry their own interaction context, such as environment variables and auto start settings.
        withWindowsPrivilegeInteraction(true, () =>
          nodeFn.call(this.deps.appNodeFnManager, command, key, ...args)
        )
      }
    } catch {}
  }

  // ===== Password check =====

  private handlePasswordCheck(command: string, key: string, args: any[]) {
    if (process.platform !== 'win32') {
      this.sendToMainWindow(command, key, {
        code: 1,
        msg: 'Use sudo interactively in XTerm'
      })
      return
    }
    const pass = args?.[0] ?? ''
    execPromiseSudo(['-k', 'echo', 'PhoeniXServ'], undefined, pass)
      .then(() => {
        this.deps.configManager.setConfig('password', pass)
        global.Server.Password = pass
        this.sendToMainWindow(command, key, { code: 0, data: pass })
      })
      .catch((err: Error) => {
        console.log('err: ', err)
        this.sendToMainWindow(command, key, { code: 1, msg: err })
      })
  }

  // ===== Window control =====

  private handleAutoHide() {
    this.deps.mainWindow?.hide()
    app?.dock?.hide()
  }

  private handleMinimize() {
    this.deps.windowManager?.getFocusedWindow()?.minimize()
  }

  private handleMaximize() {
    const window = this.deps.windowManager.getFocusedWindow()!
    if (window.isMaximized()) {
      window.unmaximize()
    } else {
      window.maximize()
    }
  }

  private handleClose() {
    this.deps.windowManager?.getFocusedWindow()?.close()
  }

  // ===== Tray related =====

  private handleTrayStatusChange(args: any[]) {
    this.deps.trayManager.iconChange(args?.[0] ?? false)
  }

  private handleSavePreference(command: string, key: string) {
    this.sendToMainWindow(command, key)
  }

  private handleTrayStoreSync(command: string, args: any[]) {
    this.deps.trayManager.menuChange(args?.[0])
    if (this.deps.trayWindow) {
      this.deps.windowManager.sendCommandTo(this.deps.trayWindow!, command, command, args?.[0])
    }
  }

  private handleTrayCommand(command: string, args: any[]) {
    this.deps.windowManager.sendCommandTo(this.deps.mainWindow!, command, command, ...args)
  }

  // ===== Developer tools =====

  private handleOpenDevWindow(command: string, key: string) {
    this.deps.mainWindow?.webContents?.openDevTools()
    const debugFile = join(tmpdir(), 'phoenixserv-debug.log')
    shell.showItemInFolder(debugFile)
    this.sendToMainWindow(command, key, true)
  }

  private handleAbout(command: string, key: string) {
    this.sendToMainWindow(command, key)
  }

  // ===== Brew check =====

  private handleCheckBrewPort(command: string, key: string) {
    console.log('app-check-brewport checkBrewOrPort !!!')
    CheckBrewOrPort(() => {})
    this.sendToMainWindow(command, key, true)
  }

  // ===== HTTP service =====

  private handleHttpServeRun(command: string, key: string, args: any[]) {
    httpServerRuntime
      .load()
      .then((httpServer) => httpServer.start(args[0]))
      .then((res) => this.sendToMainWindow(command, key, res))
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleHttpServeStop(command: string, key: string, args: any[]) {
    const httpServer = httpServerRuntime.peek()
    if (!httpServer) {
      this.sendToMainWindow(command, key, { path: args[0] })
      return
    }
    httpServer.stop(args[0]).then((res) => {
      this.sendToMainWindow(command, key, { path: res })
    })
  }

  // ===== Screen capture =====

  private handleCapturer(command: string, key: string, args: any[]) {
    this.loadCapturer()
      .then((capturer) => {
        const isHide: any = args[0]
        if (isHide && this.deps.mainWindow?.isVisible()) {
          this.deps.mainWindow.once('hide', () => {
            setTimeout(() => {
              capturer.initWatchPointWindow().catch()
              this.deps.mainWindow?.setOpacity(1)
            }, 150)
          })
          this.deps.mainWindow.setOpacity(0)
          this.deps.mainWindow.hide()
        } else {
          capturer.initWatchPointWindow().catch()
        }
        this.sendToMainWindow(command, key, true)
      })
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleStopCapturer(command: string, key: string) {
    const capturer = capturerRuntime.peek()
    capturer?.stopCapturer()
    if (capturer?.window) {
      this.deps.windowManager.sendCommandTo(capturer.window, command, key, true)
    }
  }

  private handleGetWindowCapturer(command: string, key: string, args: any[]) {
    this.loadCapturer()
      .then((capturer) => {
        capturer.getWindowCapturer(args[0])
        if (capturer.window) {
          this.deps.windowManager.sendCommandTo(capturer.window, command, key, true)
        }
      })
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleStopCheckWindowInPoint(command: string, key: string) {
    const capturer = capturerRuntime.peek()
    capturer?.stopCheckWindowInPoint()
    if (capturer?.window) {
      this.deps.windowManager.sendCommandTo(capturer.window, command, key, true)
    }
  }

  private handleSaveImage(command: string, key: string, args: any[]) {
    const capturer = capturerRuntime.peek()
    capturer?.saveImage(args[0], args[1])
    if (capturer?.window) {
      this.deps.windowManager.sendCommandTo(capturer.window, command, key, true)
    }
  }

  private handleCapturerConfigUpdate(command: string, key: string, args: any[]) {
    this.capturerConfig = args[0]
    syncCapturerConfig(capturerRuntime, () => this.capturerConfig)
      .then(() => this.sendToMainWindow(command, key, true))
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  // ===== NodePty =====

  private handleNodePtyInit(command: string, key: string) {
    this.loadNodePty()
      .then((nodePty) => nodePty.initNodePty())
      .then((res) => this.sendToMainWindow(command, key, { code: 0, data: res }))
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleNodePtyExec(command: string, key: string, args: any[]) {
    this.loadNodePty()
      .then((nodePty) => nodePty.exec(args[0], args[1], args[2], command, key, args[3] === true))
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleNodePtyWrite(args: any[]) {
    nodePtyRuntime.peek()?.write(args[0], args[1])
  }

  private handleNodePtyClear(command: string, key: string, args: any[]) {
    nodePtyRuntime.peek()?.clean(args[0])
    this.sendToMainWindow(command, key, { code: 0 })
  }

  private handleNodePtyResize(command: string, key: string, args: any[]) {
    nodePtyRuntime.peek()?.resize(args[0], args[1])
    this.sendToMainWindow(command, key, { code: 0 })
  }

  private handleNodePtyStop(command: string, key: string, args: any[]) {
    nodePtyRuntime.peek()?.stop(args[0])
    this.sendToMainWindow(command, key, { code: 0 })
  }

  // ===== SiteSucker =====

  private handleSiteSuckerRun(command: string, key: string, args: any[]) {
    this.loadSiteSucker()
      .then((siteSucker) => {
        siteSucker.show(args[0])
        this.sendToMainWindow(command, key, true)
      })
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleSiteSuckerSetup(command: string, key: string) {
    const setup = this.deps.configManager.getConfig('tools.siteSucker')
    this.sendToMainWindow(command, key, setup)
  }

  private handleSiteSuckerSetupSave(command: string, key: string, args: any[]) {
    this.deps.configManager.setConfig('tools.siteSucker', args[0])
    this.sendToMainWindow(command, key, true)
    siteSuckerRuntime.peek()?.updateConfig(args[0])
  }

  // ===== OAuth =====

  private handleOAuthStart(command: string, key: string) {
    oauthRuntime
      .load()
      .then((oauth) => oauth.startOAuth())
      .then((res) => {
        this.sendToMainWindow(command, key, { code: 0, data: res })
      })
      .catch((err) => {
        this.sendToMainWindow(command, key, { code: 1, msg: `${err}` })
      })
  }

  private handleOAuthCancel(command: string, key: string) {
    oauthRuntime.peek()?.cancel()
    this.sendToMainWindow(command, key, { code: 0, data: true })
  }

  private handleOAuthLicenseFetch(command: string, key: string) {
    this.dispatchForkCommand(command, key, 'app', ['githubLicenseFetch'])
  }

  private handleOAuthLicenseDelBind(command: string, key: string, args: any[]) {
    this.dispatchForkCommand(command, key, 'app', ['githubLicenseDelete', args[0], args[1]])
  }

  private handleOAuthLicenseAddBind(command: string, key: string, args: any[]) {
    this.dispatchForkCommand(command, key, 'app', ['githubLicenseAdd', args[0], args[1]])
  }

  // ===== MCP Server =====

  private handleMcpStart(command: string, key: string) {
    const runtime = this.deps.mcpRuntime
    if (!runtime) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP not initialized' })
      return
    }
    runtime
      .start()
      .then((res) => {
        this.sendToMainWindow(command, key, { code: 0, data: res })
      })
      .catch((e: any) => {
        this.sendToMainWindow(command, key, { code: 1, msg: `${e?.message ?? e}` })
      })
  }

  // ===== PhoeniXServ plugins =====

  private pluginManagerOrError(command: string, key: string) {
    const manager = this.deps.pluginManager
    if (!manager) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'Plugin manager not initialized' })
      return undefined
    }
    return manager
  }

  private finishPluginChange(command: string, key: string, data: unknown) {
    Promise.resolve(this.deps.onPluginsChanged?.())
      .then(() => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private async queryPlugins<T>(manager: PluginManager, query: () => T | Promise<T>): Promise<T> {
    if (!this.pluginRecovery && manager.hasLoadError) {
      this.pluginRecovery = Promise.resolve()
        .then(async () => {
          if (this.deps.onPluginsChanged) await this.deps.onPluginsChanged()
          else await manager.refresh()
        })
        .finally(() => {
          this.pluginRecovery = undefined
        })
    }
    if (this.pluginRecovery) await this.pluginRecovery
    return query()
  }

  private handlePluginInstalled(command: string, key: string) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    this.queryPlugins(manager, () => manager.listInstalled())
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginMarketList(command: string, key: string) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    this.queryPlugins(manager, () => manager.listCatalog())
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginSources(command: string, key: string) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    this.queryPlugins(manager, () => manager.listSources())
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginSourceAdd(command: string, key: string, url: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    manager
      .addSource(String(url ?? ''))
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginSourceRemove(command: string, key: string, url: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    manager
      .removeSource(String(url ?? ''))
      .then((data) => this.sendToMainWindow(command, key, { code: 0, data }))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginInstall(command: string, key: string, input: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    if (!input || typeof input !== 'object') {
      this.sendToMainWindow(command, key, { code: 1, msg: 'Plugin install information is invalid' })
      return
    }
    manager
      .install(input as any)
      .then((data) => this.finishPluginChange(command, key, data))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginToggle(command: string, key: string, id: unknown, enabled: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    manager
      .setEnabled(String(id ?? ''), enabled === true)
      .then((data) => this.finishPluginChange(command, key, data))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginUpdate(command: string, key: string, id: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    manager
      .update(String(id ?? ''))
      .then((data) => this.finishPluginChange(command, key, data))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handlePluginUninstall(command: string, key: string, id: unknown) {
    const manager = this.pluginManagerOrError(command, key)
    if (!manager) return
    manager
      .uninstall(String(id ?? ''))
      .then((data) => this.finishPluginChange(command, key, data))
      .catch((error) => this.sendToMainWindow(command, key, { code: 1, msg: String(error) }))
  }

  private handleMcpStop(command: string, key: string) {
    const runtime = this.deps.mcpRuntime
    if (!runtime) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP not initialized' })
      return
    }
    runtime
      .stopLoaded()
      .then((res) => {
        this.sendToMainWindow(command, key, { code: 0, data: res })
      })
      .catch((e: any) => {
        this.sendToMainWindow(command, key, { code: 1, msg: `${e?.message ?? e}` })
      })
  }

  private handleMcpStatus(command: string, key: string) {
    const runtime = this.deps.mcpRuntime
    if (!runtime) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP not initialized' })
      return
    }
    this.sendToMainWindow(command, key, { code: 0, data: runtime.status() })
  }

  private handleMcpGetConfig(command: string, key: string) {
    const mcpConfig = this.deps.mcpConfigManager
    if (!mcpConfig) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP not initialized' })
      return
    }
    this.sendToMainWindow(command, key, { code: 0, data: mcpConfig.getConfig() })
  }

  private handleMcpSetConfig(command: string, key: string, args: any[]) {
    const mcpConfig = this.deps.mcpConfigManager
    if (!mcpConfig) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP not initialized' })
      return
    }
    const patch = args?.[0]
    try {
      if (patch && typeof patch === 'object') {
        mcpConfig.setConfig(patch)
      }
      this.sendToMainWindow(command, key, { code: 0, data: mcpConfig.getConfig() })
    } catch (error) {
      this.sendRuntimeError(command, key, error)
    }
  }

  private handleMcpGetBridgePath(command: string, key: string) {
    const bridgeManager = this.deps.mcpBridgeManager
    if (!bridgeManager) {
      this.sendToMainWindow(command, key, { code: 1, msg: 'MCP bridge not initialized' })
      return
    }
    this.sendToMainWindow(command, key, {
      code: 0,
      data: bridgeManager.getBridgePath()
    })
  }

  private handleMcpGetAuditLog(command: string, key: string) {
    mcpAuditRuntime
      .load()
      .then((audit) => {
        const file = audit.getLogFile()
        let data = ''
        try {
          if (existsSync(file)) data = readFileSync(file, 'utf-8')
        } catch (e) {
          console.log('handleMcpGetAuditLog error: ', e)
        }
        this.sendToMainWindow(command, key, { code: 0, data })
      })
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  private handleMcpGetAuditLogFile(command: string, key: string) {
    mcpAuditRuntime
      .load()
      .then((audit) => {
        this.sendToMainWindow(command, key, { code: 0, data: audit.getLogFile() })
      })
      .catch((error) => this.sendRuntimeError(command, key, error))
  }

  // ===== Helper methods =====

  private sendToMainWindow(command: string, key: string, data?: any) {
    if (!this.deps.mainWindow) return
    this.deps.windowManager.sendCommandTo(this.deps.mainWindow, command, key, data)
  }

  /**
   * Update window references in dependencies
   */
  updateDependencies(deps: Partial<IPCHandlerDependencies>) {
    this.deps = { ...this.deps, ...deps }
  }
}
