import { writePerformanceLog } from '@shared/PerformanceDiagnostics'
import type { SoftInstalled } from '@shared/app'
import { ProcessOwnedPidsByPidAndCommand } from '@shared/Process'
import type { PItem } from '@shared/Process'
import { appDebugLog, isWindows } from '@shared/utils'
import { win32 } from 'node:path'
import { phpServiceLifecycleScope } from '../../fork/module/Php/lifecycle'
import type { ForkManager } from './ForkManager'
import { withServiceStopContext } from '@shared/ServiceStopContext'
import {
  withServiceLifecyclePermit,
  hasServiceLifecyclePermit,
  cancelAcceptedServiceLifecycleOperations,
  waitForServiceDrain,
  isServiceLifecycleContextExpired
} from './ServiceLifecycle'

export { serviceLifecycleAction } from './ServiceLifecycle'

export type ServiceProcessItem = {
  item: SoftInstalled
  pid: string
  command?: string
  /** fork module provides the stopService argument snapshot for the same instance; part of this run's registration only. */
  stopArgs?: any[]
  /** A separately opened panel is stopped too, but never displayed as a database/service runtime instance. */
  companion?: boolean
  /** Monotonic identity for this registration; PID/bin can be reused by a later start. */
  generation: number
}

export type ServiceStopSnapshot = {
  args: any[]
  /** Requested root can already be gone; successful stop still retires this exact generation. */
  rootPid: string
  rootGeneration: number
  /** Registrations visible at dispatch time, used to avoid deleting a later replacement. */
  registrations: Array<{ pid: string; generation: number }>
}

export type ServiceRegistrationSnapshot = Array<{
  pid: string
  generation: number
  bin?: string
}>

/** Per-instance terminal state of the shared batch stop; one failure does not cancel the others, the caller decides whether exit/uninstall may continue. */
export type ServiceStopBatchItem = {
  module: string
  pid: string
  label: string
  status: 'stopped' | 'skipped' | 'failed'
  error?: string
}

/**
 * Only return process trees whose registered root command still exactly matches its snapshot.
 * Compatibility export for existing inspection scripts; production stop now calls fork stopService.
 */
export const ownedServicePids = (
  serviceItems: ServiceProcessItem[],
  processList: PItem[]
): string[] => {
  const pids = serviceItems.flatMap(({ command, pid }) =>
    ProcessOwnedPidsByPidAndCommand(pid, command, processList)
  )
  return Array.from(new Set(pids))
}

/** Compatibility helper for inspection scripts; production no longer captures commands in main. */
export const applyServiceProcessCommandSnapshots = (
  serviceItems: ServiceProcessItem[],
  pids: Set<string>,
  processList: PItem[]
) => {
  const commandByPid = new Map(processList.map((item) => [item.PID, item.COMMAND]))
  for (const serviceItem of serviceItems) {
    const pid = `${serviceItem.pid}`
    if (!pids.has(pid)) {
      continue
    }
    serviceItem.command = commandByPid.get(pid) || undefined
  }
}

/** Identity of a running instance (bin is the only key: the same version can be installed in different paths) */
export type RunningInstance = {
  bin: string
  path?: string
  version?: string | null
  pid: string
}

export type ServiceStatusItem = {
  flag: string
  running: boolean
  /** Every running instance of this module (multiple versions may run in parallel, e.g. php-fpm) */
  instances: RunningInstance[]
  /** Monotonic sequence shared by notifications and terminal states so the renderer can reject stale empty states. */
  revision: number
}

type StatusChangeCallback = (status: ServiceStatusItem) => void

/** The queue only keeps admission order, scope resolution and terminal promises; it stores no module arguments or credentials. */
type ServiceLifecycleQueueEntry = {
  scope: Promise<string>
  completed: Promise<void>
}

