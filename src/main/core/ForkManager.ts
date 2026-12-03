import {
  performanceDiagnosticElapsed,
  performanceDiagnosticNow,
  writePerformanceLog
} from '@shared/PerformanceDiagnostics'
import { utilityProcess } from 'electron'
import { PluginWorkerRegistry } from './PluginWorkerRegistry'
import type { ForkPluginSnapshot } from '@shared/plugin/PluginRuntime'
import { constants, cpus } from 'os'
import { currentServiceStopContext, withServiceStopContext } from '@shared/ServiceStopContext'
import ServiceProcessManager from './ServiceProcess'
import { HomebrewOperationCoordinator } from './HomebrewOperationCoordinator'
import type {
  BrewFormulaSnapshot,
  BrewPackageAction,
  BrewPackageProgress,
  BrewPackageResult
} from '../../fork/module/Brew/UpgradeTypes'
import { brewEnvironment, formulaName } from '../../fork/module/Brew/UpgradeCatalog'
import { quotePosixShell } from '@shared/Gvm'
import { nodePtyRuntime } from './lazy/OptionalRuntimes'
import { fetchStopProcessListLocal } from '@shared/StopProcessList'
import { appDebugLog } from '@shared/utils'
import EnvSync from '@shared/EnvSync'
import { fetchEnvSyncLocal } from '@shared/EnvSyncLocal'
import type { EnvSyncInvalidated } from '@shared/EnvSyncProtocol'
import type { LanguageChanged, LanguageRuntimePayload } from '@shared/LanguageProtocol'
import { BinVersionCacheBridge } from './BinVersionCacheBridge'
import { ElectronStoreBinVersionCachePersistence } from './BinVersionCachePersistence'
import { BinVersionCacheStore } from './BinVersionCacheStore'
import { EnvSyncBridge } from './EnvSyncBridge'
import { EnvSyncCoordinator } from './EnvSyncCoordinator'
import { PRIMARY_FORK_IDLE_TIMEOUT_MS, TRANSIENT_FORK_IDLE_TIMEOUT_MS } from './ForkIdleLifecycle'
import { ForkItem } from './ForkItem'
import { getDedicatedServiceTransition } from './ForkWorkerPolicy'
import { StopProcessListBridge } from './StopProcessListBridge'
import { StopProcessListCache } from './StopProcessListCache'
import type { WindowsPrivilegeBridge } from './WindowsPrivilegeBridge'
import type { WindowsPrivilegeSnapshot } from '@shared/WindowsPrivilege'
import { ForkPromise } from '@shared/ForkPromise'
import { logServiceStopBoundary } from '@shared/ServiceStopDiagnostics'
import { logWindowsPath } from '@shared/WindowsPathDiagnostics'
import {
  hasServiceLifecyclePermit,
  isServiceLifecycleContextExpired,
  serviceLifecycleAction,
  waitForServiceDrain
} from './ServiceLifecycle'

export { ForkItem } from './ForkItem'

type Callback = (...args: any) => void

const CupCount = cpus().length

export class ForkManager {
  readonly pluginWorkers = new PluginWorkerRegistry(
    () => ((global.Server as any)?.Plugins ?? {}) as ForkPluginSnapshot,
    () => {
      const worker = this.createForkItem(TRANSIENT_FORK_IDLE_TIMEOUT_MS, false, true)
      worker._on = this._on
      return worker
    }
  )

  closePluginWorker(module: string) {
    return this.pluginWorkers.close(module)
  }

  reopenPluginWorker(module: string) {
    return this.pluginWorkers.reopen(module)
  }

  file: string
  forks: Array<ForkItem> = []
  ftpsrvFork?: ForkItem
  dnsFork?: ForkItem
  ollamaChatFork?: ForkItem
  llamaCppModelFork?: ForkItem

