import type { SoftInstalled } from '@shared/app'
import { AppModuleEnum } from '@/core/type'
import type { ForkManager } from './ForkManager'

const ALL_FLAGS: string[] = Object.values(AppModuleEnum)

function callFork(
  forkManager: ForkManager,
  module: string,
  fn: string,
  ...args: any[]
): Promise<any> {
  return new Promise((resolve, reject) => {
    let settled = false
    forkManager
      .send(module, fn, ...args)
      .on(() => {
        // Progress messages are ignored
      })
      .then((res: any) => {
        if (settled) return
        settled = true
        if (res?.code === 0) {
          resolve(res?.data)
        } else {
          reject(new Error(typeof res?.msg === 'string' ? res.msg : 'fork call failed'))
        }
      })
      .catch((e: any) => {
        if (settled) return
        settled = true
        reject(e instanceof Error ? e : new Error(`${e}`))
      })
  })
}

/**
 * ServiceVersionManager - caches installed versions of every service in the main process.
 *
 * Design notes:
 *   - One fork call pulls allInstalledVersions for several flags, avoiding one round trip per flag
 *   - Results are cached in main-process memory and MCP queries read the cache directly
 *   - After install/uninstall, refresh(flag) can update it proactively
 *   - One failing module does not block others (fork-side Version.allInstalledVersions is the fallback)
 */
type McpNotifyPayload = { type: string; [key: string]: any }
type McpNotifyCallback = (payload: McpNotifyPayload) => void

class ServiceVersionManager {
  private forkManager?: ForkManager
  private cache: Record<string, SoftInstalled[]> = {}
  private notifyCallbacks: McpNotifyCallback[] = []

  setForkManager(fm: ForkManager) {
    this.forkManager = fm
  }

  /** Register the callback MCP needs to notify the renderer process */
  onMcpNotify(cb: McpNotifyCallback) {
    this.notifyCallbacks.push(cb)
  }

  /** Notify the renderer process from the MCP side (e.g. an install finished and installed versions must refresh) */
  notifyRenderer(payload: McpNotifyPayload) {
    for (const cb of this.notifyCallbacks) {
      try {
        cb(payload)
      } catch (e) {
        console.log('ServiceVersionManager notifyRenderer error: ', e)
      }
    }
  }

  /** The full current cache (shallow copy) */
  getCache(): Record<string, SoftInstalled[]> {
    return { ...this.cache }
  }

  /** Flags currently present in the cache */
  getCacheKeys(): string[] {
    return Object.keys(this.cache)
  }

  /** Write existing data (e.g. the result returned by renderer IPC) straight into the cache */
  updateCache(data: Record<string, SoftInstalled[]>) {
    if (!data || typeof data !== 'object') return
    for (const f in data) {
      const arr = data[f]
      this.cache[f] = Array.isArray(arr) ? arr : []
    }
  }

  /** Read installed versions of a flag; a cache miss triggers one refresh */
  async getVersions(flag: string): Promise<SoftInstalled[]> {
    if (this.cache[flag]) {
      return this.cache[flag]!
    }
    await this.refresh([flag])
    return this.cache[flag] ?? []
  }

  /** Bulk read; hit the cache first and refresh missing flags together */
  async getVersionsBatch(flags: string[]): Promise<Record<string, SoftInstalled[]>> {
    const missing = flags.filter((f) => !this.cache[f])
    if (missing.length) {
      await this.refresh(missing)
    }
    const out: Record<string, SoftInstalled[]> = {}
    for (const f of flags) {
      out[f] = this.cache[f] ?? []
    }
    return out
  }

  /** Bulk read the cache only; never trigger a refresh */
  getCachedVersionsBatch(flags: string[]): Record<string, SoftInstalled[]> {
    const out: Record<string, SoftInstalled[]> = {}
    for (const f of flags) {
      out[f] = this.cache[f] ?? []
    }
    return out
  }

  /**
   * Refresh installed versions of the given flag; without flags every module is refreshed
   * No global lock merge any more: one stuck flag must not block queries of the other flags
   */
  async refresh(flags?: string[]): Promise<Record<string, SoftInstalled[]>> {
    const fm = this.forkManager
    if (!fm) {
      throw new Error('ServiceVersionManager: forkManager not set')
    }
    const targetFlags = flags && flags.length ? flags : ALL_FLAGS
    const data = await callFork(fm, 'version', 'allInstalledVersions', targetFlags, {})
    if (data && typeof data === 'object') {
      for (const f of targetFlags) {
        const arr = data[f]
        this.cache[f] = Array.isArray(arr) ? arr : []
      }
    }
    return { ...this.cache }
  }
}

export default new ServiceVersionManager()
