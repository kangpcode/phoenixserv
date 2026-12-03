import { AsyncLocalStorage } from 'node:async_hooks'

type ServiceLifecyclePermit = 'accepted' | 'shutdown'
type ServiceLifecycleContext = {
  permit: ServiceLifecyclePermit
  active: boolean
  cancel?: (error: Error) => void
  onCancel: Set<(error: Error) => void>
}

/** A user request may queue for up to six minutes; a normal exit gives accepted requests thirty seconds to settle. */
export const SERVICE_REQUEST_TIMEOUT_MS = 360_000
export const SERVICE_DRAIN_TIMEOUT_MS = 30_000
const acceptedContexts = new Set<ServiceLifecycleContext>()

const lifecyclePermit = new AsyncLocalStorage<ServiceLifecycleContext>()

/**
 * main applies the same classifier to UI/MCP admission and the final ForkManager gate, so a raw
 * start/open cannot bypass the exit drain. open* covers commands that start companions such as a database or admin panel.
 */
export function serviceLifecycleAction(
  module: string,
  command: unknown
): 'start' | 'stop' | undefined {
  if (command === 'stopService') return 'stop'
  if (
    command === 'startService' ||
    command === 'startUiServer' ||
    command === 'startGroupServer' ||
    (module === 'cloudflare-tunnel' && command === 'start') ||
    (typeof command === 'string' && command.startsWith('open'))
  )
    return 'start'
  if (command === 'stopGroupService') return 'stop'
  return undefined
}

/**
 * Only requests already admitted before closing get a temporary permit for their whole async chain. AsyncLocalStorage lets a queued task
 * still pass the fork gate after resuming; the terminal state revokes active immediately, so detached background callbacks cannot inherit the exit permit.
 */
export async function withServiceLifecyclePermit<T>(
  permit: ServiceLifecyclePermit,
  task: () => T | PromiseLike<T>,
  timeoutMs = SERVICE_REQUEST_TIMEOUT_MS
): Promise<T> {
  const context: ServiceLifecycleContext = { permit, active: true, onCancel: new Set() }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // A timeout does not cancel the OS process, so the send/register permit of this context is revoked at the same time; a late consumer
    // cannot register a new service after the exit snapshot or turn an unknown stop into success. The underlying request is closed by ForkItem.
    const canceled = new Promise<never>((_resolve, reject) => {
      context.cancel = (error) => {
        if (!context.active) return
        context.active = false
        // Retire the real worker this context is waiting for first; releasing the queue alone must not let the old start continue in parallel.
        for (const cancel of [...context.onCancel]) {
          try {
            cancel(error)
          } catch {
            // A failing settle hook must not block the retirement of other requests; the outer layer still returns an unknown result.
          }
        }
        reject(error)
      }
      if (timeoutMs > 0) {
        timer = setTimeout(
          () =>
            context.cancel?.(new Error('Service lifecycle request timed out; result is unknown')),
          timeoutMs
        )
      }
    })
    if (permit === 'accepted') acceptedContexts.add(context)
    return await Promise.race([Promise.resolve(lifecyclePermit.run(context, task)), canceled])
  } finally {
    // Detached work spawned by a completed request must not retain shutdown admission.
    context.active = false
    if (timer) clearTimeout(timer)
    acceptedContexts.delete(context)
    context.onCancel.clear()
  }
}

/** Cancel only user operations admitted before closing; the exit's own parallel stop permits are not in this set. */
export function cancelAcceptedServiceLifecycleOperations(error: Error) {
  for (const context of acceptedContexts) context.cancel?.(error)
}

/** Exit waiting is bounded; a timeout is an unknown result and the caller must revoke the permit or close the transport before continuing. */
export async function waitForServiceDrain(
  task: Promise<unknown>,
  timeoutMs = SERVICE_DRAIN_TIMEOUT_MS
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      task,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Shutdown drain timed out; pending results are unknown')),
          timeoutMs
        )
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function hasServiceLifecyclePermit() {
  return lifecyclePermit.getStore()?.active === true
}

/** Distinguish a plain context-less call from an expired one; the latter must not submit side effects even in normal operation. */
export function isServiceLifecycleContextExpired() {
  return lifecyclePermit.getStore()?.active === false
}

/** EventEmitter callbacks do not restore the ALS registration; capture the object reference so callbacks can check it, not just the boolean at the time. */
export function captureServiceLifecycleValidity() {
  const context = lifecyclePermit.getStore()
  return () => context?.active !== false
}

/** Fork requests bind the transport closure to their operation; a normal terminal state unbinds it, avoiding cancelling a worker reused later. */
export function onServiceLifecycleCancellation(cancel: (error: Error) => void) {
  const context = lifecyclePermit.getStore()
  context?.onCancel.add(cancel)
  return () => context?.onCancel.delete(cancel)
}