class ServiceProcess {
  forkManager?: ForkManager
  servicePID: Record<string, ServiceProcessItem[]> = {}
  private onChangeCallbacks: StatusChangeCallback[] = []
  /** Multiple exit triggers share one round of instance stop, avoiding duplicate database shutdown or duplicate UAC requests. */
  private stopPromise?: Promise<void>
  private nextGeneration = 1
  private nextStatusRevision = 1
  private readonly statusRevisions = new Map<string, number>()
  private lifecycleClosing = false
  // Requests are kept per module in admission order; an empty scope is the module barrier, other scopes are independent instances.
  private readonly lifecycleQueues = new Map<string, Set<ServiceLifecycleQueueEntry>>()
  private readonly lifecycleScopeResolvers = new Map<
    string,
    (target: unknown) => string | undefined
  >()
  private readonly lifecycleOperations = new Set<Promise<unknown>>()

  /** Register a state-change callback (used by the main process to broadcast to the renderer) */
  onStatusChange(cb: StatusChangeCallback) {
    this.onChangeCallbacks.push(cb)
  }

  private emitChange(type: string) {
    this.statusRevisions.set(type, this.nextStatusRevision++)
    const status = this.statusOf(type)
    for (const cb of this.onChangeCallbacks) {
      try {
        cb(status)
      } catch (e) {
        console.log('ServiceProcess onChange callback error: ', e)
      }
    }
  }

  /** Runtime state of one module (memory read only, no process probing). bin is the instance key */
  statusOf(type: string): ServiceStatusItem {
    const list = (this.servicePID[type] ?? []).filter((i) => !!i.pid && !i.companion)
    const instances: RunningInstance[] = list.map((i) => ({
      bin: i.item?.bin,
      path: i.item?.path,
      version: i.item?.version ?? undefined,
      pid: i.pid
    }))
    return {
      flag: type,
      running: instances.length > 0,
      instances,
      revision: this.statusRevisions.get(type) ?? 0
    }
  }

  /** Query runtime state in bulk. Omitting flags returns every module that has a record */
  getStatus(flags?: string[]): Record<string, ServiceStatusItem> {
    const keys = flags && flags.length ? flags : Object.keys(this.servicePID)
    const out: Record<string, ServiceStatusItem> = {}
    for (const k of keys) {
      out[k] = this.statusOf(k)
    }
    return out
  }

  addPid(type: string, pid: string, item: SoftInstalled, stopArgs?: any[], companion = false) {
    // After an accepted request times out, late work still must not add a registration to the exit cleanup snapshot.
    if (
      isServiceLifecycleContextExpired() ||
      (this.lifecycleClosing && !hasServiceLifecyclePermit())
    )
      return
    // Keep the real running PID and the stop arguments provided by the module; a JSON snapshot stops later renderer edits
    // from changing the version/directory of an instance that is already running. Memory only, no new config or module field.
    pid = `${pid}`.trim()
    // -1 and similar are fork sentinels for one-shot commands/daemons, not host processes that stopService can manage.
    // Require a real positive integer; never guess PID validity with a threshold. Every start consumer shares this boundary.
    const numericPid = Number(pid)
    if (!/^\d+$/.test(pid) || !Number.isSafeInteger(numericPid) || numericPid <= 0) return
    // The start PID may be registered/broadcast before the final response; drop the pre-start cache now so an immediate stop
    // cannot hit the old table. Clear only, no query; the later parallel stop still shares main's first new list.
    this.forkManager?.invalidateStopProcessList('service-pid-registered')
    // Normalize to decimal so '00123' and '123' in the process table are not treated as two roots.
    pid = `${numericPid}`
    // Services inside forks such as DNS have no version argument but must still register the host PID for exit cleanup; never JSON.parse(undefined).
    item = JSON.parse(JSON.stringify(item ?? { pid }))
    const args = JSON.parse(JSON.stringify(stopArgs ?? [{ ...item, pid }]))
    if (!this.servicePID[type]) {
      this.servicePID[type] = []
    }
    // Deduplicate by bin: update the pid when the same executable is already registered (e.g. a repeated start)
    const bin = item?.bin
    // PID-signed project/custom services may share one language bin; never merge several projects by bin;
    // companions are registered separately from real services so opening a panel cannot overwrite the database parent PID.
    const existing = this.servicePID[type].find(
      (entry) =>
        !!entry.companion === companion &&
        (bin && args[0]?.bin === bin ? entry.item?.bin === bin : entry.pid === pid)
    )
    if (existing) {
      existing.pid = pid
      existing.item = item
      existing.command = undefined
      existing.stopArgs = args
      existing.companion = companion
      existing.generation = this.nextGeneration++
    } else {
      this.servicePID[type].push({
        item,
        pid,
        stopArgs: args,
        companion,
        generation: this.nextGeneration++
      })
    }
    this.emitChange(type)
  }

