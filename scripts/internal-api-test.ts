import assert from 'node:assert/strict'
import {
  buildInternalApiHeaders,
  buildInternalApiUrl,
  DEFAULT_INTERNAL_API_URL,
  resolveInternalApiKey,
  resolveInternalApiUrl
} from '../src/shared/InternalApi'

function main() {
  delete process.env.PHOENIXSERV_API_URL
  delete process.env.PHOENIXSERV_API_KEY
  ;(globalThis as any).Server = {}

  assert.equal(DEFAULT_INTERNAL_API_URL, 'https://api.phxserv.pcode.my.id')
  assert.equal(resolveInternalApiUrl(), 'https://api.phxserv.pcode.my.id')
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

  console.log('internal-api-test: all assertions passed')
}

main()
