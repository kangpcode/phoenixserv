import { AppHelperError } from '@shared/WindowsHelperState'
import type { WindowsPrivilegeCoordinator } from './WindowsPrivilegeCoordinator'
import { sanitizeWindowsPrivilegeReason } from '@shared/WindowsPrivilegeReason'

/** Request bridge between the main process and trusted UtilityProcesses; dedupe and lease cleanup are isolated per process instance. */
export class WindowsPrivilegeBridge {
  private pending = new WeakMap<object, Set<string>>()
  // Cache at most 128 terminal states per owner; repeated IPC replays the result instead of reinstalling or re-queuing a lease.
  private completed = new WeakMap<object, Map<string, unknown>>()
  constructor(
    private readonly coordinator: WindowsPrivilegeCoordinator,
    private readonly ensureHelper?: (interactive: boolean) => Promise<void>
  ) {}

  handle(message: any, owner: object, reply: (message: unknown) => void): boolean {
    // When a UtilityProcess exited or postMessage failed, release every queued resource of that process.
    // A failed notification must not leave an activeLease that nobody can return, blocking other windows/services.
    const safeReply = (response: unknown) => {
      try {
        reply(response)
      } catch {
        this.detach(owner)
      }
    }
    if (message?.type === 'windows-privilege-release') {
      this.coordinator.release(message.lease, owner)
      return true
    }
    if (message?.type === 'windows-privilege-cancel') {
      // Do not cancel the first choice shared by other requests; this request takes the return path when it later gets a lease.
      this.pending.get(owner)?.delete(message.requestId)
      return true
    }
    if (message?.type !== 'windows-privilege-request') return false
    if (typeof message.requestId !== 'string' || message.requestId.length > 128) return true
    const completed = this.completed.get(owner) ?? new Map<string, unknown>()
    this.completed.set(owner, completed)
    if (completed.has(message.requestId)) {
      safeReply(completed.get(message.requestId))
      return true
    }
    const finish = (response: unknown) => {
      completed.set(message.requestId, response)
      if (completed.size > 128) completed.delete(completed.keys().next().value!)
      safeReply(response)
    }
    const pending = this.pending.get(owner) ?? new Set<string>()
    this.pending.set(owner, pending)
    if (pending.has(message.requestId)) return true
    pending.add(message.requestId)
    const action =
      message.action === 'acquire'
        ? this.coordinator.acquire(owner)
        : message.action === 'resolve' && typeof message.data?.operation === 'string'
          ? this.coordinator
              .resolve({
                operation: message.data.operation.slice(0, 128),
                interactive: message.data.interactive === true,
                // The reason is display-only; limit IPC entries/length and never use it to grant execution permission.
                reason: sanitizeWindowsPrivilegeReason(message.data.reason)
              })
              .then(async (method) => {
                if (!pending.has(message.requestId))
                  throw new Error('Authorization request expired')
                // helper/ready only checks/recovers an existing instance; installation still requires the dedicated IPC confirmed by the UI.
                if (method === 'helper' && message.data.operation === 'helper/ready')
                  await this.ensureHelper?.(message.data.interactive === true)
                return method
              })
          : Promise.reject(new Error('Invalid Windows authorization request'))
    void action
      .then((data) => {
        if (!pending.delete(message.requestId)) {
          // After a fork timeout or exit, a lease nobody can receive must not stay at the head of the queue.
          if (message.action === 'acquire') this.coordinator.release(data, owner)
          return
        }
        finish({ type: 'windows-privilege-response', requestId: message.requestId, data })
      })
      .catch((error) => {
        if (!pending.delete(message.requestId)) return
        finish({
          type: 'windows-privilege-response',
          requestId: message.requestId,
          error: {
            code: error instanceof AppHelperError ? error.code : 'helper_execution_failed',
            message: error instanceof Error ? error.message : String(error)
          }
        })
      })
    return true
  }
  /** Terminal cleanup when a UtilityProcess exits or a send fails; other forks' pending requests are unaffected. */
  detach(owner: object) {
    this.pending.get(owner)?.clear()
    this.pending.delete(owner)
    this.completed.delete(owner)
    this.coordinator.releaseOwner(owner)
  }
}