  _on: Callback = () => {}
  private readonly envSyncCoordinator = new EnvSyncCoordinator(fetchEnvSyncLocal, {
    ttlMs: 300_000,
    onEvent: (event) => {
      if (process.platform === 'win32') {
        void writePerformanceLog(appDebugLog, '[EnvSyncCoordinator][diagnostic]', () => ({
          sourcePid: process.pid,
          type: event.type,
          revision: event.revision,
          durationMs: 'durationMs' in event ? event.durationMs : undefined,
          envCount: 'envCount' in event ? event.envCount : undefined
        }))
      }
    }
  })
  private readonly envSyncBridge = new EnvSyncBridge(this.envSyncCoordinator)
  private readonly unsubscribeEnvSync = this.envSyncCoordinator.subscribe((revision) => {
    EnvSync.clearLocal(revision)
    this.broadcastEnvSyncInvalidated(revision)
  })
  private readonly stopProcessListCache = new StopProcessListCache(fetchStopProcessListLocal, {
    ttlMs: 650,
    onEvent: (event) => {
      void writePerformanceLog(appDebugLog, '[StopProcessListCache]', () => ({ ...event }))
    }
  })
  private readonly stopProcessListBridge = new StopProcessListBridge(this.stopProcessListCache)
  private readonly binVersionCacheStore = new BinVersionCacheStore(
    new ElectronStoreBinVersionCachePersistence(),
    {
      debounceMs: 2_000,
      onEvent: (event) => {
        console.log('[BinVersionCache]: ', event)
        // appDebugLog('[BinVersionCache]', JSON.stringify(event)).catch()
      }
    }
  )
  private readonly binVersionCacheBridge = new BinVersionCacheBridge(this.binVersionCacheStore)
  private languageSnapshotProvider?: () => LanguageRuntimePayload
  // Inject the single main-process coordinator; standalone service forks share the authorization queue with the normal pool.
  windowsPrivilegeBridge?: WindowsPrivilegeBridge
  private brewTerminalId?: string
  private readonly brewFlights = new Set<Promise<unknown>>()
  private homebrewCoordinator?: HomebrewOperationCoordinator
  private get homebrew() {
    if (!this.homebrewCoordinator) {
      this.homebrewCoordinator = new HomebrewOperationCoordinator({
        inspect: (formula) => this.brewQuery('inspectUpgrade', formula),
        idle: async (snapshot) => {
          await Promise.all([
            ServiceProcessManager.waitForAcceptedLifecycles(),
            Promise.allSettled([...this.rawLifecycleRequests])
          ])
          this.homebrew.assertKnownStarts(snapshot, [...this.unknownServiceStarts.values()])
        },
        running: () =>
          Object.entries(ServiceProcessManager.servicePID).flatMap(([module, entries]) =>
            entries
              .filter((entry) => !entry.companion)
              .map((entry) => ({
                module,
                generation: entry.generation,
                item: { ...entry.item, pid: entry.pid }
              }))
          ),
        run: (id, action, snapshot, progress) => this.runBrewPackage(id, action, snapshot, progress)
      })
      ServiceProcessManager.installationStartGuard = (module, target) =>
        this.homebrew.assertStart(module, target)
    }
    return this.homebrewCoordinator
  }

  private async brewQuery(command: string, ...args: unknown[]) {
    const result: any = await this.send('brew', command, ...args)
    if (result?.code !== 0) throw new Error(result?.msg || 'Homebrew inspection failed')
    return result.data
  }

