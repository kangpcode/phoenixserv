import type { PortalEnv, PortalState, PortalStorage } from './types'
import { createInitialPortalState } from './seed'

const STATE_KEY = 'phoenixserv:portal:state:v1'

export class MemoryPortalStorage implements PortalStorage {
  private state: PortalState | null = null

  async get(): Promise<PortalState | null> {
    return this.state ? structuredClone(this.state) : null
  }

  async set(state: PortalState): Promise<void> {
    this.state = structuredClone(state)
  }
}

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
}

export class CloudflareKVStorage implements PortalStorage {
  constructor(private readonly kv: KVNamespaceLike) {}

  async get(): Promise<PortalState | null> {
    const raw = await this.kv.get(STATE_KEY)
    if (!raw) return null
    try {
      return JSON.parse(raw) as PortalState
    } catch {
      return null
    }
  }

  async set(state: PortalState): Promise<void> {
    await this.kv.put(STATE_KEY, JSON.stringify(state))
  }
}

export class UpstashKVStorage implements PortalStorage {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string
  ) {}

  async get(): Promise<PortalState | null> {
    const res = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/get/${encodeURIComponent(STATE_KEY)}`, {
      headers: { Authorization: `Bearer ${this.token}` }
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => ({}))) as { result?: string | null }
    if (!data.result) return null
    try {
      return JSON.parse(data.result) as PortalState
    } catch {
      return null
    }
  }

  async set(state: PortalState): Promise<void> {
    await fetch(`${this.baseUrl.replace(/\/+$/, '')}/set/${encodeURIComponent(STATE_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(JSON.stringify(state))
    })
  }
}

export async function loadOrSeedState(storage: PortalStorage, env: PortalEnv): Promise<PortalState> {
  const existing = await storage.get()
  if (existing) return existing
  const seeded = createInitialPortalState(env)
  await storage.set(seeded)
  return seeded
}
