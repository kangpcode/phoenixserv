export const DEFAULT_INTERNAL_API_URL = 'https://portal-phxserv.vercel.app'
export const DEFAULT_INTERNAL_API_FALLBACK_URL = 'https://api-phxserv.pcode.my.id'

export interface InternalApiConfig {
  baseUrl?: string
  apiKey?: string
}

function readGlobalServer(): { ApiUrl?: string; ApiKey?: string } | undefined {
  return (globalThis as any)?.Server
}

function readProcessEnv(name: string): string {
  if (typeof process === 'undefined' || !process.env) return ''
  return process.env[name]?.trim() || ''
}

export function normalizeInternalApiUrl(raw?: string): string {
  const candidate = raw?.trim()
  if (!candidate) return ''
  return candidate.replace(/\/+$/, '')
}

export function resolveInternalApiUrl(overrideUrl?: string): string {
  const fromOverride = normalizeInternalApiUrl(overrideUrl)
  if (fromOverride) return fromOverride

  const fromGlobal = normalizeInternalApiUrl(readGlobalServer()?.ApiUrl)
  if (fromGlobal) return fromGlobal

  const fromEnv = normalizeInternalApiUrl(
    readProcessEnv('PHOENIXSERV_API_URL') || readProcessEnv('VITE_PHOENIXSERV_API_URL')
  )
  if (fromEnv) return fromEnv

  return DEFAULT_INTERNAL_API_URL
}

export function resolveInternalApiFallbackUrl(): string {
  const fromEnv = normalizeInternalApiUrl(
    readProcessEnv('PHOENIXSERV_API_FALLBACK_URL') ||
      readProcessEnv('VITE_PHOENIXSERV_API_FALLBACK_URL')
  )
  return fromEnv || DEFAULT_INTERNAL_API_FALLBACK_URL
}

export function resolveInternalApiUrls(overrideUrl?: string): string[] {
  const primary = resolveInternalApiUrl(overrideUrl)
  const fallback = resolveInternalApiFallbackUrl()
  const urls = [primary, fallback].filter(Boolean)
  return Array.from(new Set(urls.map((u) => u.replace(/\/+$/, ''))))
}

export function resolveInternalApiKey(overrideKey?: string): string {
  const fromOverride = overrideKey?.trim()
  if (fromOverride) return fromOverride

  const fromGlobal = readGlobalServer()?.ApiKey?.trim()
  if (fromGlobal) return fromGlobal

  return readProcessEnv('PHOENIXSERV_API_KEY') || readProcessEnv('VITE_PHOENIXSERV_API_KEY') || ''
}

export function buildInternalApiUrl(path: string, overrideUrl?: string): string {
  const base = resolveInternalApiUrl(overrideUrl)
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${base}${normalizedPath}`
}

export function buildInternalApiHeaders(overrideKey?: string): Record<string, string> {
  const apiKey = resolveInternalApiKey(overrideKey)
  if (!apiKey) return {}
  return {
    'X-API-Key': apiKey,
    Authorization: `Bearer ${apiKey}`
  }
}

export function formatInternalApiError(error: any): Error {
  const status = Number(error?.response?.status || 0)
  const serverMsg =
    typeof error?.response?.data?.message === 'string' ? error.response.data.message.trim() : ''

  if (status === 401) {
    const detail = serverMsg ? ` (${serverMsg})` : ''
    return new Error(
      `Autentikasi Portal gagal (HTTP 401)${detail}. Periksa atau isi Internal API Key (phx_...) di Settings → License lalu klik Simpan.`
    )
  }

  if (serverMsg) {
    return new Error(serverMsg)
  }

  if (error instanceof Error) {
    return error
  }

  return new Error(String(error || 'Request failed'))
}

export function shouldFallbackInternalApiError(error: any): boolean {
  const status = Number(error?.response?.status || 0)
  // Do not retry fallback endpoints for explicit 4xx client/auth errors (400/401/403/404/409/429).
  if (status >= 400 && status < 500) {
    return false
  }
  return true
}

export interface InternalApiRequestOptions {
  path: string
  method: 'get' | 'post'
  request: (config: Record<string, any>) => Promise<any>
  data?: any
  apiUrl?: string
  apiKey?: string
  proxy?: any
  timeout?: number
  allowAnonymousFallback?: boolean
}

/** Execute a Portal API call across primary/fallback endpoints with optional anonymous retry on 401. */
export async function requestInternalApi(options: InternalApiRequestOptions): Promise<any> {
  const urls = resolveInternalApiUrls(options.apiUrl)
  const normalizedPath = options.path.startsWith('/') ? options.path : `/${options.path}`
  const headers = buildInternalApiHeaders(options.apiKey)
  const hasAuthHeaders = Object.keys(headers).length > 0
  let lastErr: any = null

  for (const base of urls) {
    const targetUrl = `${base}${normalizedPath}`
    const baseConfig: Record<string, any> = {
      url: targetUrl,
      method: options.method,
      ...(options.data !== undefined ? { data: options.data } : {}),
      timeout: options.timeout ?? 15000,
      ...(options.proxy !== undefined ? { proxy: options.proxy } : {})
    }
    try {
      return await options.request({
        ...baseConfig,
        ...(hasAuthHeaders ? { headers } : {})
      })
    } catch (err: any) {
      if (
        options.allowAnonymousFallback &&
        hasAuthHeaders &&
        Number(err?.response?.status) === 401
      ) {
        try {
          return await options.request(baseConfig)
        } catch (retryErr: any) {
          lastErr = retryErr
          if (!shouldFallbackInternalApiError(retryErr)) {
            break
          }
          continue
        }
      }
      lastErr = err
      if (!shouldFallbackInternalApiError(err)) {
        break
      }
    }
  }

  throw formatInternalApiError(lastErr)
}
