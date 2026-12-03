import { randomUUID } from 'node:crypto'
import { AppHelperError, type WindowsElevationMethod } from '@shared/WindowsHelperState'
import {
  WINDOWS_ELEVATION_CHOICE_VERSION,
  type WindowsPrivilegeRequest,
  type WindowsPrivilegeSnapshot
} from '@shared/WindowsPrivilege'
import {
  sanitizeWindowsPrivilegeReason,
  type WindowsPrivilegeChoice,
  type WindowsPrivilegeReason
} from '@shared/WindowsPrivilegeReason'

type Choice = WindowsPrivilegeChoice
type Deps = {
  read(): { method?: WindowsElevationMethod; choiceVersion?: number }
  save(method: WindowsElevationMethod, version: number): void
  publish(snapshot: WindowsPrivilegeSnapshot): void
  prompt(choice: Choice): boolean
  dismiss?(id: string): void
  elevated(): Promise<boolean>
  onNotificationError?(error: unknown): void
}

/**
 * The single privilege coordinator in the main process. Config saving, the first choice and execution leases are chained here;
 * renderer/fork only send intents, so several services never open their own choice dialog or start UAC at once.
 * elevated is display-only; execution still checks the effective token in the executing process.
 */
export class WindowsPrivilegeCoordinator {
  private revision = 0
  private choice?: {
    id: string
    operation: string
    /** Snapshot shown when the action first triggers; later merged requests never silently change the reason the user is reading. */
    reason?: WindowsPrivilegeReason
    promise: Promise<WindowsElevationMethod>
    resolve: (method: WindowsElevationMethod) => void
    reject: (error: Error) => void
  }
  private disposed = false
  // A normal exit still cleans hosts with the saved method; closing only closes the first choice/settings entries,
  // and must not delete leases needed by running work or exit cleanup like dispose does.
  private closing = false
  private leases = new Map<
    string,
    { resolve: (id: string) => void; reject: (error: Error) => void; owner: object }
  >()
  private activeLease?: string

  constructor(private readonly deps: Deps) {}

  /** Read a consistent preference and version snapshot; a failed token probe does not block the main window from starting. */
  async snapshot(): Promise<WindowsPrivilegeSnapshot> {
    return {
      ...this.deps.read(),
      revision: this.revision,
      elevated: await this.deps.elevated().catch(() => false)
    }
  }

  /** Window notifications are a display side effect; they must not leave a committed choice or cancellation pending. */
  private notify(action: () => unknown) {
    try {
      action()
    } catch (error) {
      try {
        this.deps.onNotificationError?.(error)
      } catch {
        // A logging failure must not change the terminal state of a privilege request.
      }
    }
  }

  /**
   * Only an explicit click writes choiceVersion. Commit synchronously before releasing the waiters,
   * so a failed config save is never treated as a successful authorization; a choiceId from an old window cannot override the new choice.
   */
  async select(method: unknown, choiceId?: string): Promise<WindowsPrivilegeSnapshot> {
    if (method !== 'uac' && method !== 'helper')
      throw new Error('Invalid Windows authorization method')
    if (choiceId && choiceId !== this.choice?.id)
      throw new Error('Authorization choice has expired')
    if (this.disposed || this.closing) throw new Error('Application is closing')
    // The two fields are saved atomically; on failure the original choice window and every waiting request are kept.
    this.deps.save(method, WINDOWS_ELEVATION_CHOICE_VERSION)
    this.revision += 1
    const pending = this.choice
    this.choice = undefined
    if (pending) {
      // The terminal state precedes the async token read and window notification; an exit/notify failure must not lose these waiters.
      pending.resolve(method)
      this.notify(() => this.deps.dismiss?.(pending.id))
    }
    const snapshot = await this.snapshot()
    if (!this.disposed) this.notify(() => this.deps.publish(snapshot))
    return snapshot
  }

  /** Cancel ends only the current batch of requests; it saves no default value and does not switch to another method. */
  cancel(choiceId?: string) {
    if (!this.choice || (choiceId && choiceId !== this.choice.id)) return
    const pending = this.choice
    this.choice = undefined
    pending.reject(
      new AppHelperError(
        'windows_choice_cancelled',
        'Windows authorization selection was cancelled'
      )
    )
    this.notify(() => this.deps.dismiss?.(pending.id))
  }

