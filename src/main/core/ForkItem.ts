import {
  performanceDiagnosticValue,
  runPerformanceDiagnostic,
  performanceDiagnosticElapsed,
  performanceDiagnosticNow
} from '@shared/PerformanceDiagnostics'
import type { UtilityProcess } from 'electron'
import type { PluginRuntimeDescriptor } from '@shared/plugin/PluginRuntime'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ForkPromise } from '@shared/ForkPromise'
import {
  isLanguageChangedAck,
  type LanguageChanged,
  type LanguageRuntimePayload
} from '@shared/LanguageProtocol'
import type { BinVersionCacheBridge } from './BinVersionCacheBridge'
import type { EnvSyncBridge } from './EnvSyncBridge'
import { ForkIdleLifecycle, type ForkIdleScheduler } from './ForkIdleLifecycle'
import type { StopProcessListBridge } from './StopProcessListBridge'
import type { WindowsPrivilegeBridge } from './WindowsPrivilegeBridge'
import { getWindowsPrivilegeInteraction } from '@shared/WindowsPrivilege'
import { currentServiceStopContext } from '@shared/ServiceStopContext'
import { logServiceStopBoundary } from '@shared/ServiceStopDiagnostics'
import { bindWindowsPathLogger, isWindowsPathCommand } from '@shared/WindowsPathDiagnostics'
import {
  SERVICE_REQUEST_TIMEOUT_MS,
  serviceLifecycleAction,
  onServiceLifecycleCancellation
} from './ServiceLifecycle'

type Callback = (...args: any) => void

export type ForkItemOptions = {
  dedicated?: boolean
  closeTimeoutMs?: number
  idleTimeoutMs: number
  primary: boolean
  idleScheduler?: ForkIdleScheduler
  forkProcess: (file: string) => UtilityProcess
  killProcess?: (pid: number) => void
}

type ForkItemCallback = {
  /** Only transport timing for stop requests; no first table or business extension args are stored. */
  stopTrace?: { module: string; started: number }
  /** Capture the original PATH request scope; retiring terminal/worker callbacks must not borrow the diagnostic context of a later request. */
  pathTrace?: ReturnType<typeof bindWindowsPathLogger>
  resolve: Callback
  on: Callback
  onTerminal?: (info: any) => void
  timer?: ReturnType<typeof setTimeout>
  cancelSubscription?: () => void
}

function createRequestId(length = 32) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'
  let value = ''
  for (let index = 0; index < length; index += 1) {
    value += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return value
}

export class ForkItem {
  private workerStartedAt = performanceDiagnosticNow()
  forkFile: string
  child: UtilityProcess
  childExited = false
  pid?: number
  loading = false
  _on: Callback = () => {}
  callback: Record<string, ForkItemCallback>
  readonly isPrimary: boolean
  private readonly lifecycle: ForkIdleLifecycle
  private readonly forkProcess: (file: string) => UtilityProcess
  private readonly killProcess: (pid: number) => void
  private readonly languageAcks = new Map<
    string,
    { resolve: (value: boolean) => void; timer: NodeJS.Timeout }
  >()
  // Marks the real process object as retired; a late spawn/message must not let a broken worker recover or take a new lease.
  private readonly retiredChildren = new WeakSet<UtilityProcess>()
  // After the whole ForkItem is destroyed, terminal hooks may not recreate the process; a normal worker retirement still allows retries.
  private disposed = false
  private readonly dedicated: boolean
  private readonly closeTimeoutMs: number
  private readonly childExits = new WeakMap<
    UtilityProcess,
    { promise: Promise<void>; resolve: () => void }
  >()
  private closing?: Promise<void>
  private pluginInitialization?: {
    generation: string
    resolve: () => void
    reject: (error: Error) => void
    timer: NodeJS.Timeout
  }

  get actualExit(): Promise<void> {
    return this.childExits.get(this.child)!.promise
  }

