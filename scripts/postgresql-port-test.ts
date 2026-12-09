import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { postgresqlPortFromConfig, withPostgresqlPort } from '../src/fork/module/Postgresql/pgAdmin'
import { isPostgresqlPortAvailable } from '../src/fork/module/Postgresql'
import { findLoopbackPort } from '../src/shared/LoopbackPort'

const repoRoot = join(import.meta.dirname, '..')
const read = (relPath: string) => readFileSync(join(repoRoot, relPath), 'utf8')

async function run() {
  // 1. withPostgresqlPort + postgresqlPortFromConfig round-trips
  const commentedConf = `#listen_addresses = 'localhost'\n#port = 5432\t\t\t\t# (change requires restart)\n`
  const fromCommented = withPostgresqlPort(commentedConf, 5433)
  assert.equal(postgresqlPortFromConfig(fromCommented), 5433)
  assert.ok(fromCommented.includes('port = 5433'))

  const activeConf = `listen_addresses = 'localhost'\nport = 5432\n`
  const fromActive = withPostgresqlPort(activeConf, 5434)
  assert.equal(postgresqlPortFromConfig(fromActive), 5434)

  const quotedConf = `port = '5432'\n`
  const fromQuoted = withPostgresqlPort(quotedConf, 5435)
  assert.equal(postgresqlPortFromConfig(fromQuoted), 5435)

  const bareConf = `listen_addresses = 'localhost'\n`
  const fromBare = withPostgresqlPort(bareConf, 5436)
  assert.equal(postgresqlPortFromConfig(fromBare), 5436)

  // 2. Port conflict probe detects occupied loopback port and picks next free port
  const blocker = createServer()
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve))
  const occupiedPort = (blocker.address() as any).port as number
  try {
    assert.equal(await isPostgresqlPortAvailable(occupiedPort), false)
    const fallbackPort = await findLoopbackPort(
      occupiedPort,
      20,
      65535,
      [],
      isPostgresqlPortAvailable
    )
    assert.ok(fallbackPort > occupiedPort)
    assert.equal(await isPostgresqlPortAvailable(fallbackPort), true)
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()))
  }

  // 3. Renderer & fork wiring
  const pgFork = read('src/fork/module/Postgresql/index.ts')
  assert.ok(pgFork.includes('ensureAvailablePort'))
  assert.ok(pgFork.includes('isPostgresqlPortAvailable'))

  const pgIndex = read('src/render/components/PostgreSql/Index.vue')
  assert.ok(pgIndex.includes("AppModuleSetup('postgresql')"))
  assert.ok(pgIndex.includes('Port: {{ pgPort }}'))

  console.log('[postgresql-port-test] ALL PASS')
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