  /** Keep the choice when the renderer is not ready; present() is called again after the window has initialized. */
  present() {
    if (this.closing || this.disposed) return
    const choice = this.choice
    if (choice) {
      this.notify(() =>
        this.deps.prompt({
          id: choice.id,
          operation: choice.operation,
          ...(choice.reason ? { reason: choice.reason } : {})
        })
      )
    }
  }

  /**
   * A background request may only use an explicitly chosen Helper; UAC/first choice must come from an interactive request.
   * Several real privilege failures merge into one window; reading/leaving does not cancel automatically, the user decides.
   * Only a choice, cancellation or dispose ends this batch; execution and lease timeouts belong to their owners.
   */
  resolve(request: WindowsPrivilegeRequest): Promise<WindowsElevationMethod> {
    if (this.disposed) return Promise.reject(new Error('Application is closing'))
    const saved = this.deps.read()
    if (!request.interactive) {
      if (saved.choiceVersion === WINDOWS_ELEVATION_CHOICE_VERSION && saved.method === 'helper')
        return Promise.resolve('helper')
      return Promise.reject(
        new AppHelperError(
          'windows_authorization_required',
          'This operation requires interactive Windows authorization'
        )
      )
    }
    if (
      saved.choiceVersion === WINDOWS_ELEVATION_CHOICE_VERSION &&
      (saved.method === 'helper' || saved.method === 'uac')
    ) {
      return Promise.resolve(saved.method)
    }
    // Exit cleanup may use a confirmed method, but a user who has not chosen must not be made to
    // wait for a new, indefinite first prompt during exit. File operations a normal/admin process can finish do not go through here.
    if (this.closing)
      return Promise.reject(
        new AppHelperError(
          'windows_authorization_required',
          'Choose a Windows authorization method before quitting'
        )
      )
    if (this.choice) return this.choice.promise
    let resolve!: (method: WindowsElevationMethod) => void
    let reject!: (error: Error) => void
    const promise = new Promise<WindowsElevationMethod>((yes, no) => {
      resolve = yes
      reject = no
    })
    const id = randomUUID()
    // File writes in main itself bypass the fork bridge but must still validate/copy the same reason payload.
    this.choice = {
      id,
      operation: request.operation,
      reason: sanitizeWindowsPrivilegeReason(request.reason),
      promise,
      resolve,
      reject
    }
    this.present()
    return promise
  }

  /** FIFO leases serialize install, disable and privileged execution across all forks; the holder must release in finally. */
  acquire(owner: object): Promise<string> {
    if (this.disposed) return Promise.reject(new Error('Application is closing'))
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      this.leases.set(id, { resolve, reject, owner })
      this.nextLease()
    })
  }

  /** A UUID is not enough; it must also match the UtilityProcess/main object holding the lease. */
  release(id: string, owner: object) {
    if (this.leases.get(id)?.owner !== owner) return
    this.leases.delete(id)
    if (id === this.activeLease) this.activeLease = undefined
    this.nextLease()
  }

  /**
   * Remove every lease of the exiting owner in one batch before waking the queue. Releasing one by one during cleanup
   * could wrongly hand the next lease to the same exiting owner and let a disconnected request reach execution.
   */
  releaseOwner(owner: object) {
    for (const [id, lease] of [...this.leases]) {
      if (lease.owner === owner) {
        lease.reject(new Error('Authorization requester exited'))
        this.leases.delete(id)
        if (id === this.activeLease) this.activeLease = undefined
      }
    }
    this.nextLease()
  }

  private nextLease() {
    if (this.activeLease) return
    const next = this.leases.entries().next().value
    if (!next) return
    this.activeLease = next[0]
    next[1].resolve(next[0])
  }

  /** Exit phase one: end the first choice and keep the chosen authorization and leases until service/hosts cleanup finishes. */
  beginShutdown() {
    this.closing = true
    this.cancel()
  }

  /** Preparing the Helper during exit may only check an existing instance; it must not prompt an install or repair for cleanup. */
  isClosing() {
    return this.closing || this.disposed
  }

  /** Closing the app ends every request that was never granted, without waiting for the renderer to send a cancellation. */
  dispose() {
    this.disposed = true
    this.cancel()
    for (const lease of this.leases.values()) lease.reject(new Error('Application is closing'))
    this.leases.clear()
    this.activeLease = undefined
  }
}
