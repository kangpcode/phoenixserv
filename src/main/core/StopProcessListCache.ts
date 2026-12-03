import type { PItem } from '@shared/Process'

export type StopProcessListCacheEvent =
  | { type: 'hit' }
  | { type: 'join' }
  | { type: 'miss' }
  | { type: 'invalidate'; reason: string }
  | { type: 'fetch-success'; durationMs: number; processCount: number }
  | { type: 'fetch-error'; durationMs: number; error: string }

type StopProcessListCacheOptions = {
  ttlMs?: number
  now?: () => number
  onEvent?: (event: StopProcessListCacheEvent) => void
}

export class StopProcessListCache {
  private cache?: { list: PItem[]; expiresAt: number }
  private inFlight?: Promise<PItem[]>
  /** A start/batch boundary bumps the generation; an old query finishing later cannot write the pre-invalidation list back. */
  private revision = 0
  private readonly ttlMs: number
  private readonly now: () => number
  private readonly onEvent: (event: StopProcessListCacheEvent) => void

  constructor(
    private readonly fetchList: () => Promise<PItem[]>,
    options: StopProcessListCacheOptions = {}
  ) {
    this.ttlMs = options.ttlMs ?? 350
    this.now = options.now ?? (() => performance.now())
    this.onEvent = options.onEvent ?? (() => {})
  }

  /**
   * Do not invalidate on every stop call, otherwise parallel services each query again.
   * Invalidation only affects later reads; a request already waiting for an old query keeps its terminal state and never cancels the system query.
   */
  invalidate(reason: string) {
    this.revision += 1
    this.cache = undefined
    this.inFlight = undefined
    this.onEvent({ type: 'invalidate', reason })
  }

  /** A plain short cache only merges queries; a batch call takes the table once and passes it as an argument, registering/releasing no batch. */
  get(): Promise<PItem[]> {
    const cached = this.cache
    if (cached && this.now() < cached.expiresAt) {
      this.onEvent({ type: 'hit' })
      return Promise.resolve(cached.list)
    }
    if (this.inFlight) {
      this.onEvent({ type: 'join' })
      return this.inFlight
    }

    this.onEvent({ type: 'miss' })
    const startedAt = this.now()
    const revision = this.revision
    const pending: Promise<PItem[]> = Promise.resolve()
      .then(() => this.fetchList())
      .then((list) => {
        // A start/batch boundary may happen during the CIM query; only the current generation may publish its result.
        if (revision === this.revision) {
          this.cache = {
            list,
            expiresAt: this.now() + this.ttlMs
          }
        }
        this.onEvent({
          type: 'fetch-success',
          durationMs: this.now() - startedAt,
          processCount: list.length
        })
        return list
      })
      .catch((error) => {
        this.onEvent({
          type: 'fetch-error',
          durationMs: this.now() - startedAt,
          error: error instanceof Error ? error.message : String(error)
        })
        throw error
      })
      .finally(() => {
        // An old query may finish after a new one; it must not clear the Promise a new request is sharing.
        if (this.inFlight === pending) this.inFlight = undefined
      })
    this.inFlight = pending
    return pending
  }
}
