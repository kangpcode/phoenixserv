import {
  buildSessionCookie,
  clearSessionCookie,
  extractApiKey,
  getAdminUsername,
  matchApiKey,
  parseCookies,
  randomToken,
  SESSION_COOKIE_NAME,
  createSessionToken,
  verifyAdminCredentials,
  verifySessionToken
} from './auth'
import { loadOrSeedState } from './storage'
import type { PortalEnv, PortalState, PortalStorage, VersionCatalogItem } from './types'
import { renderDashboardPage, renderLoginPage } from './ui'

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      ...headers
    }
  })
}

function htmlResponse(html: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers
    }
  })
}

function redirectResponse(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      ...headers
    }
  })
}

async function readJsonBody<T = Record<string, any>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    return {} as T
  }
}

async function authorizeApiCall(
  request: Request,
  state: PortalState,
  storage: PortalStorage,
  scope: string
): Promise<{ ok: true } | { ok: false; response: Response }> {
  if (!state.settings.requireApiKey) {
    return { ok: true }
  }
  const rawKey = extractApiKey(request)
  const matched = matchApiKey(rawKey, state.apiKeys, scope)
  if (!matched) {
    return {
      ok: false,
      response: jsonResponse(
        { code: 401, message: 'Invalid or missing PhoeniXServ API key' },
        401
      )
    }
  }
  matched.lastUsedAt = new Date().toISOString()
  matched.requestCount = (matched.requestCount ?? 0) + 1
  await storage.set(state)
  return { ok: true }
}

async function getAuthenticatedSession(request: Request, env: PortalEnv) {
  const cookies = parseCookies(request.headers.get('cookie'))
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], env)
}

