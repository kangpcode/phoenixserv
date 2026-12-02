import { handlePortalRequest } from './app'
import { CloudflareKVStorage, type KVNamespaceLike, MemoryPortalStorage } from './storage'
import type { PortalEnv } from './types'

interface WorkerEnv extends PortalEnv {
  PORTAL_KV?: KVNamespaceLike
}

const fallbackMemoryStorage = new MemoryPortalStorage()

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const storage = env.PORTAL_KV ? new CloudflareKVStorage(env.PORTAL_KV) : fallbackMemoryStorage
    return handlePortalRequest(request, storage, env)
  }
}
