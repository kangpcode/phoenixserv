import assert from 'node:assert/strict'
import { handlePortalRequest } from '../portal/src/app'
import { MemoryPortalStorage } from '../portal/src/storage'
import type { PortalEnv } from '../portal/src/types'
import {
  buildInternalApiHeaders,
  buildInternalApiUrl,
  DEFAULT_INTERNAL_API_URL,
  resolveInternalApiKey,
  resolveInternalApiUrl
} from '../src/shared/InternalApi'

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get('set-cookie') || ''
  return raw.split(';')[0]
}

async function testInternalApiHelper() {
  delete process.env.PHOENIXSERV_API_URL
  delete process.env.PHOENIXSERV_API_KEY
  ;(globalThis as any).Server = {}

  assert.equal(resolveInternalApiUrl(), DEFAULT_INTERNAL_API_URL)
  assert.equal(resolveInternalApiKey(), '')
  assert.deepEqual(buildInternalApiHeaders(), {})

  process.env.PHOENIXSERV_API_URL = 'https://env.example.dev/'
  process.env.PHOENIXSERV_API_KEY = 'phx_env_key'
  assert.equal(resolveInternalApiUrl(), 'https://env.example.dev')
  assert.equal(buildInternalApiUrl('/api/version/fetch'), 'https://env.example.dev/api/version/fetch')
  assert.deepEqual(buildInternalApiHeaders(), {
    'X-API-Key': 'phx_env_key',
    Authorization: 'Bearer phx_env_key'
  })

  ;(globalThis as any).Server = {
    ApiUrl: 'https://settings.example.dev///',
    ApiKey: 'phx_settings_key'
  }
  assert.equal(resolveInternalApiUrl(), 'https://settings.example.dev')
  assert.equal(resolveInternalApiKey(), 'phx_settings_key')

  assert.equal(resolveInternalApiUrl('http://localhost:8787/'), 'http://localhost:8787')
  assert.equal(resolveInternalApiKey('phx_override'), 'phx_override')

  delete process.env.PHOENIXSERV_API_URL
  delete process.env.PHOENIXSERV_API_KEY
  ;(globalThis as any).Server = {}
}