  /** The module's own pure policy decides the multi-version start key; module rules never leak into shared UI/MCP entry points. */
  registerLifecycleScope(type: string, resolver: (target: unknown) => string | undefined) {
    this.lifecycleScopeResolvers.set(type, resolver)
  }

  /**
   * Instance queue shared by UI/MCP. A default start is a module barrier and keeps exclusive version switching; a module may register
   * multi-version keys. A standard stop queues by bin/PID and different installs run in parallel, while a target-less stop_all is
   * a module barrier. Instance requests wait for their key and the earlier module barrier, module requests wait for every earlier instance.
   * Target resolution, waiting, fork and terminal registration all run inside the admission permit/budget; exit drains first, then takes the table.
   */
  runLifecycle<T>(
    type: string,
    action: 'start' | 'stop',
    task: (target: any) => Promise<T>,
    target?: unknown | (() => Promise<unknown>)
  ): Promise<T> {
    if (this.lifecycleClosing)
      return Promise.reject(new Error(`Cannot ${action} ${type}: application is shutting down`))
    const queues = this.lifecycleQueues.get(type) ?? new Set<ServiceLifecycleQueueEntry>()
    this.lifecycleQueues.set(type, queues)
    // Freeze predecessors before resolving the version asynchronously: a later stop_all must wait for a slow MCP query,
    // but an earlier start must not wait for a later stop_all, otherwise the wait becomes cyclic.
    const predecessors = [...queues]
    let resolveScope!: (scope: string) => void
    let releaseQueue!: () => void
    const entry: ServiceLifecycleQueueEntry = {
      scope: new Promise<string>((resolve) => {
        resolveScope = resolve
      }),
      completed: new Promise<void>((resolve) => {
        releaseQueue = resolve
      })
    }
    queues.add(entry)
    // Queue time also counts against the request budget. After cancellation the previous request may settle, but it cannot dispatch.
    const operation = withServiceLifecyclePermit('accepted', async () => {
      // MCP version selection may need an async query; it must run inside the accepted operation, not before queuing outside the drain table.
      // The UI already has a snapshot and uses it directly, so both entry points map to the same instance key.
      const selected = typeof target === 'function' ? await target() : target
      if (!hasServiceLifecyclePermit()) throw new Error('Service lifecycle request has expired')
      let scope = this.lifecycleScopeResolvers.get(type)?.(selected)
      if (scope === undefined && action === 'stop') {
        const item =
          selected && typeof selected === 'object'
            ? (selected as { bin?: unknown; pid?: unknown })
            : undefined
        const bin = item?.bin
        const pid = typeof selected === 'string' ? selected : item?.pid
        if (typeof bin === 'string' && bin.trim()) {
          scope = `bin:${isWindows() ? win32.normalize(bin.trim()).toLowerCase() : bin.trim()}`
        } else if (/^[1-9]\d*$/.test(`${pid ?? ''}`)) scope = `pid:${pid}`
      }
      scope ??= ''
      resolveScope(scope)
      await Promise.all(
        predecessors.map(async (previous) => {
          const previousScope = await previous.scope
          // Only wait for the earlier requests of the same instance or the module barrier. Different PHP versions wait for scope resolution only, not for service
          // start to finish; an exclusive module start/stop_all uses an empty scope and waits for every earlier request.
          if (!scope || !previousScope || scope === previousScope) await previous.completed
        })
      )
      if (!hasServiceLifecyclePermit()) throw new Error('Service lifecycle request has expired')
      if (action === 'start') this.installationStartGuard?.(type, selected)
      return task(selected)
    })
    const tracked = operation.finally(() => {
      // A failed target resolution or an expired queue wait must still settle the scope/terminal state. Later requests have their predecessor set
      // frozen, so cancelling the second item cannot let the third skip a still-alive first item.
      resolveScope('')
      releaseQueue()
      queues.delete(entry)
      if (!queues.size && this.lifecycleQueues.get(type) === queues)
        this.lifecycleQueues.delete(type)
      this.lifecycleOperations.delete(tracked)
    }) as Promise<T>
    // Register the full consumer promise before the current call returns; drain waits for terminal callbacks so the start PID
    // is written by the IPC/MCP consumer into the registry before the exit code takes its final snapshot.
    this.lifecycleOperations.add(tracked)
    return tracked
  }

