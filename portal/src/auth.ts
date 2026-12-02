import type { ApiKeyRecord, PortalEnv } from './types'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const SESSION_COOKIE_NAME = 'phx_portal_session'
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  const maxLen = Math.max(aBytes.length, bBytes.length)
  let diff = aBytes.length ^ bBytes.length
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0)
  }
  return diff === 0
}

export function randomToken(prefix = '', byteLen = 24): string {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return `${prefix}${toHex(bytes)}`
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return toHex(new Uint8Array(digest))
}

async function hmacSign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload))
  return toBase64Url(new Uint8Array(sig))
}

export function getAdminUsername(env: PortalEnv): string {
  return env.ADMIN_USERNAME?.trim() || 'admin'
}

export function getSessionSecret(env: PortalEnv): string {
  if (env.SESSION_SECRET?.trim()) return env.SESSION_SECRET.trim()
  const seed = env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD || 'phoenixserv-dev-secret-change-me'
  return `phx-session:${seed}`
}

export async function verifyAdminCredentials(
  username: string,
  password: string,
  env: PortalEnv
): Promise<boolean> {
  const expectedUser = getAdminUsername(env)
  if (!constantTimeEqual(username.trim(), expectedUser)) {
    return false
  }

  const hashSpec = env.ADMIN_PASSWORD_HASH?.trim()
  if (hashSpec) {
    if (hashSpec.startsWith('sha256:')) {
      const actual = await sha256Hex(password)
      return constantTimeEqual(actual, hashSpec.slice('sha256:'.length).toLowerCase())
    }
    if (hashSpec.startsWith('pbkdf2:')) {
      const [, iterStr, saltHex, expectedHex] = hashSpec.split(':')
      const iterations = Number(iterStr)
      if (!iterations || !saltHex || !expectedHex) return false
      const saltBytes = new Uint8Array(
        (saltHex.match(/.{1,2}/g) ?? []).map((b) => parseInt(b, 16))
      )
      const baseKey = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
      )
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
        baseKey,
        256
      )
      return constantTimeEqual(toHex(new Uint8Array(bits)), expectedHex.toLowerCase())
    }
    return false
  }

  const expectedPass = env.ADMIN_PASSWORD || 'phoenixserv-admin'
  return constantTimeEqual(password, expectedPass)
}

export interface SessionPayload {
  sub: string
  iat: number
  exp: number
}

export async function createSessionToken(
  username: string,
  env: PortalEnv,
  ttlMs = DEFAULT_SESSION_TTL_MS
): Promise<string> {
  const now = Date.now()
  const payload: SessionPayload = {
    sub: username,
    iat: now,
    exp: now + ttlMs
  }
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)))
  const sig = await hmacSign(getSessionSecret(env), encoded)
  return `${encoded}.${sig}`
}

export async function verifySessionToken(
  token: string | undefined,
  env: PortalEnv
): Promise<SessionPayload | null> {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null
  const expectedSig = await hmacSign(getSessionSecret(env), encoded)
  if (!constantTimeEqual(sig, expectedSig)) return null

  try {
    const json = decoder.decode(fromBase64Url(encoded))
    const payload = JSON.parse(json) as SessionPayload
    if (!payload?.sub || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {}
  const out: Record<string, string> = {}
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) {
      out[key] = decodeURIComponent(val)
    }
  }
  return out
}

export function buildSessionCookie(token: string, isHttps: boolean, maxAgeSeconds = 86400): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ]
  if (isHttps) attrs.push('Secure')
  return attrs.join('; ')
}

export function clearSessionCookie(isHttps: boolean): string {
  return buildSessionCookie('', isHttps, 0)
}

export function extractApiKey(request: Request): string {
  const headerKey = request.headers.get('x-api-key')?.trim()
  if (headerKey) return headerKey

  const auth = request.headers.get('authorization')?.trim()
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim()
  }

  const url = new URL(request.url)
  return url.searchParams.get('api_key')?.trim() || ''
}

export function matchApiKey(
  rawKey: string,
  keys: ApiKeyRecord[],
  requiredScope: string
): ApiKeyRecord | null {
  if (!rawKey) return null
  const now = Date.now()
  for (const record of keys) {
    if (!record.active) continue
    if (record.expiresAt && new Date(record.expiresAt).getTime() <= now) continue
    if (!constantTimeEqual(rawKey, record.key)) continue
    if (record.scopes.includes('*') || record.scopes.includes(requiredScope)) {
      return record
    }
  }
  return null
}
