import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { canAddHostsWithLicense, verifyLicenseCode } from '../src/shared/license'
import {
  buildSiteHostnames,
  defaultSSLProviderForHost,
  normalizeHostLabel
} from '../src/shared/siteRuntime'

const repoRoot = join(import.meta.dirname, '..')

const read = (relPath: string) => readFileSync(join(repoRoot, relPath), 'utf8')

async function run() {
  // 1. Free-tier limit (up to 3 sites allowed without license, 4th+ blocked)
  assert.equal(await canAddHostsWithLicense(0, 1, ''), true)
  assert.equal(await canAddHostsWithLicense(1, 1, undefined), true)
  assert.equal(await canAddHostsWithLicense(2, 1, 'INVALID-KEY'), true)
  assert.equal(await canAddHostsWithLicense(3, 1, ''), false)
  assert.equal(await canAddHostsWithLicense(3, 1, 'INVALID-KEY'), false)
  // Parked subdomains count toward total when unlicensed
  assert.equal(await canAddHostsWithLicense(1, 2, ''), true)
  assert.equal(await canAddHostsWithLicense(1, 3, ''), false)

  // 2. Portal PHX-LIC-* license unlocks unlimited sites and handles whitespace
  assert.equal(await verifyLicenseCode('PHX-LIC-DEMO-1234'), true)
  assert.equal(await verifyLicenseCode('  PHX-LIC-DEMO-1234  '), true)
  assert.equal(await verifyLicenseCode(''), false)
  assert.equal(await verifyLicenseCode('   '), false)
  assert.equal(await canAddHostsWithLicense(3, 1, 'PHX-LIC-DEMO-1234'), true)
  assert.equal(await canAddHostsWithLicense(20, 5, '  PHX-LIC-DEMO-1234 '), true)

  // 3. Renderer Add-Site `.length` guards and async EditVM load exist
  const hostIndex = read('src/render/components/Host/Index.vue')
  assert.ok(hostIndex.includes('loadPhpEditVM'))
  assert.ok(hostIndex.includes('appStore?.hosts?.length ?? 0'))
  assert.ok(hostIndex.includes('Array.isArray(filePaths)'))

  const hostEdit = read('src/render/components/Host/Edit.vue')
  assert.ok(
    hostEdit.includes('!Array.isArray(item.reverseProxy) || item.reverseProxy.length === 0')
  )
  assert.ok(hostEdit.includes('if (!Array.isArray(item.value.reverseProxy))'))
  assert.ok(hostEdit.includes("const siteName = `${item.value.name ?? ''}`"))
  assert.ok(hostEdit.includes('item.value.ssl?.cert ??'))

  const listTable = read('src/render/components/Host/ListTable.vue')
  assert.ok(listTable.includes('!Array.isArray(appStore.hosts)'))
  assert.ok(listTable.includes("`${b.name ?? ''}`.length - `${a.name ?? ''}`.length"))

  const tomcatList = read('src/render/components/Host/Tomcat/ListTable.vue')
  assert.ok(tomcatList.includes('!Array.isArray(appStore.hosts)'))
  assert.ok(tomcatList.includes("`${b.name ?? ''}`.length - `${a.name ?? ''}`.length"))

  const rewriteTs = read('src/render/components/Host/Edit/rewrite.ts')
  assert.ok(rewriteTs.includes('Array.isArray(files) ? files.sort() : []'))

  const nginxRewriteVue = read('src/render/components/Host/Edit/nginxRewrite.vue')
  assert.ok(nginxRewriteVue.includes('Object.keys(rewriteCustom.value ?? {}).length === 0'))
  assert.ok(nginxRewriteVue.includes("props.modelValue ?? ''"))

  // 4. Main & Fork synchronization on license changes
  const ipcHandler = read('src/main/core/IPCHandler.ts')
  assert.ok(ipcHandler.includes('this.deps.forkManager?.broadcastServer(global.Server)'))
  assert.ok(ipcHandler.includes("'APP-Update-Global-Server'"))
  assert.ok(ipcHandler.includes('if (code !== prevCode)'))

  const mainApp = read('src/main/Application.ts')
  assert.ok(
    mainApp.includes(
      'this.serverManager.updateGlobalConfig()\n      this.forkManager?.broadcastServer(global.Server)'
    )
  )

  const hostFork = read('src/fork/module/Host/index.ts')
  assert.ok(hostFork.includes('canAddHostsWithLicense'))
  assert.ok(hostFork.includes('Array.isArray(fetched) ? fetched : []'))
  assert.ok(hostFork.includes('!Array.isArray(subDir) || subDir.length === 0'))

  const apacheFork = read('src/fork/module/Apache/index.ts')
  assert.ok(apacheFork.includes('!Array.isArray(host) || host.length === 0'))

  // 5. Partial/empty host objects passed to siteRuntime (e.g. updateAutoSSL(host, {})) must never throw .length TypeError
  assert.deepEqual(buildSiteHostnames({}), [])
  assert.deepEqual(buildSiteHostnames(undefined), [])
  assert.deepEqual(buildSiteHostnames({ name: undefined as any, alias: undefined as any }), [])
  assert.deepEqual(
    buildSiteHostnames({ name: 'site.local', alias: 'www.site.local\nsite.local' }),
    ['site.local', 'www.site.local']
  )
  assert.equal(defaultSSLProviderForHost({}), 'letsencrypt')
  assert.equal(defaultSSLProviderForHost(null), 'letsencrypt')
  assert.equal(defaultSSLProviderForHost({ name: 'kelana.digitechuniversity.local' }), 'mkcert')
  assert.equal(normalizeHostLabel(undefined), '')

  console.log('[addsite-license-test] ALL PASS')
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