export async function handlePortalRequest(
  request: Request,
  storage: PortalStorage,
  env: PortalEnv = {}
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return jsonResponse({ ok: true }, 204)
  }

  const url = new URL(request.url)
  const pathname = url.pathname.replace(/\/+$/, '') || '/'
  const isHttps = url.protocol === 'https:'

  if (pathname === '/health') {
    return jsonResponse({ ok: true, service: 'phoenixserv-portal', version: '1.1.0' })
  }

  const state = await loadOrSeedState(storage, env)

  // Public auth routes
  if (pathname === '/login' && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    if (session) return redirectResponse('/dashboard')
    return htmlResponse(renderLoginPage(state.settings.siteName))
  }

  if (pathname === '/api/admin/login' && request.method === 'POST') {
    const body = await readJsonBody<{ username?: string; password?: string }>(request)
    const valid = await verifyAdminCredentials(body.username || '', body.password || '', env)
    if (!valid) {
      return jsonResponse({ code: 401, message: 'Invalid username or password' }, 401)
    }
    const token = await createSessionToken(getAdminUsername(env), env)
    return jsonResponse(
      { ok: true, user: getAdminUsername(env) },
      200,
      { 'Set-Cookie': buildSessionCookie(token, isHttps) }
    )
  }

  if (pathname === '/api/admin/logout' && request.method === 'POST') {
    return jsonResponse({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(isHttps) })
  }

  // Protected Dashboard HTML routes (must login first)
  if ((pathname === '/' || pathname === '/dashboard') && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) {
      return redirectResponse('/login')
    }
    return htmlResponse(renderDashboardPage(session.sub, state.settings.siteName))
  }

  // Protected Admin API routes
  if (pathname.startsWith('/api/admin/')) {
    const session = await getAuthenticatedSession(request, env)
    if (!session) {
      return jsonResponse({ code: 401, message: 'Authentication required' }, 401)
    }

    if (pathname === '/api/admin/me' && request.method === 'GET') {
      return jsonResponse({ user: session.sub })
    }

    if (pathname === '/api/admin/state' && request.method === 'GET') {
      return jsonResponse(state)
    }

    if (pathname === '/api/admin/export' && request.method === 'GET') {
      return jsonResponse(state, 200, {
        'Content-Disposition': 'attachment; filename="phoenixserv-portal-backup.json"'
      })
    }

    if (pathname === '/api/admin/import' && request.method === 'POST') {
      const incoming = await readJsonBody<Partial<PortalState>>(request)
      if (!Array.isArray(incoming.versions) || !Array.isArray(incoming.apiKeys)) {
        return jsonResponse({ message: 'Invalid backup payload' }, 400)
      }
      const next: PortalState = {
        ...state,
        ...incoming,
        version: 1
      }
      await storage.set(next)
      return jsonResponse({ ok: true })
    }

    if (pathname === '/api/admin/settings' && request.method === 'PATCH') {
      const body = await readJsonBody<Partial<PortalState['settings']>>(request)
      state.settings = {
        ...state.settings,
        ...(typeof body.siteName === 'string' && body.siteName ? { siteName: body.siteName } : {}),
        ...(typeof body.publicBaseUrl === 'string' && body.publicBaseUrl
          ? { publicBaseUrl: body.publicBaseUrl }
          : {}),
        ...(typeof body.requireApiKey === 'boolean' ? { requireApiKey: body.requireApiKey } : {})
      }
      await storage.set(state)
      return jsonResponse(state.settings)
    }

    // API Keys CRUD
    if (pathname === '/api/admin/keys' && request.method === 'POST') {
      const body = await readJsonBody<{ name?: string; scopes?: string[] }>(request)
      const key = randomToken('phx_', 20)
      const item = {
        id: randomToken('key_', 8),
        name: body.name?.trim() || 'PhoeniXServ Key',
        key,
        prefix: `${key.slice(0, 10)}...`,
        scopes: Array.isArray(body.scopes) && body.scopes.length ? body.scopes : ['*'],
        active: true,
        createdAt: new Date().toISOString(),
        requestCount: 0
      }
      state.apiKeys.unshift(item)
      await storage.set(state)
      return jsonResponse(item, 201)
    }

    const keyMatch = pathname.match(/^\/api\/admin\/keys\/([^/]+)$/)
    if (keyMatch) {
      const keyId = decodeURIComponent(keyMatch[1])
      const idx = state.apiKeys.findIndex((k) => k.id === keyId)
      if (idx === -1) return jsonResponse({ message: 'Key not found' }, 404)
      if (request.method === 'PATCH') {
        const body = await readJsonBody<{ toggle?: boolean; active?: boolean }>(request)
        state.apiKeys[idx].active = body.toggle
          ? !state.apiKeys[idx].active
          : Boolean(body.active)
        await storage.set(state)
        return jsonResponse(state.apiKeys[idx])
      }
      if (request.method === 'DELETE') {
        state.apiKeys.splice(idx, 1)
        await storage.set(state)
        return jsonResponse({ ok: true })
      }
    }

    // Software Versions CRUD
    if (pathname === '/api/admin/versions' && request.method === 'POST') {
      const body = await readJsonBody<Partial<VersionCatalogItem>>(request)
      if (!body.app || !body.os || !body.arch || !body.version || !body.url) {
        return jsonResponse({ message: 'Missing required version fields' }, 400)
      }
      const id = `${body.app}-${body.os}-${body.arch}-${body.version}`.replace(/[^a-zA-Z0-9._-]/g, '_')
      const item: VersionCatalogItem = {
        id,
        app: body.app.trim().toLowerCase(),
        os: body.os,
        arch: body.arch,
        version: body.version.trim(),
        mVersion: (body.mVersion || body.version).trim(),
        url: body.url.trim(),
        notes: body.notes?.trim(),
        enabled: body.enabled !== false,
        updatedAt: new Date().toISOString()
      }
      const existingIdx = state.versions.findIndex((v) => v.id === id)
      if (existingIdx >= 0) {
        state.versions[existingIdx] = item
      } else {
        state.versions.unshift(item)
      }
      await storage.set(state)
      return jsonResponse(item, 201)
    }

    const verMatch = pathname.match(/^\/api\/admin\/versions\/([^/]+)$/)
    if (verMatch) {
      const verId = decodeURIComponent(verMatch[1])
      const idx = state.versions.findIndex((v) => v.id === verId)
      if (idx === -1) return jsonResponse({ message: 'Version not found' }, 404)
      if (request.method === 'PATCH') {
        const body = await readJsonBody<{ toggle?: boolean; enabled?: boolean }>(request)
        state.versions[idx].enabled = body.toggle
          ? !state.versions[idx].enabled
          : Boolean(body.enabled)
        state.versions[idx].updatedAt = new Date().toISOString()
        await storage.set(state)
        return jsonResponse(state.versions[idx])
      }
      if (request.method === 'DELETE') {
        state.versions.splice(idx, 1)
        await storage.set(state)
        return jsonResponse({ ok: true })
      }
    }

    // AI langs & prompts CRUD
    if (pathname === '/api/admin/ai/langs' && request.method === 'POST') {
      const body = await readJsonBody<{ code?: string; name?: string }>(request)
      if (!body.code || !body.name) return jsonResponse({ message: 'Invalid lang' }, 400)
      const item = {
        id: randomToken('lang_', 6),
        code: body.code.trim(),
        name: body.name.trim(),
        enabled: true
      }
      state.aiLangs.push(item)
      await storage.set(state)
      return jsonResponse(item, 201)
    }

    const langMatch = pathname.match(/^\/api\/admin\/ai\/langs\/([^/]+)$/)
    if (langMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(langMatch[1])
      state.aiLangs = state.aiLangs.filter((l) => l.id !== id)
      await storage.set(state)
      return jsonResponse({ ok: true })
    }

    if (pathname === '/api/admin/ai/prompts' && request.method === 'POST') {
      const body = await readJsonBody<{ title?: string; category?: string; prompt?: string }>(request)
      if (!body.title || !body.prompt) return jsonResponse({ message: 'Invalid prompt' }, 400)
      const item = {
        id: randomToken('prompt_', 6),
        title: body.title.trim(),
        category: body.category?.trim() || 'General',
        prompt: body.prompt.trim(),
        enabled: true
      }
      state.aiPrompts.push(item)
      await storage.set(state)
      return jsonResponse(item, 201)
    }

    const promptMatch = pathname.match(/^\/api\/admin\/ai\/prompts\/([^/]+)$/)
    if (promptMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(promptMatch[1])
      state.aiPrompts = state.aiPrompts.filter((p) => p.id !== id)
      await storage.set(state)
      return jsonResponse({ ok: true })
    }

    // Licenses & Activation Requests CRUD
    if (pathname === '/api/admin/licenses' && request.method === 'POST') {
      const body = await readJsonBody<{ uuid?: string; label?: string; license?: string }>(request)
      if (!body.uuid?.trim()) return jsonResponse({ message: 'Machine UUID required' }, 400)
      const now = new Date().toISOString()
      const lic = {
        id: randomToken('lic_', 6),
        license: body.license?.trim() || randomToken('PHX-LIC-', 8).toUpperCase(),
        uuid: body.uuid.trim(),
        label: body.label?.trim() || 'Internal Device',
        active: true,
        createdAt: now,
        updatedAt: now
      }
      state.licenses.unshift(lic)
      await storage.set(state)
      return jsonResponse(lic, 201)
    }

    const licMatch = pathname.match(/^\/api\/admin\/licenses\/([^/]+)$/)
    if (licMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(licMatch[1])
      state.licenses = state.licenses.filter((l) => l.id !== id)
      await storage.set(state)
      return jsonResponse({ ok: true })
    }

    const reqDecisionMatch = pathname.match(/^\/api\/admin\/requests\/([^/]+)\/decision$/)
    if (reqDecisionMatch && request.method === 'POST') {
      const reqId = decodeURIComponent(reqDecisionMatch[1])
      const reqItem = state.activationRequests.find((r) => r.id === reqId)
      if (!reqItem) return jsonResponse({ message: 'Request not found' }, 404)
      const body = await readJsonBody<{ decision?: 'approved' | 'rejected' }>(request)
      const decision = body.decision === 'rejected' ? 'rejected' : 'approved'
      const now = new Date().toISOString()
      reqItem.status = decision
      reqItem.reviewedAt = now
      if (decision === 'approved') {
        const already = state.licenses.find((l) => l.uuid === reqItem.uuid && l.active)
        if (!already) {
          state.licenses.unshift({
            id: randomToken('lic_', 6),
            license: randomToken('PHX-LIC-', 8).toUpperCase(),
            uuid: reqItem.uuid,
            userUuid: reqItem.userUuid,
            label: 'Approved Request',
            active: true,
            createdAt: now,
            updatedAt: now
          })
        }
      }
      await storage.set(state)
      return jsonResponse(reqItem)
    }

    return jsonResponse({ message: 'Unknown admin endpoint' }, 404)
  }

  // Desktop App API Endpoints (authenticated by Internal API Key)
  if (pathname === '/api/app/ping' && request.method === 'GET') {
    const auth = await authorizeApiCall(request, state, storage, 'versions')
    if (!auth.ok) return auth.response
    return jsonResponse({
      code: 200,
      data: {
        ok: true,
        siteName: state.settings.siteName,
        modules: new Set(state.versions.map((v) => v.app)).size,
        versions: state.versions.length
      }
    })
  }

  if (pathname === '/api/version/fetch' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'versions')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ app?: string; os?: string; arch?: string }>(request)
    const appName = (body.app || '').trim().toLowerCase()
    const os = (body.os || '').trim().toLowerCase()
    const arch = (body.arch || '').trim().toLowerCase()

    const list = state.versions
      .filter(
        (v) =>
          v.enabled &&
          (!appName || v.app === appName) &&
          (!os || v.os === os) &&
          (!arch || v.arch === arch)
      )
      .map((v) => ({
        url: v.url,
        version: v.version,
        mVersion: v.mVersion
      }))

    return jsonResponse({ code: 200, data: list })
  }

  if (pathname === '/api/ai/lang_list_all' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'ai')
    if (!auth.ok) return auth.response
    return jsonResponse({
      code: 200,
      data: [state.aiLangs.filter((l) => l.enabled)]
    })
  }

  if (pathname === '/api/ai/prompt_list_all' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'ai')
    if (!auth.ok) return auth.response
    return jsonResponse({
      code: 200,
      data: [state.aiPrompts.filter((p) => p.enabled)]
    })
  }

  if (pathname === '/api/app/start' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'telemetry')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ uuid_new?: string; uuid?: string; os?: string; version?: string }>(
      request
    )
    const deviceUuid = body.uuid_new || body.uuid || 'unknown'
    state.telemetry.unshift({
      id: randomToken('tel_', 6),
      uuid: deviceUuid,
      os: body.os || 'unknown',
      version: body.version || 'unknown',
      createdAt: new Date().toISOString()
    })
    state.telemetry = state.telemetry.slice(0, 200)
    await storage.set(state)
    const activeLic = state.licenses.find((l) => l.uuid === deviceUuid && l.active)
    return jsonResponse({
      code: 200,
      data: {
        license: activeLic?.license || ''
      }
    })
  }

  if (pathname === '/api/app/feedback_app' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'telemetry')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<Record<string, unknown>>(request)
    state.feedback.unshift({
      id: randomToken('fb_', 6),
      uuid: String(body.uuid || 'unknown'),
      payload: body,
      status: 'new',
      createdAt: new Date().toISOString()
    })
    state.feedback = state.feedback.slice(0, 200)
    await storage.set(state)
    return jsonResponse({ code: 200, data: true })
  }

  if (pathname === '/api/app/active_code_info' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ uuid?: string }>(request)
    const lic = state.licenses.find((l) => l.uuid === body.uuid && l.active)
    return jsonResponse({
      code: 200,
      data: {
        code: lic?.license || '',
        isActive: Boolean(lic),
        source: 'internal'
      }
    })
  }

  if (pathname === '/api/app/active_code_request' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ uuid?: string; user_uuid?: string; message?: string }>(request)
    state.activationRequests.unshift({
      id: randomToken('req_', 6),
      uuid: body.uuid || 'unknown',
      userUuid: body.user_uuid,
      message: body.message || '',
      status: 'pending',
      createdAt: new Date().toISOString()
    })
    await storage.set(state)
    return jsonResponse({ code: 200, data: true })
  }

  if (pathname === '/api/app/user_github_auth' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ user_uuid?: string; uuid?: string }>(request)
    const userLicenses = state.licenses.filter((l) => l.userUuid === body.user_uuid && l.active)
    if (!body.user_uuid) return jsonResponse({ code: 200, data: {} })
    return jsonResponse({
      code: 200,
      data: {
        user: { uuid: body.user_uuid, login: userLicenses[0]?.githubLogin || 'phoenixserv-user' },
        license: userLicenses
      }
    })
  }

  if (pathname === '/api/app/user_github_license' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ user_uuid?: string }>(request)
    const userLicenses = state.licenses.filter((l) => l.userUuid === body.user_uuid && l.active)
    return jsonResponse({ code: 200, data: userLicenses })
  }

  if (pathname === '/api/app/user_github_license_add' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ user_uuid?: string; uuid?: string; license?: string }>(request)
    const target = state.licenses.find((l) => l.license === body.license)
    if (!target) return jsonResponse({ code: 404, message: 'License not found' }, 404)
    target.uuid = body.uuid || ''
    target.userUuid = body.user_uuid || target.userUuid
    target.updatedAt = new Date().toISOString()
    await storage.set(state)
    return jsonResponse({
      code: 200,
      data: state.licenses.filter((l) => l.userUuid === body.user_uuid && l.active)
    })
  }

  if (pathname === '/api/app/user_github_license_del' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    const body = await readJsonBody<{ user_uuid?: string; uuid?: string; license?: string }>(request)
    const target = state.licenses.find((l) => l.license === body.license && l.uuid === body.uuid)
    if (target) {
      target.uuid = ''
      target.updatedAt = new Date().toISOString()
      await storage.set(state)
    }
    return jsonResponse({
      code: 200,
      data: state.licenses.filter((l) => l.userUuid === body.user_uuid && l.active)
    })
  }

  if (pathname === '/api/app/user_github_auth_by_code' && request.method === 'POST') {
    const auth = await authorizeApiCall(request, state, storage, 'license')
    if (!auth.ok) return auth.response
    return jsonResponse(
      {
        code: 400,
        message: 'Use internal API key / dashboard login at /login to manage device licenses.'
      },
      400
    )
  }

  return jsonResponse({ code: 404, message: 'Not found' }, 404)
}