  initializePlugin(descriptor: PluginRuntimeDescriptor) {
    if (!this.dedicated || this.disposed)
      return Promise.reject(new Error('plugin_initialization_failed'))
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pluginInitialization = undefined
        reject(new Error('plugin_initialization_timeout'))
      }, 30_000)
      this.pluginInitialization = {
        generation: descriptor.workerGeneration,
        resolve,
        reject,
        timer
      }
      try {
        this.child.postMessage({ type: 'plugin-worker-initialize', descriptor })
      } catch {
        this.rejectPluginInitialization()
      }
    })
  }

  closeAndWait(): Promise<void> {
    if (this.closing) return this.closing
    this.disposed = true
    this.lifecycle.dispose()
    const child = this.child
    const exited = this.childExits.get(child)!.promise
    this.closing = new Promise<void>((resolve, reject) => {
      let forceTimer: NodeJS.Timeout | undefined
      const timer = setTimeout(() => {
        this.destroyChild({ code: 1, msg: 'plugin_result_unknown' })
        forceTimer = setTimeout(() => reject(new Error('plugin_exit_timeout')), this.closeTimeoutMs)
      }, this.closeTimeoutMs)
      void exited.then(() => {
        clearTimeout(timer)
        if (forceTimer) clearTimeout(forceTimer)
        resolve()
      })
      try {
        if (!this.childExited) child.postMessage({ type: 'plugin-worker-shutdown' })
      } catch {
        this.destroyChild({ code: 1, msg: 'plugin_result_unknown' })
      }
    })
    return this.closing
  }

  private rejectPluginInitialization() {
    const pending = this.pluginInitialization
    this.pluginInitialization = undefined
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(new Error('plugin_initialization_failed'))
    }
  }

  constructor(
    file: string,
    options: ForkItemOptions,
    private readonly envSyncBridge: EnvSyncBridge,
    private readonly stopProcessListBridge: StopProcessListBridge,
    private readonly binVersionCacheBridge: BinVersionCacheBridge,
    private readonly languageSnapshotProvider: () => LanguageRuntimePayload | undefined,
    // The owner is the real UtilityProcess object; after a worker restart the old lease/request cache must not be reused.
    private readonly windowsPrivilegeBridge?: WindowsPrivilegeBridge
  ) {
    this.dedicated = options.dedicated === true
    this.closeTimeoutMs = options.closeTimeoutMs ?? 10_000
    this.forkFile = file
    this.isPrimary = options.primary
    this.callback = {}
    this.forkProcess = options.forkProcess
    this.killProcess = options.killProcess ?? ((pid) => process.kill(pid))
    this.lifecycle = new ForkIdleLifecycle(
      options.idleTimeoutMs,
      () => this.destroyChild(),
      options.idleScheduler
    )

    this.loading = true
    const child = this.forkProcess(file)
    this.child = child
    logServiceStopBoundary('fork.main-worker-created', {
      workerPid: child.pid,
      primary: this.isPrimary
    })
    this.attachChild(child)
    this.postInitialization(child)
    if (this.dedicated) this.pin()
  }

  get activeTaskCount() {
    return this.lifecycle.activeTaskCount
  }

  get isPinned() {
    return this.lifecycle.isPinned
  }

  pin() {
    this.lifecycle.pin()
  }

  unpin() {
    this.lifecycle.unpin()
  }

  onMessage(child: UtilityProcess, message: any) {
    // Check identity before every bridge call, otherwise a request from the old worker is queued while its response is silently dropped.
    if (child !== this.child || this.childExited || this.retiredChildren.has(child)) {
      this.windowsPrivilegeBridge?.detach(child)
      return
    }
    try {
      if (
        this.windowsPrivilegeBridge?.handle(message, child, (response) => {
          if (child !== this.child || this.childExited || this.retiredChildren.has(child))
            throw new Error('Fork authorization owner has retired')
          // Let the bridge layer handle send failures and reclaim the owner lease; never swallow a disconnect error.
          child.postMessage(response)
        })
      )
        return
    } catch (error) {
      // An auth-bridge sync error must settle this worker's pending requests and reclaim the lease, never escape from the message callback.
      this.destroyChild({ code: 1, msg: `Fork authorization failed: ${String(error)}` })
      return
    }
    if (message?.type === 'plugin-worker-ready' || message?.type === 'plugin-worker-failed') {
      const pending = this.pluginInitialization
      if (pending && pending.generation === message.workerGeneration) {
        this.pluginInitialization = undefined
        clearTimeout(pending.timer)
        if (message.type === 'plugin-worker-ready') pending.resolve()
        else pending.reject(new Error('plugin_initialization_failed'))
      }
      return
    }
    if (isLanguageChangedAck(message)) {
      const pending = this.languageAcks.get(message.requestId)
      if (pending) {
        clearTimeout(pending.timer)
        this.languageAcks.delete(message.requestId)
        pending.resolve(true)
      }
      return
    }
    if (
      this.envSyncBridge.handle(message, (response) => {
        try {
          child.postMessage(response)
        } catch {}
      })
    ) {
      return
    }
    if (
      this.stopProcessListBridge.handle(message, (response) => {
        try {
          child.postMessage(response)
        } catch {}
      })
    ) {
      return
    }
    if (
      this.binVersionCacheBridge.handle(message, (response) => {
        try {
          child.postMessage(response)
        } catch {}
      })
    ) {
      return
    }
    const { on, key, info } = message ?? {}
    if (on) {
      this._on({ key, info })
      return
    }
    const fn = this.callback[key]
    if (!fn) return
    if (info?.code === 0 || info?.code === 1) {
      fn.pathTrace?.('fork.main-terminal-received', { workerPid: child.pid, code: info.code })
      if (fn.stopTrace) {
        logServiceStopBoundary('fork.main-terminal-received', {
          requestKey: key,
          module: fn.stopTrace.module,
          workerPid: child.pid,
          code: info.code,
          durationMs: performanceDiagnosticElapsed(fn.stopTrace.started)
        })
      }
      // Commit this request's terminal state first, then run re-entrant hooks; hooks destroying/rebuilding the worker do not affect the new task count.
      delete this.callback[key]
      if (fn.timer) clearTimeout(fn.timer)
      fn.cancelSubscription?.()
      this.lifecycle.taskSettled()
      try {
        fn.onTerminal?.(info)
      } catch {}
      fn.resolve(info)
    } else if (info?.code === 200) {
      fn.on(info)
    }
  }

  send(...args: any[]) {
    return this.dispatch(undefined, args)
  }

  sendWithTerminalHook(onTerminal: (info: any) => void, ...args: any[]) {
    return this.dispatch(onTerminal, args)
  }

  sendLanguage(message: LanguageChanged, timeoutMs = 1_000) {
    if (this.childExited) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.languageAcks.delete(message.requestId)
        resolve(false)
      }, timeoutMs)
      this.languageAcks.set(message.requestId, { resolve, timer })
      try {
        this.child.postMessage(message)
      } catch {
        clearTimeout(timer)
        this.languageAcks.delete(message.requestId)
        resolve(false)
      }
    })
  }

  isChildDisabled() {
    if (this.loading) return false
    return this.childExited || !this.pid
  }

  destroy() {
    this.disposed = true
    this.lifecycle.dispose()
    this.destroyChild()
  }

  /** The exit budget ends the transport; a service/write operation without a terminal state is never reported as cancelled or successful. */
  cancelPendingRequests(reason: string) {
    if (Object.keys(this.callback).length) this.destroyChild({ code: 1, msg: reason })
  }

  private dispatch(onTerminal: ((info: any) => void) | undefined, args: any[]) {
    return new ForkPromise((resolve, reject, on) => {
      if (this.disposed) {
        reject(new Error('Fork item has been destroyed'))
        return
      }
      const thenKey = createRequestId()
      const pathTrace = isWindowsPathCommand(args[0], args[1])
        ? bindWindowsPathLogger({ requestKey: thenKey, command: args[1] })
        : undefined
      // Start timing after the worker is chosen and before a possible rebuild/init/serialization, covering the original log gap.
      const stopTrace = performanceDiagnosticValue(
        () =>
          args[1] === 'stopService'
            ? { module: String(args[0]), started: performanceDiagnosticNow() }
            : undefined,
        undefined
      )
      const trace = (stage: string, data: Record<string, unknown> = {}) =>
        runPerformanceDiagnostic(() => {
          const pathDetails = { ...data }
          delete pathDetails.error // the original error still goes through the business reply; the new diagnostic does not copy free-form error text
          pathTrace?.(stage, { workerPid: this.child?.pid, ...pathDetails })
          if (stopTrace) {
            logServiceStopBoundary(stage, {
              requestKey: thenKey,
              module: stopTrace.module,
              workerPid: this.child?.pid,
              durationMs: performanceDiagnosticElapsed(stopTrace.started),
              ...data
            })
          }
        })
      trace('fork.main-dispatch-begin', {
        workerLoading: this.loading,
        workerExited: this.childExited,
        primary: this.isPrimary,
        activeTaskCount: this.activeTaskCount,
        workerAgeMs: performanceDiagnosticElapsed(this.workerStartedAt)
      })
      let started = false
      try {
        let child = this.child
        if (this.dedicated && this.isChildDisabled()) throw new Error('plugin_worker_exited')
        if (this.isChildDisabled()) {
          // Finish the old worker and its tasks first, then register the new task; old cleanup must not clear the new task count.
          this.destroyChild()
          if (this.disposed) throw new Error('Fork item has been destroyed')
          // The old task's terminal hook may already have rebuilt the process; reuse it instead of replacing it again.
          child = this.child
          if (this.isChildDisabled()) {
            this.loading = true
            this.workerStartedAt = performanceDiagnosticNow()
            child = this.forkProcess(this.forkFile)
            this.childExited = false
            this.child = child
            this.attachChild(child)
            trace('fork.main-worker-recreated')
          }
        }
        this.lifecycle.taskStarted()
        started = true
        const callback: ForkItemCallback = { resolve, on, onTerminal, stopTrace, pathTrace }
        this.callback[thenKey] = callback
        callback.cancelSubscription = onServiceLifecycleCancellation((error) => {
          if (this.child === child && this.callback[thenKey] === callback) {
            this.destroyChild({ code: 1, msg: error.message })
          }
        })
        if (serviceLifecycleAction(args[0], args[1])) {
          // End the wait and retire the real worker when a service request never returns; old messages cannot restore the registration,
          // and the other requests of the same worker fail too; the underlying OS service may still run, so the result stays unknown.
          callback.timer = setTimeout(() => {
            if (this.callback[thenKey] === callback) {
              this.destroyChild({
                code: 1,
                msg: 'Fork service request timed out; result is unknown'
              })
            }
          }, SERVICE_REQUEST_TIMEOUT_MS)
        }
        trace('fork.main-initialization-send-begin')
        this.postInitialization(child, args[0], thenKey, args[1])
        trace('fork.main-initialization-sent')
        // Send the stopService args (full first table/exit reason) with the command, saving the follow-up list IPC.
        // Keep a separate field; the dispatcher inserts the second argument uniformly so mutable module args never mix in.
        const stopContext = currentServiceStopContext()
        trace('fork.main-command-send-begin', {
          snapshotCount: stopContext?.processList.length,
          reason: stopContext?.reason
        })
        child.postMessage(
          stopContext
            ? { type: 'service-stop-command', commands: [thenKey, ...args], stopContext }
            : [thenKey, ...args]
        )
        trace('fork.main-command-sent')
      } catch (error) {
        trace('fork.main-dispatch-failed', { error: String(error) })
        const pending = this.callback[thenKey]
        if (pending?.timer) clearTimeout(pending.timer)
        pending?.cancelSubscription?.()
        delete this.callback[thenKey]
        if (started) this.lifecycle.taskSettled()
        // When postMessage already failed, do not reuse the connection: reclaim its privilege owner and other pending tasks immediately.
        if (started) this.destroyChild()
        // A failed creation must allow the next request to create again and never stay in loading forever.
        if (this.childExited) this.loading = false
        reject(error)
      }
    })
  }

  private postInitialization(
    child: UtilityProcess,
    module?: string,
    requestKey?: string,
    command?: string
  ) {
    const server = JSON.parse(JSON.stringify(Server))
    // Capture the current AsyncLocalStorage intent before each command send; never reuse the interaction flag of the previous task.
    server.WindowsPrivilegeInteractive = getWindowsPrivilegeInteraction()
    child.postMessage({
      Server: server,
      Language: this.languageSnapshotProvider(),
      ...performanceDiagnosticValue(
        () => (module && requestKey ? { ForkModule: module, ForkRequestKey: requestKey } : {}),
        {}
      ),
      // Diagnostic metadata only; it takes no part in command routing or authorization, and public stopService/plugin args stay unchanged.
      ...(isWindowsPathCommand(module, command) ? { ForkPathCommand: command } : {})
    })
  }

  private attachChild(child: UtilityProcess) {
    let resolve!: () => void
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    this.childExits.set(child, { promise, resolve })
    child.on('message', (message) => this.onMessage(child, message))
    child.on('error', (type, location, report) => this.onError(child, type, location, report))
    child.on('exit', () => this.onExit(child))
    child.on('spawn', () => this.onSpawn(child))
  }

  private onError(child: UtilityProcess, type: string, location: string, report: string) {
    if (child !== this.child) return
    logServiceStopBoundary('fork.main-worker-error', {
      workerPid: child.pid,
      ...(this.dedicated ? { type: 'plugin_worker_error' } : { type, location })
    })
    this.loading = false
    const error = this.dedicated
      ? 'plugin_worker_error'
      : JSON.stringify({ type, location, report })
    if (!this.dedicated)
      appendFile(join(global.Server.BaseDir!, 'fork.error.txt'), `\n${error}`).catch(() => {})
    // error does not guarantee a later exit; retire proactively and terminate the worker, returning all privilege owner resources immediately.
    this.destroyChild({ code: 1, msg: error })
  }

  private onExit(child: UtilityProcess) {
    // Even retired children must fulfill the real-exit contract before owner replacement.
    this.childExits.get(child)?.resolve()
    if (child === this.child) this.rejectPluginInitialization()
    logServiceStopBoundary('fork.main-worker-exited', { workerPid: child.pid })
    // Even a replaced old worker still needs its privilege requests and queued leases cleaned up.
    this.windowsPrivilegeBridge?.detach(child)
    // The exit after a proactive retirement is only a late confirmation; it must not reset requests created by the terminal hook.
    if (this.retiredChildren.has(child)) return
    this.retiredChildren.add(child)
    if (child !== this.child) return
    this.childExited = true
    this.pid = undefined
    this.loading = false
    this.lifecycle.childExited()
    this.resolveLanguageAcks()
    this.settleCallbacks({
      code: 1,
      msg: this.dedicated ? 'plugin_result_unknown' : 'Fork process exited',
      ...(this.dedicated ? { outcome: 'unknown' } : {})
    })
  }

  private onSpawn(child: UtilityProcess) {
    if (child !== this.child || this.retiredChildren.has(child)) return
    this.childExited = false
    this.pid = child.pid
    this.loading = false
    // spawn only means the OS worker exists; fork.entry-ready proves the static import and listeners are ready.
    logServiceStopBoundary('fork.main-worker-spawned', {
      workerPid: child.pid,
      primary: this.isPrimary,
      durationMs: performanceDiagnosticElapsed(this.workerStartedAt)
    })
    console.log('onSpawn: ', this.pid)
  }

  private resolveLanguageAcks() {
    for (const pending of this.languageAcks.values()) {
      clearTimeout(pending.timer)
      pending.resolve(false)
    }
    this.languageAcks.clear()
  }

  private settleCallbacks(info: any) {
    info = { ...info, outcome: 'unknown' }
    // The lifecycle was reset before retirement. Detach the whole old callback batch first, then call the re-entrant terminal hook;
    // tasks created by the hook use the new map and cannot be deleted or decremented by old cleanup.
    const callbacks = this.callback
    this.callback = {}
    for (const [requestKey, callback] of Object.entries(callbacks)) {
      callback.pathTrace?.('fork.main-request-retired', {
        workerPid: this.child?.pid,
        code: info.code
      })
      // Worker exit/timeout also settles the original callback; record it separately from a real success and never fabricate success.
      if (callback.stopTrace) {
        logServiceStopBoundary('fork.main-request-retired', {
          requestKey,
          module: callback.stopTrace.module,
          workerPid: this.child?.pid,
          code: info.code,
          durationMs: performanceDiagnosticElapsed(callback.stopTrace.started)
        })
      }
      if (callback.timer) clearTimeout(callback.timer)
      callback.cancelSubscription?.()
      try {
        callback.onTerminal?.(info)
      } catch {}
      callback.resolve(info)
    }
  }

  private destroyChild(info = { code: 1, msg: 'Fork process destroyed' }) {
    const child = this.child
    // Clean the owner even if exit already happened; WeakSet and bridge.detach are both idempotent.
    this.windowsPrivilegeBridge?.detach(child)
    if (this.childExited) return
    this.retiredChildren.add(child)
    const pid = child?.pid || this.pid
    logServiceStopBoundary('fork.main-worker-retired', { workerPid: pid })
    this.childExited = true
    this.pid = undefined
    this.loading = false
    this.lifecycle.childExited()
    // Proactive destroy and natural exit share owner cleanup, preventing a background privilege request from blocking the global queue.
    this.resolveLanguageAcks()
    this.rejectPluginInitialization()
    this.settleCallbacks(
      this.dedicated ? { code: 1, msg: 'plugin_result_unknown', outcome: 'unknown' } : info
    )
    try {
      child?.kill()
    } catch {}
    try {
      if (pid) this.killProcess(pid)
    } catch {}
  }
}