  installationStartGuard?: (module: string, target: unknown) => void

  async waitForAcceptedLifecycles() {
    await Promise.allSettled([...this.lifecycleOperations])
  }

  beginLifecycleShutdown() {
    this.lifecycleClosing = true
  }

  async drainLifecycleRequests() {
    // Repeat because an operation already accepted before closure can enqueue a follow-up
    // lifecycle call as part of its terminal consumer. New external admissions are closed.
    try {
      await waitForServiceDrain(
        (async () => {
          while (this.lifecycleOperations.size) {
            await Promise.allSettled([...this.lifecycleOperations])
          }
        })()
      )
    } catch (error) {
      // A bounded exit cannot just race and abandon the original request: revoke every accepted context and really settle the queue.
      const failure = error instanceof Error ? error : new Error(String(error))
      cancelAcceptedServiceLifecycleOperations(failure)
      this.forkManager?.cancelPendingRequests(failure.message)
      await Promise.allSettled([...this.lifecycleOperations])
      await appDebugLog('[ServiceProcess][quit][drain-unknown]', failure.message).catch(() => {})
    }
  }

  /** Bind a stop command to the exact registration generations visible when it is dispatched. */
  stopSnapshotFor(type: string, target: any): ServiceStopSnapshot | undefined {
    const entries = this.servicePID[type] ?? []
    const value = typeof target === 'string' ? target : target?.pid
    const text = `${value ?? ''}`.trim()
    const pid =
      /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) > 0
        ? `${Number(text)}`
        : text
    // With a PID, match by PID only: a stale page or late stop must not be rewritten into stopping the current generation of the same bin.
    const entry = pid
      ? entries.find((candidate) => candidate.pid === `${pid}`)
      : entries.find(
          (candidate) => !candidate.companion && !!target?.bin && candidate.item?.bin === target.bin
        )
    if (!entry) return undefined
    return {
      args: JSON.parse(JSON.stringify(entry.stopArgs ?? [{ ...entry.item, pid: entry.pid }])),
      rootPid: entry.pid,
      rootGeneration: entry.generation,
      registrations: entries.map(({ pid: registeredPid, generation }) => ({
        pid: registeredPid,
        generation
      }))
    }
  }

  registrationSnapshot(type: string): ServiceRegistrationSnapshot {
    return (this.servicePID[type] ?? []).map(({ pid, generation, item }) => ({
      pid,
      generation,
      bin: item?.bin
    }))
  }

  /** Prune only stale-bin generations that existed when the start request was dispatched. */
  finishStaleBins(type: string, bins: string[], snapshot: ServiceRegistrationSnapshot) {
    if (
      isServiceLifecycleContextExpired() ||
      (this.lifecycleClosing && !hasServiceLifecyclePermit())
    )
      return
    const stale = new Set(bins)
    // A stale fork cleanup result may only affect the generation that existed before the start dispatch and matched by bin; if the
    // same bin restarted meanwhile with a new generation, the late result must not remove the new service from the registry.
    const generations = new Set(
      snapshot.filter(({ bin }) => !!bin && stale.has(bin)).map(({ generation }) => generation)
    )
    this.servicePID[type] = (this.servicePID[type] ?? []).filter(
      (entry) => !generations.has(entry.generation)
    )
    this.emitChange(type)
  }

  /** Only remove registrations from the dispatch snapshot that the fork confirmed stopped. */
  finishStopSnapshot(type: string, snapshot: ServiceStopSnapshot, stoppedPids: string[]) {
    // A stop of the same module may also close the companion of the same service; accept only PIDs/generations from this snapshot,
    // and even if root already exited naturally, unregister only the original generation so PID reuse or a later restart is unaffected.
    const registrations = snapshot.registrations.filter(
      ({ pid, generation }) => pid !== snapshot.rootPid || generation === snapshot.rootGeneration
    )
    this.finishStoppedRegistrations(type, registrations, [...stoppedPids, snapshot.rootPid])
  }

  finishStoppedRegistrations(
    type: string,
    snapshot: ServiceRegistrationSnapshot,
    stoppedPids: string[]
  ) {
    if (
      isServiceLifecycleContextExpired() ||
      (this.lifecycleClosing && !hasServiceLifecyclePermit())
    )
      return
    const stopped = new Set(stoppedPids.map(String))
    const generations = new Set(
      snapshot.filter(({ pid }) => stopped.has(pid)).map(({ generation }) => generation)
    )
    const current = this.servicePID[type] ?? []
    this.servicePID[type] = current.filter((entry) => !generations.has(entry.generation))
    this.emitChange(type)
  }

  /**
   * Parallel orchestration with a shared registration snapshot for exit/MCP/plugin disable. As with the UI one-click stop, dispatch every
   * instance stopService first, then wait for all terminal states; never await instance by instance or build a second kill path in main.
   * Arguments and generations are frozen for this round; a failure belongs to its item and the other trees continue. Native database shutdown
   * and companion order stay with the fork module, and repeated cleanup inside one worker reuses the original stop flight.
   */
  async stopRegisteredInstances(
    types?: string[],
    reason: 'stop' | 'quit' = 'stop'
  ): Promise<ServiceStopBatchItem[]> {
    const selectedTypes = types ? new Set(types) : undefined
    const instances = Object.entries(this.servicePID).flatMap(([module, items]) =>
      (selectedTypes && !selectedTypes.has(module) ? [] : items)
        .filter(({ pid }) => !!pid)
        .map((entry) => {
          // The display label comes from the runtime registration; never guess the stopArgs signature: a project/panel may start with a PID string.
          // The same deep copy feeds dispatch and the snapshot, avoiding a second copy or a reference to a later-mutated version object.
          const args = JSON.parse(
            JSON.stringify(entry.stopArgs ?? [{ ...entry.item, pid: entry.pid }])
          )
          return {
            module,
            pid: entry.pid,
            generation: entry.generation,
            label: String(entry.item?.version ?? entry.item?.bin ?? entry.pid),
            snapshot: {
              args,
              rootPid: entry.pid,
              rootGeneration: entry.generation,
              registrations: items.map(({ pid, generation }) => ({ pid, generation }))
            }
          }
        })
    )
    // One main-process batch stop clears the old table once; never clear per service inside the map or the query merge is lost.
    if (!instances.length) return []
    const manager = this.forkManager
    if (!manager) throw new Error('Fork manager is not initialized')
    manager.invalidateStopProcessList('batch-stop-begin')
    // The first-table query runs before any stop dispatch; the list is held by this round's local variable and sent with the original request.
    // Requests that enter the module later use the passed table directly, so no batchId or follow-up table IPC is needed.
    // A failed query fails every item of this batch explicitly; no bare-PID stop is dispatched and the registry is kept so exit can continue.
    let processList: PItem[]
    try {
      processList = await manager.fetchStopProcessListSnapshot()
    } catch (error) {
      await appDebugLog('[ServiceProcess][batch-stop][snapshot-error]', String(error)).catch(
        () => {}
      )
      return instances.map(({ module, pid, label }) => ({
        module,
        pid,
        label,
        status: 'failed' as const,
        error: String(error)
      }))
    }
    await writePerformanceLog(appDebugLog, '[ServiceProcess][batch-stop][snapshot]', () => ({
      reason,
      processCount: processList.length,
      serviceCount: instances.length
    }))
    // ForkItem sends this optional argument with each stop command. IPC copies the list, so forks never mutate main's
    // first table; this round's local reference is released naturally and no batch registration or release branch is needed.
    return await withServiceStopContext({ processList, reason }, () =>
      Promise.all(
        instances.map(async ({ module, pid, generation, label, snapshot }) => {
          try {
            // A registration already reclaimed by another stop request is not stopped again; a failed registration is kept for logging/retry.
            if (!this.servicePID[module]?.some((entry) => entry.generation === generation)) {
              return { module, pid, label, status: 'skipped' as const }
            }
            await writePerformanceLog(
              appDebugLog,
              '[ServiceProcess][batch-stop][stopping]',
              () => ({ module, pid, reason })
            )
            const result = await manager.send(module, 'stopService', ...snapshot.args).on(() => {})
            // ForkItem resolves both terminal states; check code, and a failure must not unregister the current generation.
            if (result?.code !== 0) {
              throw new Error(
                typeof result?.msg === 'string' ? result.msg : `Failed to stop ${module}`
              )
            }
            const stopped = (result.data?.['APP-Service-Stop-PID'] ?? []).map(String)
            this.finishStopSnapshot(module, snapshot, stopped)
            await writePerformanceLog(
              appDebugLog,
              '[ServiceProcess][batch-stop][completed]',
              () => ({ module, pid, reason })
            )
            return { module, pid, label, status: 'stopped' as const }
          } catch (error) {
            // Isolate errors per instance: keep this generation's registration and let the other modules/versions finish.
            const failure = { module, pid, error: String(error) }
            await appDebugLog(
              '[ServiceProcess][batch-stop][error]',
              JSON.stringify({ ...failure, reason })
            ).catch(() => {})
            return { ...failure, label, status: 'failed' as const }
          }
        })
      )
    )
  }

  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise
    const pending = this.stopAfterDrain()
    this.stopPromise = pending
    try {
      await pending
    } finally {
      // Concurrent exits share this round; an independent follow-up call may retry a previously kept failed instance.
      if (this.stopPromise === pending) this.stopPromise = undefined
    }
  }

  private async stopAfterDrain() {
    this.beginLifecycleShutdown()
    await this.drainLifecycleRequests()
    // Settle the old requests first, then stop the final registration in parallel; every fork has its own terminal bound, so one
    // timeout must not destroy the other workers or revoke the cleanup permit early. A failed exit is logged while the rest continue.
    const results = await withServiceLifecyclePermit(
      'shutdown',
      () => this.stopRegisteredInstances(undefined, 'quit'),
      0
    )
    const failures = results.filter(({ status }) => status === 'failed')
    if (failures.length) {
      await appDebugLog('[ServiceProcess][quit][incomplete]', JSON.stringify(failures)).catch(
        () => {}
      )
    }
  }
}

const serviceProcess = new ServiceProcess()
// Connect PHP's own policy only at the integration point; the queue class and shared service types stay module-agnostic.
serviceProcess.registerLifecycleScope('php', phpServiceLifecycleScope)
export default serviceProcess