async function testPortalAuthAndApis() {
  const storage = new MemoryPortalStorage()
  const env: PortalEnv = {
    ADMIN_USERNAME: 'kangpcode',
    ADMIN_PASSWORD: 'super-secret-password',
    SESSION_SECRET: 'test-session-secret-123456',
    REQUIRE_API_KEY: 'true'
  }

  const call = (path: string, init?: RequestInit) =>
    handlePortalRequest(new Request(`https://portal.test${path}`, init), storage, env)

  // 1. Dashboard must require login
  const dashAnon = await call('/dashboard')
  assert.equal(dashAnon.status, 302)
  assert.equal(dashAnon.headers.get('location'), '/login')

  const rootAnon = await call('/')
  assert.equal(rootAnon.status, 302)
  assert.equal(rootAnon.headers.get('location'), '/login')

  const adminStateAnon = await call('/api/admin/state')
  assert.equal(adminStateAnon.status, 401)

  // 2. Wrong password rejected
  const badLogin = await call('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'kangpcode', password: 'wrong' })
  })
  assert.equal(badLogin.status, 401)

  // 3. Valid login sets HttpOnly session cookie & unlocks /dashboard
  const goodLogin = await call('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'kangpcode', password: 'super-secret-password' })
  })
  assert.equal(goodLogin.status, 200)
  const cookie = extractCookieHeader(goodLogin)
  assert.ok(cookie.startsWith('phx_portal_session='))

  const dashAuth = await call('/dashboard', { headers: { Cookie: cookie } })
  assert.equal(dashAuth.status, 200)
  const dashHtml = await dashAuth.text()
  assert.ok(dashHtml.includes('kangpcode'))

  // 4. App endpoints enforce API key
  const unauthVersions = await call('/api/version/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app: 'caddy', os: 'linux', arch: 'x86' })
  })
  assert.equal(unauthVersions.status, 401)

  // 5. Create API Key in Admin Dashboard
  const keyRes = await call('/api/admin/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'Test Desktop Key', scopes: ['*'] })
  })
  assert.equal(keyRes.status, 201)
  const createdKey = (await keyRes.json()) as { id: string; key: string }
  assert.ok(createdKey.key.startsWith('phx_'))

  // 6. Verify version/fetch for caddy, apache, php with X-API-Key and Bearer
  for (const query of [
    { app: 'caddy', os: 'linux', arch: 'x86' },
    { app: 'apache', os: 'win', arch: 'x86' },
    { app: 'php', os: 'linux', arch: 'x86' }
  ]) {
    const res = await call('/api/version/fetch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': createdKey.key
      },
      body: JSON.stringify(query)
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { code: number; data: any[] }
    assert.equal(body.code, 200)
    assert.ok(body.data.length > 0, `expected seeded versions for ${query.app}`)
  }

  // 7. Admin adds custom Caddy version & verifies Bearer auth
  const addVerRes = await call('/api/admin/versions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      app: 'caddy',
      os: 'linux',
      arch: 'x86',
      version: '2.10.0',
      mVersion: '2.10',
      url: 'https://example.test/caddy-2.10.0.tar.gz'
    })
  })
  assert.equal(addVerRes.status, 201)

  const caddyBearer = await call('/api/version/fetch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${createdKey.key}`
    },
    body: JSON.stringify({ app: 'caddy', os: 'linux', arch: 'x86' })
  })
  const caddyJson = (await caddyBearer.json()) as { data: Array<{ version: string }> }
  assert.ok(caddyJson.data.some((v) => v.version === '2.10.0'))

  // 8. AI langs & prompts
  const langRes = await call('/api/ai/lang_list_all', {
    method: 'POST',
    headers: { 'X-API-Key': createdKey.key }
  })
  assert.equal(langRes.status, 200)
  const langJson = (await langRes.json()) as { data: any[][] }
  assert.ok(langJson.data[0].length > 0)

  const promptRes = await call('/api/ai/prompt_list_all', {
    method: 'POST',
    headers: { 'X-API-Key': createdKey.key }
  })
  assert.equal(promptRes.status, 200)
  const promptJson = (await promptRes.json()) as { data: any[][] }
  assert.ok(promptJson.data[0].length > 0)

  // 9. App telemetry, activation request, admin approval, and license check
  const startRes = await call('/api/app/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': createdKey.key },
    body: JSON.stringify({ uuid_new: 'machine-123', os: 'Linux x64', version: '1.3.6' })
  })
  assert.equal(startRes.status, 200)

  const reqAct = await call('/api/app/active_code_request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': createdKey.key },
    body: JSON.stringify({ uuid: 'machine-123', message: 'Approve my workstation' })
  })
  assert.equal(reqAct.status, 200)

  const stateRes = await call('/api/admin/state', { headers: { Cookie: cookie } })
  const state = (await stateRes.json()) as { activationRequests: Array<{ id: string }> }
  assert.equal(state.activationRequests.length, 1)

  const approveRes = await call(`/api/admin/requests/${state.activationRequests[0].id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ decision: 'approved' })
  })
  assert.equal(approveRes.status, 200)

  const activeInfo = await call('/api/app/active_code_info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': createdKey.key },
    body: JSON.stringify({ uuid: 'machine-123' })
  })
  const activeJson = (await activeInfo.json()) as {
    data: { code: string; isActive: boolean; source: string }
  }
  assert.equal(activeJson.data.isActive, true)
  assert.ok(activeJson.data.code.startsWith('PHX-LIC-'))

  // 10. Disabling key immediately blocks app requests
  await call(`/api/admin/keys/${createdKey.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ toggle: true })
  })
  const blockedRes = await call('/api/app/ping', {
    method: 'GET',
    headers: { 'X-API-Key': createdKey.key }
  })
  assert.equal(blockedRes.status, 401)
}

async function main() {
  await testInternalApiHelper()
  await testPortalAuthAndApis()
  console.log('internal-api-portal-test: all assertions passed')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