  private runBrewPackage(
    id: string,
    action: BrewPackageAction,
    snapshot: BrewFormulaSnapshot,
    progress: (data: BrewPackageProgress) => void
  ): Promise<BrewPackageResult> {
    let logs = ''
    let key: string | undefined
    let submitted = false
    const flight: Promise<BrewPackageResult> = (async () => {
      const environment = Object.entries(brewEnvironment({}, true)).map(
        ([name, value]) => `${name}=${value}`
      )
      // Keep brew as a bare command so the terminal's PATH selects it, as in 4.20.2.
      // The recorded identity describes the installation inspected during preparation.
      const args = [
        ...environment,
        'brew',
        action,
        '--formula',
        '--verbose',
        formulaName(snapshot.formula)
      ]
      const command = `exec /usr/bin/env ${args.map(quotePosixShell).join(' ')}`
      const terminal = await nodePtyRuntime.load()
      if (this.serviceLifecycleClosing) throw new Error('Application is shutting down')
      key = await terminal.initNodePty()
      if (this.serviceLifecycleClosing) {
        terminal.stop(key)
        throw new Error('Application is shutting down')
      }
      // Homebrew shares the global NodePTY lifecycle and the existing XTerm input/resize/stop channels.
      const result = await terminal.execAndWait(key, [command], {
        onStarted: () => {
          submitted = true
          this.brewTerminalId = key
          progress({ terminalId: key! })
        },
        onOutput: (data) => {
          logs = (logs + data).slice(-65536)
        }
      })
      const { exitCode, signal, canceled } = result
      const signalName = signal
        ? (Object.entries(constants.signals).find(([, value]) => value === signal)?.[0] ??
          String(signal))
        : null
      const code = signal ? null : exitCode
      return {
        operationId: id,
        action,
        identity: snapshot.identity,
        code,
        signal: signalName,
        canceled,
        logs,
        outcome: code === 0 && !canceled ? 'succeeded' : 'failed',
        error: canceled
          ? 'Homebrew command was terminated'
          : code !== 0
            ? `Homebrew exited with ${signalName ?? code}`
            : undefined
      } satisfies BrewPackageResult
    })()
      .catch((error): BrewPackageResult => ({
        operationId: id,
        action,
        outcome: submitted ? 'unknown' : 'failed',
        error: String(error),
        logs
      }))
      .finally(() => {
        if (this.brewTerminalId === key) this.brewTerminalId = undefined
        this.brewFlights.delete(flight)
      })
    this.brewFlights.add(flight)
    return flight
  }

  private cancelBrewTerminalForShutdown() {
    if (this.brewTerminalId) nodePtyRuntime.peek()?.stop(this.brewTerminalId)
  }

  private homebrewRequest(action: string, param: any[]) {
    return new ForkPromise(async (resolve, reject, on) => {
      try {
        let data: unknown
        if (
          ['prepareUpgrade', 'beginUpgrade', 'executeUpgrade'].includes(action) &&
          process.platform !== 'darwin' &&
          process.platform !== 'linux'
        )
          throw new Error('Homebrew upgrades require macOS or Linux')
        if (action === 'prepareUpgrade')
          data = await this.homebrew.prepareUpgrade(param[0], param[1])
        else if (action === 'beginUpgrade') data = await this.homebrew.beginUpgrade(param[0])
        else if (action === 'executeUpgrade')
          data = await this.homebrew.execute(param[0], (msg) => on({ code: 200, msg }))
        else if (action === 'cancelPendingUpgrade') data = this.homebrew.cancelPending(param[0])
        else if (action === 'packageOperation') {
          if (!['install', 'uninstall'].includes(param[0]))
            throw new Error('Invalid Homebrew action')
          const snapshot = await this.brewQuery('packageSnapshot', param[1])
          data = await this.homebrew.mutate(param[0], snapshot, (msg) => on({ code: 200, msg }))
        }
        resolve({ code: 0, data })
      } catch (error) {
        reject(error)
      }
    })
  }

  private serviceLifecycleClosing = false
  private readonly unknownServiceStarts = new Map<
    string,
    { module: string; item: { bin?: string } }
  >()
  private readonly rawLifecycleRequests = new Set<Promise<void>>()
  private readonly serviceLifecycleRequests = new Set<Promise<void>>()

  constructor(file: string) {
    this.file = file
    EnvSync.setProvider(this.envSyncCoordinator)
  }

  setLanguageSnapshotProvider(provider: () => LanguageRuntimePayload) {
    this.languageSnapshotProvider = provider
  }

  /** Start/register and clear the batch boundary without a query; later forks still share one new query. */
  invalidateStopProcessList(reason: string) {
    this.stopProcessListCache.invalidate(reason)
  }

  /**
   * A batch stop invalidates the short cache first and takes the table only once; the returned list lives in the caller's local variable,
   * is sent with each stopService request, and no batch ID/Map or finally-release protocol is kept.
   */
  fetchStopProcessListSnapshot() {
    return this.stopProcessListCache.get()
  }

  private createForkItem(idleTimeoutMs: number, primary = false, dedicated = false) {
    return new ForkItem(
      this.file,
      {
        idleTimeoutMs,
        primary,
        dedicated,
        forkProcess: (forkFile) => utilityProcess.fork(forkFile)
      },
      this.envSyncBridge,
      this.stopProcessListBridge,
      this.binVersionCacheBridge,
      () => this.languageSnapshotProvider?.(),
      this.windowsPrivilegeBridge
    )
  }

