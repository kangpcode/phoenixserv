import { handlePortalRequest } from '../src/app'
import { MemoryPortalStorage, UpstashKVStorage } from '../src/storage'
import type { PortalEnv } from '../src/types'

export const config = {
  runtime: 'edge'
}

const memoryFallback = new MemoryPortalStorage()

export default async function handler(request: Request): Promise<Response> {
  const env: PortalEnv = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
    SESSION_SECRET: process.env.SESSION_SECRET,
    BOOTSTRAP_API_KEY: process.env.BOOTSTRAP_API_KEY,
    REQUIRE_API_KEY: process.env.REQUIRE_API_KEY,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
    KV_REST_API_URL: process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN
  }

  const storage =
    env.KV_REST_API_URL && env.KV_REST_API_TOKEN
      ? new UpstashKVStorage(env.KV_REST_API_URL, env.KV_REST_API_TOKEN)
      : memoryFallback

  return handlePortalRequest(request, storage, env)
}