  private sendDedicatedService(fork: ForkItem, module: string, args: any[]) {
    const command = args[1]
    return fork.sendWithTerminalHook(
      (info) => {
        const transition = getDedicatedServiceTransition(module, command, info?.code)
        if (transition === 'pin') fork.pin()
        if (transition === 'unpin') fork.unpin()
      },
      ...args
    )
  }

  private broadcastEnvSyncInvalidated(revision: number) {
    const message: EnvSyncInvalidated = { type: 'env-sync-invalidated', revision }
    const forks = new Set(
      [
        this.ftpsrvFork,
        this.dnsFork,
        this.ollamaChatFork,
        this.llamaCppModelFork,
        ...this.forks,
        ...(this.pluginWorkers.workers() as ForkItem[])
      ].filter((item): item is ForkItem => !!item)
    )
    for (const fork of forks) {
      if (fork.childExited) continue
      try {
        fork.child.postMessage(message)
      } catch {}
    }
  }

  on(fn: Callback) {
    this._on = fn
  }

  /** Preference changes cover the normal pool and dedicated workers; a worker that is exiting does not affect other processes. */
  broadcastWindowsPrivilege(snapshot: WindowsPrivilegeSnapshot) {
    for (const fork of new Set([
      this.ftpsrvFork,
      this.dnsFork,
      this.ollamaChatFork,
      ...this.forks,
      ...(this.pluginWorkers.workers() as ForkItem[])
    ])) {
      if (!fork || fork.childExited) continue
      try {
        fork.child.postMessage({ type: 'windows-privilege-changed', snapshot })
      } catch {}
    }
  }

  send(...args: any[]) {
    const selectionStarted = performanceDiagnosticNow()
    // stopService args must be bound by the caller at dispatch; never re-resolve here by a later current PID/bin,
    // otherwise a late old stop response may target a new instance registered after a replacement.
    const param = [...args]
    const module = param.shift()
    // Once the main entry closes it rejects all new raw requests (including config/hosts writes); only requests already holding an async permit
    // and the exit's own cleanup may continue, so no service start or system write happens after the drain.
    if (
      isServiceLifecycleContextExpired() ||
      (this.serviceLifecycleClosing && !hasServiceLifecyclePermit())
    ) {
      return new ForkPromise((_resolve, reject) =>
        reject(new Error('Application is shutting down'))
      )
    }
    if (serviceLifecycleAction(module, param[0]) === 'start') {
      try {
        this.homebrewCoordinator?.assertStart(module, param[1])
      } catch (error) {
        return new ForkPromise((_resolve, reject) => reject(error))
      }
    }
    if (module === 'brew') {
      if (
        [
          'prepareUpgrade',
          'beginUpgrade',
          'executeUpgrade',
          'cancelPendingUpgrade',
          'packageOperation'
        ].includes(param[0])
      )
        return this.homebrewRequest(param[0], param.slice(1))
    }
    if (param[0] === 'stopService' && !currentServiceStopContext()?.target) {
      let target
      try {
        target = this.homebrewCoordinator?.stopTarget(module, param[1])
      } catch (error) {
        return new ForkPromise((_resolve, reject) => reject(error))
      }
      if (target)
        return new ForkPromise(async (resolve, reject, on) => {
          try {
            const context = currentServiceStopContext()
            const processList = context?.processList ?? (await this.fetchStopProcessListSnapshot())
            const result = await withServiceStopContext(
              { processList, reason: context?.reason ?? 'stop', target },
              () => this.send(...args).on(on)
            )
            resolve(result)
          } catch (error) {
            reject(error)
          }
        })
    }
    // A start (including companion open*) may add processes: invalidate the old list before admission and at the terminal state.
    // stop does not clear the list here, so one parallel stop round can share the first discovery; exit confirmation still uses a new query.
    const lifecycleAction = serviceLifecycleAction(module, param[0])
    const lifecycleTarget = param[1]
    const rawStart = lifecycleAction === 'start' && !hasServiceLifecyclePermit()
    const invalidatesProcessList = lifecycleAction === 'start'
    if (invalidatesProcessList) this.invalidateStopProcessList('service-start-request')
    const rememberUnknownStart = () => {
      const bin = typeof lifecycleTarget?.bin === 'string' ? lifecycleTarget.bin : undefined
      this.unknownServiceStarts.set(JSON.stringify([module, bin]), { module, item: { bin } })
    }
    const track = (request: any) => {
      // Exit also waits for accepted non-lifecycle requests such as hosts/config, avoiding truncating a write by destroying the worker directly.
      // The then callback runs in a microtask after settled is initialized, so it can safely reference itself for cleanup.
      const settled: Promise<void> = Promise.resolve(request).then(
        (info: any) => {
          // Raw starts have no IPC/MCP registration consumer. Consume the fork's
          // declared stop contract before releasing the admission drain.
          if (invalidatesProcessList && info?.outcome === 'unknown') rememberUnknownStart()
          try {
            if (
              rawStart &&
              info?.code === 0 &&
              info.data?.['APP-Service-Start-PID'] &&
              Array.isArray(info.data['APP-Service-Stop-Args'])
            ) {
              ServiceProcessManager.addPid(
                module,
                String(info.data['APP-Service-Start-PID']),
                info.data['APP-Service-Start-Item'] ?? lifecycleTarget,
                info.data['APP-Service-Stop-Args'],
                info.data['APP-Service-Stop-Companion'] === true
              )
            }
          } catch {
            rememberUnknownStart()
          }
          if (invalidatesProcessList) this.invalidateStopProcessList('service-start-settled')
          this.serviceLifecycleRequests.delete(settled)
          this.rawLifecycleRequests.delete(settled)
        },
        () => {
          // A rejected transport cannot establish whether the external start occurred.
          if (invalidatesProcessList) rememberUnknownStart()
          if (invalidatesProcessList) this.invalidateStopProcessList('service-start-settled')
          this.serviceLifecycleRequests.delete(settled)
          this.rawLifecycleRequests.delete(settled)
        }
      )
      this.serviceLifecycleRequests.add(settled)
      if (lifecycleAction) this.rawLifecycleRequests.add(settled)
      return request
    }
    if (this.pluginWorkers.isDedicated(module)) {
      return track(this.pluginWorkers.dispatch(module, param[0], param.slice(1)))
    }
    if (module === 'ftp-srv') {
      if (!this.ftpsrvFork) {
        this.ftpsrvFork = this.createForkItem(TRANSIENT_FORK_IDLE_TIMEOUT_MS)
        this.ftpsrvFork._on = this._on
      }
      return track(this.sendDedicatedService(this.ftpsrvFork, module, args))
    }
    if (module === 'dns') {
      if (!this.dnsFork) {
        this.dnsFork = this.createForkItem(TRANSIENT_FORK_IDLE_TIMEOUT_MS)
        this.dnsFork._on = this._on
      }
      return track(this.sendDedicatedService(this.dnsFork, module, args))
    }
    const fn = param.shift()
    if (module === 'ollama' && ['chat', 'stopOutput'].includes(fn)) {
      if (!this.ollamaChatFork) {
        this.ollamaChatFork = this.createForkItem(TRANSIENT_FORK_IDLE_TIMEOUT_MS)
      }
      return track(this.ollamaChatFork.send(...args))
    }
    if (module === 'llama-cpp' && ['downloadHubModelFile', 'cancelModelDownload'].includes(fn)) {
      if (!this.llamaCppModelFork) {
        this.llamaCppModelFork = this.createForkItem(TRANSIENT_FORK_IDLE_TIMEOUT_MS)
      }
      return this.llamaCppModelFork.send(...args)
    }
    /**
     * Find a thread with no tasks.
     * The first generic item is always the three-minute primary. Every additional generic item
     * is reclaimed ten seconds after becoming idle.
     */
    let find = this.forks.find((item) => item.activeTaskCount === 0 && item.isPrimary)
    if (!find) find = this.forks.find((item) => item.activeTaskCount === 0)
    if (find) {
      console.log('fork find: ', this.forks.indexOf(find), find.isPrimary)
    }
    if (!find) {
      const forksCount = this.forks.length
      console.log('forksCount: ', forksCount, CupCount)
      if (forksCount < CupCount) {
        const primary = this.forks.length === 0
        find = this.createForkItem(
          primary ? PRIMARY_FORK_IDLE_TIMEOUT_MS : TRANSIENT_FORK_IDLE_TIMEOUT_MS,
          primary
        )
        this.forks.push(find)
      } else {
        find = this.forks.shift()!
        this.forks.push(find)
      }
    }
    find._on = this._on
    // Shares rendererKey with the caller's diagnostic scope; later ForkItem logs add the real backend requestKey.
    logWindowsPath('fork.main-worker-selected', {
      workerPid: find.child?.pid,
      primary: find.isPrimary,
      workerLoading: find.loading,
      activeTaskCount: find.activeTaskCount,
      durationMs: performanceDiagnosticElapsed(selectionStarted)
    })
    // Pool selection/worker creation happens before ForkItem.dispatch; time it separately so it is not left as an IPC gap.
    // Only module and selected worker state are recorded here; the original requestKey is created later by ForkItem, so no extra ID is built.
    if (fn === 'stopService') {
      logServiceStopBoundary('fork.main-worker-selected', {
        module,
        workerPid: find.child?.pid,
        primary: find.isPrimary,
        workerLoading: find.loading,
        activeTaskCount: find.activeTaskCount,
        durationMs: performanceDiagnosticElapsed(selectionStarted)
      })
    }
    return track(find.send(...args))
  }

  /** Close every original request entry; accepted operations may still finish with their async permit. */
  beginServiceLifecycleShutdown() {
    this.serviceLifecycleClosing = true
    this.pluginWorkers.beginShutdown()
    this.cancelBrewTerminalForShutdown()
  }

  async drainServiceLifecycleRequests() {
    // Package admission waits for the shared terminal's actual exit.
    await Promise.allSettled([...this.brewFlights])
    try {
      await waitForServiceDrain(
        (async () => {
          while (this.serviceLifecycleRequests.size) {
            await Promise.allSettled([...this.serviceLifecycleRequests])
          }
        })()
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.cancelPendingRequests(reason)
      await Promise.allSettled([...this.serviceLifecycleRequests])
      // A timed-out write may be partially done; record the unknown state explicitly, never replay or claim cleanup.
      const { appDebugLog } = await import('@shared/utils')
      await appDebugLog('[ForkManager][quit][drain-unknown]', reason).catch(() => {})
    }
  }

  /** End only workers that still have requests; a later exit stop may create a new worker to retry registered instances. */
  cancelPendingRequests(reason: string) {
    for (const fork of new Set([
      this.ftpsrvFork,
      this.dnsFork,
      this.ollamaChatFork,
      ...this.forks,
      ...(this.pluginWorkers.workers() as ForkItem[])
    ])) {
      fork?.cancelPendingRequests(reason)
    }
  }

  async broadcastLanguage(message: LanguageChanged) {
    const forks = new Set(
      [
        this.ftpsrvFork,
        this.dnsFork,
        this.ollamaChatFork,
        this.llamaCppModelFork,
        ...this.forks,
        ...(this.pluginWorkers.workers() as ForkItem[])
      ].filter((item): item is ForkItem => !!item && !item.childExited)
    )
    return Promise.all([...forks].map((fork) => fork.sendLanguage(message)))
  }

  broadcastServer(server: unknown) {
    const forks = new Set(
      [
        this.ftpsrvFork,
        this.dnsFork,
        this.ollamaChatFork,
        this.llamaCppModelFork,
        ...this.forks,
        ...(this.pluginWorkers.workers() as ForkItem[])
      ].filter((item): item is ForkItem => !!item && !item.childExited)
    )
    for (const fork of forks) {
      try {
        fork.child.postMessage({ Server: server })
      } catch {}
    }
  }

  async destroy() {
    await Promise.allSettled([...this.brewFlights])
    // Independent workers still close when another worker or cache flush fails.
    const cleanup = await Promise.allSettled([
      this.pluginWorkers.closeAll(),
      this.binVersionCacheStore.flush()
    ])
    this.unsubscribeEnvSync()
    EnvSync.setProvider(undefined)
    this.dnsFork?.destroy()
    this.ftpsrvFork?.destroy()
    this.ollamaChatFork?.destroy()
    this.llamaCppModelFork?.destroy()
    this.forks.forEach((fork) => {
      fork.destroy()
    })
    const failure = cleanup.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
}
