import type { ForkManager } from './ForkManager'
import type MCPConfigManager from './MCPConfigManager'
import type { GetManagedFileMapInput } from '@shared/mcpContext'
import MCPContextResolver from './MCPContextResolver'
import ServiceProcessManager from './ServiceProcess'
import ServiceVersionManager from './ServiceVersionManager'
import { captureServiceLifecycleValidity } from './ServiceLifecycle'
import {
  isMcpDatabaseFlag,
  isMcpInstallableFlag,
  isMcpLifecycleFlag,
  isMcpQueryableFlag
} from './mcpToolMetadata'

/**
 * Single-instance services (isOnlyRunOne): only one version runs at a time, so starting a version switches to it.
 * Matches the renderer's onItemStart behavior. Language runtimes (php/node/python...) are multi-instance and not affected.
 */
const SINGLE_INSTANCE_SERVICES = new Set<string>([
  'nginx',
  'apache',
  'caddy',
  'mysql',
  'mariadb',
  'postgresql',
  'clickhouse',
  'redis',
  'memcached',
  'mongodb'
])

/**
 * MCPTools - maps the MCP protocol layer onto PhoeniXServ capabilities.
 *
 * It does three things:
 *   1. Translates MCP tools/call and resources/read into ForkManager.send(module, fn, ...args)
 *   2. Translates fork results back into MCP responses (text/JSON)
 *   3. Outbound allow-list/masking: PhoeniXServ is a local dev tool, so bin/path/credentials go back to AI agents to run commands;
 *      rootPassword, SSL private keys and similar are masked only when the user enables maskSecrets.
 *
 * Note: never import renderer types (@/...) here; use only dependencies reachable from the main process.
 */

/** Unified fork wrapper: returns data from { code, data } and throws on failure */
function callFork(
  forkManager: ForkManager,
  module: string,
  fn: string,
  ...args: any[]
): Promise<any> {
  const isCurrentRequest = captureServiceLifecycleValidity()
  return new Promise((resolve, reject) => {
    let settled = false
    forkManager
      .send(module, fn, ...args)
      .on(() => {
        // Progress log (code 200); ignored in the MCP scenario
      })
      .then((res: any) => {
        if (settled) return
        settled = true
        if (!isCurrentRequest()) {
          reject(new Error('Service lifecycle request expired; ignoring late fork result'))
          return
        }
        if (res?.code === 0) {
          resolve(res?.data)
        } else {
          reject(new Error(typeof res?.msg === 'string' ? res.msg : 'fork call failed'))
        }
      })
      .catch((e: any) => {
        if (settled) return
        settled = true
        reject(e instanceof Error ? e : new Error(`${e}`))
      })
  })
}

/**
 * Version serialization. PhoeniXServ is a local dev tool and bin/path/version are required
 * for AI agents to run tasks (e.g. "run a file with PHP 7.3", "connect a local DB with mysql.exe"), so everything is returned by default.
 * Credential fields such as rootPassword are removed only when the user enables maskSecrets.
 */
function serializeVersion(v: any, run: boolean, mask: boolean) {
  if (!v || typeof v !== 'object') return v
  const out: Record<string, any> = {
    typeFlag: v.typeFlag,
    version: v.version,
    bin: v.bin,
    path: v.path,
    enable: v.enable,
    run,
    num: v.num,
    note: v.note,
    error: v.error || undefined
  }
  // Auxiliary executables for PHP and similar may be needed by the agent to run commands
  if (v.phpBin) out.phpBin = v.phpBin
  if (v.phpConfig) out.phpConfig = v.phpConfig
  if (!mask && v.rootPassword !== undefined) {
    out.rootPassword = v.rootPassword
  }
  return out
}

/**
 * Site serialization. As a local dev tool it exposes what AI agents need by default (root directory, port,
 * SSL certificate path, env file path, ...). With maskSecrets only the SSL private key path is removed.
 */
function serializeSite(h: any, mask: boolean) {
  if (!h || typeof h !== 'object') return h
  const out: Record<string, any> = {
    id: h.id,
    name: h.name,
    alias: h.alias,
    type: h.type,
    phpVersion: h.phpVersion,
    useSSL: h.useSSL,
    autoSSL: h.autoSSL,
    url: h.url,
    root: h.root,
    projectName: h.projectName,
    projectPort: h.projectPort,
    startCommand: h.startCommand,
    port: h.port,
    envFile: h.envFile
  }
  if (!mask) {
    out.ssl = h.ssl
  } else if (h.ssl) {
    out.ssl = { cert: h.ssl.cert, key: '******' }
  }
  return out
}

export interface MCPToolResult {
  content: Array<{ type: 'text'; text: string }>
  isError?: boolean
}

function textResult(data: any, isError = false): MCPToolResult {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  return { content: [{ type: 'text', text }], isError }
}

/** Default AppHost skeleton for a new site */
function defaultHost(): Record<string, any> {
  return {
    id: new Date().getTime(),
    type: 'php',
    name: '',
    alias: '',
    useSSL: true,
    autoSSL: true,
    ssl: {
      cert: '',
      key: ''
    },
    port: {
      // Distinct defaults keep every web server able to run at the same time.
      nginx: 80,
      nginx_ssl: 443,
      apache: 8080,
      apache_ssl: 8443,
      caddy: 8081,
      caddy_ssl: 8444,
      frankenphp: 8082,
      frankenphp_ssl: 8445,
      tomcat: 80,
      tomcat_ssl: 443
    },
    nginx: {
      rewrite: ''
    },
    url: '',
    root: '',
    mark: '',
    bookmark: '',
    phpVersion: undefined,
    phpVersionFull: '',
    reverseProxy: [],
    envFile: '',
    projectName: '',
    projectPort: 0,
    startCommand: ''
  }
}

function normalizeSiteName(name: string): string {
  try {
    return new URL(name.includes('http') ? name : `https://${name}`).hostname
  } catch {
    throw new Error(`Invalid site name: ${name}`)
  }
}

/** Build an AppHost that can be written to host.json from the input */
function buildHostFromInput(input: Record<string, any>): Record<string, any> {
  const host = defaultHost()
  if (!input?.name || !input?.root) {
    throw new Error('create_site requires "name" and "root"')
  }
  host.name = input.name
  host.root = input.root
  host.url = input.url ?? `http://${input.name}`
  if (input.alias !== undefined) host.alias = input.alias
  if (input.phpVersion !== undefined) host.phpVersion = input.phpVersion
  if (input.useSSL !== undefined) host.useSSL = !!input.useSSL
  if (input.autoSSL !== undefined) host.autoSSL = !!input.autoSSL
  if (input.ssl) host.ssl = { ...host.ssl, ...input.ssl }
  if (input.port) host.port = { ...host.port, ...input.port }
  if (input.nginx) host.nginx = { ...host.nginx, ...input.nginx }
  if (input.reverseProxy) host.reverseProxy = input.reverseProxy
  return host
}

/** Merge a user-provided patch into an existing site */
function mergeHostPatch(
  site: Record<string, any>,
  patch: Record<string, any>
): Record<string, any> {
  const updated = { ...site }
  const nextPatch = { ...patch }
  if (typeof nextPatch.name === 'string') {
    nextPatch.name = normalizeSiteName(nextPatch.name)
  }
  const allowed = [
    'name',
    'alias',
    'root',
    'phpVersion',
    'phpVersionFull',
    'useSSL',
    'autoSSL',
    'ssl',
    'port',
    'nginx',
    'url',
    'mark',
    'bookmark',
    'reverseProxy',
    'envFile',
    'projectName',
    'projectPort',
    'startCommand'
  ]
  for (const key of allowed) {
    if (nextPatch[key] !== undefined) {
      if (key === 'ssl' || key === 'port' || key === 'nginx') {
        updated[key] = { ...updated[key], ...nextPatch[key] }
      } else {
        updated[key] = nextPatch[key]
      }
    }
  }
  return updated
}

export class MCPTools {
  forkManager: ForkManager
  mcpConfig: MCPConfigManager
  contextResolver: MCPContextResolver
  /** Main config (user.json), used to write server[flag].current; optional injection */
  appConfig?: { getConfig: (k?: any, d?: any) => any; setConfig: (k: string, ...a: any) => any }

  constructor(
    forkManager: ForkManager,
    mcpConfig: MCPConfigManager,
    appConfig?: { getConfig: (k?: any, d?: any) => any; setConfig: (k: string, ...a: any) => any }
  ) {
    this.forkManager = forkManager
    this.mcpConfig = mcpConfig
    this.contextResolver = new MCPContextResolver(forkManager, mcpConfig)
    this.appConfig = appConfig
    ServiceVersionManager.setForkManager(forkManager)
  }

  /** Whether to mask outbound content (default false: a local dev tool does not hide bin/path/credentials) */
  private get mask(): boolean {
    return !!this.mcpConfig.getConfig('maskSecrets')
  }

  private assertLifecycleFlag(flag: string, action: 'start' | 'stop' | 'restart') {
    if (isMcpLifecycleFlag(flag)) {
      return
    }
    throw new Error(
      `${flag} is not a lifecycle-managed PhoeniXServ service and cannot be ${action}ed via MCP. ` +
        'Use list_online_versions plus install_service for installable runtimes/toolchains such as bun, ' +
        'and manage project execution outside these service lifecycle tools.'
    )
  }

  private assertInstallableFlag(flag: string) {
    if (isMcpInstallableFlag(flag)) {
      return
    }
    throw new Error(
      `${flag} does not support version download/install via PhoeniXServ MCP. ` +
        'Use an installable module flag from list_online_versions instead.'
    )
  }

  private assertQueryableFlag(flag: string) {
    if (isMcpQueryableFlag(flag)) {
      return
    }
    throw new Error(
      `${flag} is not a version-managed PhoeniXServ module for this MCP tool. ` +
        'Use supported module flags such as bun, node, php, nginx, mysql, python, golang, redis, or pure-ftpd.'
    )
  }

  private assertDatabaseFlag(flag: string) {
    if (isMcpDatabaseFlag(flag)) {
      return
    }
    throw new Error(
      `${flag} is not a database/cache module for this MCP tool. ` +
        'Use one of: mysql, mariadb, postgresql, clickhouse, redis, mongodb, memcached.'
    )
  }

  /** Read every installed version of a module (raw, includes bin; internal matching only, never sent out) */
  private async rawServiceVersions(flag: string): Promise<any[]> {
    return ServiceVersionManager.getVersions(flag)
  }

  /** Read installed versions of several modules in bulk, preferring the main-process cache */
  private async rawServiceVersionsBatch(
    flags: string[],
    options?: { refreshMissing?: boolean }
  ): Promise<Record<string, any[]>> {
    if (flags.length === 0) {
      return {}
    }
    if (options?.refreshMissing === false) {
      return ServiceVersionManager.getCachedVersionsBatch(flags)
    }
    return ServiceVersionManager.getVersionsBatch(flags)
  }

  /** Read every installed version of a module */
  async listServiceVersions(flag: string): Promise<any[]> {
    const arr = await this.rawServiceVersions(flag)
    return arr.map((v) => serializeVersion(v, !!v.run, this.mask))
  }

  /** Flags currently present in the cache */
  getCachedFlags(): string[] {
    return ServiceVersionManager.getCacheKeys()
  }

  /** list_services: return a group of modules with install/run summaries */
  async listServices(flags?: string[]): Promise<any> {
    const requested = Array.isArray(flags) && flags.length > 0
    const targetFlags = requested
      ? flags
      : this.getCachedFlags().filter((flag) => isMcpQueryableFlag(flag))
    if (requested) {
      targetFlags.forEach((flag) => this.assertQueryableFlag(flag))
    }
    const status = ServiceProcessManager.getStatus(targetFlags)
    const mask = this.mask
    const out: Record<string, any> = {}
    const rawMap = await this.rawServiceVersionsBatch(targetFlags, {
      refreshMissing: requested
    })
    for (const flag of targetFlags) {
      try {
        const raw = rawMap[flag] ?? []
        const st = status[flag]
        const runningBins = new Set((st?.instances ?? []).map((i) => i.bin))
        out[flag] = {
          running: st?.running ?? false,
          runningVersions: (st?.instances ?? []).map((i) => i.version).filter(Boolean),
          versions: raw.map((v: any) => serializeVersion(v, runningBins.has(v.bin), mask))
        }
      } catch (e) {
        out[flag] = { error: `${e instanceof Error ? e.message : e}` }
      }
    }
    return out
  }

  /** service_status: state of one module. Runtime state comes from the main-process ServiceProcessManager */
  async serviceStatus(flag: string): Promise<any> {
    this.assertQueryableFlag(flag)
    const raw = await this.rawServiceVersions(flag)
    const st = ServiceProcessManager.statusOf(flag)
    const runningBins = new Set(st.instances.map((i) => i.bin))
    const mask = this.mask
    return {
      flag,
      installed: raw.length,
      running: st.running,
      runningVersions: st.instances.map((i) => i.version).filter(Boolean),
      versions: raw.map((v: any) => serializeVersion(v, runningBins.has(v.bin), mask))
    }
  }

  /** list_sites: local site list */
  async listSites(): Promise<any[]> {
    const data = await callFork(this.forkManager, 'host', 'hostList')
    const list = data?.host ?? data ?? []
    const mask = this.mask
    return Array.isArray(list) ? list.map((h) => serializeSite(h, mask)) : []
  }

  /** Find the raw site object by name (internal, not serialized) */
  private async findSiteByName(name: string): Promise<any | undefined> {
    const data = await callFork(this.forkManager, 'host', 'hostList')
    const list = data?.host ?? data ?? []
    if (!Array.isArray(list)) return undefined
    return list.find((h: any) => h?.name === name)
  }

  private hostWriteConfig() {
    return {
      write: this.appConfig?.getConfig('setup.hosts.write', true) ?? true,
      ipv6: this.appConfig?.getConfig('setup.hosts.ipv6', true) ?? true
    }
  }

  private async reloadWebServer(hosts?: Array<Record<string, any>>) {
    let useSeted = false

    for (const flag of ['apache', 'nginx', 'caddy', 'tomcat']) {
      const running = ServiceProcessManager.statusOf(flag).instances[0]
      if (!running?.version) {
        continue
      }
      await this.restartService(flag, running.version).catch((e) => {
        console.log(`reloadWebServer restart ${flag} error:`, e)
      })
      useSeted = true
    }

    if (useSeted || !hosts || hosts.length > 1) {
      return
    }

    if (hosts.length === 1) {
      for (const flag of ['caddy', 'nginx', 'apache']) {
        const installed = await this.rawServiceVersions(flag).catch(() => [])
        if (installed.length > 0) {
          await this.startService(flag).catch((e) => {
            console.log(`reloadWebServer start ${flag} error:`, e)
          })
          break
        }
      }

      const host = hosts[0]
      if (host?.phpVersion) {
        const phpVersions = await this.rawServiceVersions('php').catch(() => [])
        const php = phpVersions.find((p: any) => p.num === host.phpVersion)
        if (php?.version) {
          await this.startService('php', php.version).catch((e) => {
            console.log(`reloadWebServer start php ${php.version} error:`, e)
          })
        }
      }
    }
  }

  private async finalizeHostMutation(hosts: Array<Record<string, any>>, isAdd = false) {
    await this.reloadWebServer(isAdd ? hosts : undefined)

    const { write, ipv6 } = this.hostWriteConfig()
    await callFork(this.forkManager, 'host', 'writeHosts', write, ipv6)

    ServiceVersionManager.notifyRenderer({
      type: 'host-list-changed',
      hosts
    })
  }

  /** create_site: add a local site */
  async createSite(input: Record<string, any>): Promise<any> {
    const host = buildHostFromInput(input)
    const data = await callFork(this.forkManager, 'host', 'handleHost', host, 'add')
    const list = data?.host ?? []
    if (Array.isArray(list)) {
      await this.finalizeHostMutation(list, true)
    }
    return data
  }

  /** update_site: update fields by site name */
  async updateSite(siteName: string, patch: Record<string, any>): Promise<any> {
    const site = await this.findSiteByName(siteName)
    if (!site) {
      throw new Error(`Site ${siteName} not found`)
    }
    const updated = mergeHostPatch(site, patch)
    const data = await callFork(this.forkManager, 'host', 'handleHost', updated, 'edit', site)
    const list = data?.host ?? []
    if (Array.isArray(list)) {
      await this.finalizeHostMutation(list, false)
    }
    return data
  }

  /** Underlying start_service / stop_service / restart_service: requires a version object */
  private async pickVersion(flag: string, version?: string): Promise<any> {
    const arr: any[] = await this.rawServiceVersions(flag)
    if (!Array.isArray(arr) || arr.length === 0) {
      throw new Error(
        `No installed version for ${flag}. Use list_online_versions and install_service before start_service.`
      )
    }
    if (version) {
      const find = arr.find((v) => v?.version === version && v?.enable)
      if (!find) {
        throw new Error(
          `Version ${version} of ${flag} is not installed or not enabled. ` +
            'Use list_online_versions to inspect available versions and install_service to install one first.'
        )
      }
      return find
    }
    const enabled = arr.find((v) => v?.enable)
    if (!enabled) {
      throw new Error(
        `No enabled installed version for ${flag}. Install or enable a version before using start_service.`
      )
    }
    return enabled
  }

  startService(flag: string, version?: string): Promise<any> {
    return ServiceProcessManager.runLifecycle(
      flag,
      'start',
      (selected) => this.startServiceImpl(flag, version, selected),
      async () => {
        // Version selection also enters the admission permit and drain; PHP resolves the instance queue from the same install objects as the UI.
        this.assertLifecycleFlag(flag, 'start')
        return this.pickVersion(flag, version)
      }
    )
  }

  private async startServiceImpl(flag: string, version?: string, selected?: any): Promise<any> {
    this.assertLifecycleFlag(flag, 'start')
    const v = selected ?? (await this.pickVersion(flag, version))
    // Single-instance services (nginx/mysql/redis... isOnlyRunOne): starting a version switches to it -
    // aligned with the renderer's onItemStart behavior, stopping the other running versions first.
    // Multi-instance runtimes (php/node/python... languages): several versions coexist, others are left running.
    if (SINGLE_INSTANCE_SERVICES.has(flag)) {
      const running = ServiceProcessManager.statusOf(flag).instances.filter((instance) => {
        const registered = ServiceProcessManager.stopSnapshotFor(flag, instance)
        // Independent instances register with their own display key and save the real program stop args; they are not part of the ordinary
        // installed-version "switch current" set (e.g. same-version database groups). stop_all/exit still walks every registration.
        return !registered || registered.args[0]?.bin === instance.bin
      })
      if (running.some((ins) => ins.bin !== v.bin)) {
        const raw = await this.rawServiceVersions(flag)
        for (const ins of running) {
          if (ins.bin === v.bin) continue
          const full = raw.find((r: any) => r.bin === ins.bin) ?? { ...ins, typeFlag: flag }
          const snapshot = ServiceProcessManager.stopSnapshotFor(flag, ins)
          try {
            const data = await callFork(
              this.forkManager,
              flag,
              'stopService',
              ...(snapshot?.args ?? [full])
            )
            if (snapshot)
              ServiceProcessManager.finishStopSnapshot(
                flag,
                snapshot,
                (data?.['APP-Service-Stop-PID'] ?? []).map(String)
              )
          } catch (error) {
            // Any failure stopping an old version means the switch did not complete: keep its registration and abort, never start the new
            // version while the old process may still run, and never report the failure as a successful unregister.
            throw new Error(
              `Cannot switch ${flag} to ${v.version ?? v.bin}: failed to stop ${ins.version ?? ins.bin}: ${String(error)}`
            )
          }
        }
      }
    }
    const registrationSnapshot = ServiceProcessManager.registrationSnapshot(flag)
    const data = await callFork(this.forkManager, flag, 'startService', v)
    // Register the PID into the single main-process state source (same as IPCHandler.handleForkCallback),
    // otherwise a service started through MCP is invisible to the UI and is not cleaned up on exit.
    const stoppedPids: string[] = data?.['APP-Service-Stop-PID'] ?? []
    if (stoppedPids.length > 0) {
      ServiceProcessManager.finishStoppedRegistrations(
        flag,
        registrationSnapshot,
        stoppedPids.map(String)
      )
    }
    const staleBins: string[] = data?.['APP-Service-Stale-Bins'] ?? []
    if (staleBins.length > 0) {
      ServiceProcessManager.finishStaleBins(flag, staleBins, registrationSnapshot)
    }
    const pid = data?.['APP-Service-Start-PID']
    if (pid) {
      const item = data?.['APP-Service-Start-Item'] ?? v
      // MCP start uses the same runtime registration as the UI, and exit reuses the same-instance stop args from the module.
      ServiceProcessManager.addPid(
        flag,
        `${pid}`,
        item,
        data?.['APP-Service-Stop-Args'],
        data?.['APP-Service-Stop-Companion'] === true
      )
    }
    // Single-instance service: persist current (same as renderer onItemStart to saveConfig, dropping note)
    if (SINGLE_INSTANCE_SERVICES.has(flag) && this.appConfig) {
      try {
        const current: any = { ...v }
        delete current.note
        this.appConfig.setConfig(`server.${flag}.current`, current)
      } catch (e) {
        console.log(`startService persist current ${flag} error:`, e)
      }
    }
    return data
  }

  stopService(flag: string, version?: string): Promise<any> {
    return ServiceProcessManager.runLifecycle(
      flag,
      'stop',
      (selected) => this.stopServiceImpl(flag, version, selected),
      async () => {
        this.assertLifecycleFlag(flag, 'stop')
        return this.pickVersion(flag, version)
      }
    )
  }

  private async stopServiceImpl(flag: string, version?: string, selected?: any): Promise<any> {
    this.assertLifecycleFlag(flag, 'stop')
    const v = selected ?? (await this.pickVersion(flag, version))
    const snapshot = ServiceProcessManager.stopSnapshotFor(flag, v)
    const registrations = ServiceProcessManager.registrationSnapshot(flag)
    // Registered instances use the same-instance stop args saved at start; only unregistered legacy calls fall back to the caller's version object.
    const data = await callFork(this.forkManager, flag, 'stopService', ...(snapshot?.args ?? [v]))
    if (snapshot)
      ServiceProcessManager.finishStopSnapshot(
        flag,
        snapshot,
        (data?.['APP-Service-Stop-PID'] ?? []).map(String)
      )
    else
      ServiceProcessManager.finishStoppedRegistrations(
        flag,
        registrations,
        (data?.['APP-Service-Stop-PID'] ?? []).map(String)
      )
    return data
  }

  /** Stop every running instance currently registered for a module */
  stopAllService(flag: string): Promise<any> {
    return ServiceProcessManager.runLifecycle(flag, 'stop', () => this.stopAllServiceImpl(flag))
  }

  private async stopAllServiceImpl(flag: string): Promise<any> {
    this.assertLifecycleFlag(flag, 'stop')
    // Uses the same runtime registration as the exit orchestration, including separately opened panels; the display state filters companions,
    // so statusOf.instances must not be used as the complete stop_all cleanup list.
    const running = [...(ServiceProcessManager.servicePID[flag] ?? [])]
    if (running.length === 0) {
      // With no registered instance, trigger one stop through any installed version (fallback)
      const v = await this.pickVersion(flag).catch(() => null)
      if (v) {
        await callFork(this.forkManager, flag, 'stopService', v)
      }
      return { stopped: [] }
    }
    // The module barrier already waited for old requests; use the shared parallel orchestration internally and never call runLifecycle
    // behind its own barrier again. It shares argument/generation freezing, failure isolation and terminal unregistration with exit.
    const results = await ServiceProcessManager.stopRegisteredInstances([flag])
    return {
      stopped: results.filter(({ status }) => status === 'stopped').map(({ label }) => label),
      failed: results.filter(({ status }) => status === 'failed').map(({ label }) => label)
    }
  }

  restartService(flag: string, version?: string): Promise<any> {
    return ServiceProcessManager.runLifecycle(
      flag,
      'start',
      async (selected) => {
        // Restart holds the same instance queue until both stop and start finish, so no later request can slip between the two steps.
        this.assertLifecycleFlag(flag, 'restart')
        await this.stopServiceImpl(flag, version, selected)
        return this.startServiceImpl(flag, version, selected)
      },
      async () => {
        this.assertLifecycleFlag(flag, 'restart')
        return this.pickVersion(flag, version)
      }
    )
  }

  /** Resolve a version object for version-based path computation (default: running, else the first installed version) */
  private async resolveVersionObj(flag: string, version?: string): Promise<any | undefined> {
    if (version) {
      const raw = await this.rawServiceVersions(flag)
      return raw.find((r: any) => r.version === version) ?? { version, typeFlag: flag }
    }
    const st = ServiceProcessManager.statusOf(flag)
    if (st.instances[0]?.version) {
      const raw = await this.rawServiceVersions(flag)
      const bin = st.instances[0].bin
      return (
        raw.find((r: any) => r.bin === bin) ?? { version: st.instances[0].version, typeFlag: flag }
      )
    }
    const raw = await this.rawServiceVersions(flag)
    return raw.find((r: any) => r.enable) ?? raw[0]
  }

  /**
   * list_log_files: return a service's log file list (name + path + exists).
   * No content is returned - PhoeniXServ is a local tool, so the AI agent reads the file from the path (logs can be large).
   * Each module overrides getLogFiles on the fork side, so new modules bring their own and it is maintained in one place.
   */
  async listLogFiles(flag: string, version?: string): Promise<any[]> {
    this.assertQueryableFlag(flag)
    const v = await this.resolveVersionObj(flag, version)
    const list = await callFork(this.forkManager, flag, 'listLogFiles', v)
    return Array.isArray(list) ? list : []
  }

  /**
   * list_config_files: return a service's config file list (name + path + exists).
   * Same as above: paths only, the AI agent reads them itself.
   */
  async listConfigFiles(flag: string, version?: string): Promise<any[]> {
    this.assertQueryableFlag(flag)
    const v = await this.resolveVersionObj(flag, version)
    const list = await callFork(this.forkManager, flag, 'listConfigFiles', v)
    return Array.isArray(list) ? list : []
  }

  /** delete_site: delete a local site */
  async deleteSite(siteName: string): Promise<any> {
    const site = await this.findSiteByName(siteName)
    if (!site) {
      throw new Error(`Site ${siteName} not found`)
    }
    const data = await callFork(this.forkManager, 'host', 'handleHost', site, 'del')
    const list = data?.host ?? []
    if (Array.isArray(list)) {
      await this.finalizeHostMutation(list, false)
    }
    return data
  }

  /**
   * list_online_versions: query the online versions available for a module.
   * Lets the AI choose a version before installing and also supports plain information queries.
   */
  async listOnlineVersions(flag: string): Promise<any[]> {
    this.assertInstallableFlag(flag)
    const data = await callFork(this.forkManager, flag, 'fetchAllOnlineVersion')
    const list: any[] = Array.isArray(data) ? data : []
    return list.map((v: any) => ({
      version: v?.version,
      mVersion: v?.mVersion,
      url: v?.url,
      bin: v?.bin,
      installed: v?.installed,
      downloaded: v?.downloaded
    }))
  }

  /** install_service: download and install a specific version of a service */
  async installService(flag: string, version: string): Promise<any> {
    this.assertInstallableFlag(flag)
    const data = await callFork(this.forkManager, flag, 'fetchAllOnlineVersion')
    const list: any[] = Array.isArray(data) ? data : []
    if (list.length === 0) {
      throw new Error(`No online version available for ${flag}`)
    }
    const row = list.find((v: any) => v?.version === version)
    if (!row) {
      throw new Error(`Version ${version} of ${flag} not found in online list`)
    }
    const result = await callFork(this.forkManager, flag, 'installSoft', row)
    const refreshed = await ServiceVersionManager.refresh([flag])
    // After a successful install, notify the renderer to refresh the installed versions of this flag
    // Carry the refreshed data directly so the renderer does not trigger fetchInstalled again.
    const versions = refreshed[flag] ?? []
    ServiceVersionManager.notifyRenderer({ type: 'service-installed-need-update', flag, versions })
    return { installed: version, result, versions }
  }

  async getDatabaseConnectionInfo(flag: string, version?: string) {
    this.assertDatabaseFlag(flag)
    return this.contextResolver.getDatabaseConnectionInfo(flag, version)
  }

  async resolveSiteRuntime(siteName: string) {
    return this.contextResolver.resolveSiteRuntime(siteName)
  }

  async getServiceExecInfo(flag: string, version?: string) {
    this.assertQueryableFlag(flag)
    return this.contextResolver.getServiceExecInfo(flag, version)
  }

  async resolveSiteUrls(siteName: string) {
    return this.contextResolver.resolveSiteUrls(siteName)
  }

  async getManagedFileMap(input: GetManagedFileMapInput) {
    if (input.scope === 'service') {
      this.assertQueryableFlag(`${input.flag ?? ''}`)
    }
    return this.contextResolver.getManagedFileMap(input)
  }

  // ===== MCP response wrapper =====

  wrap = textResult
}

export { textResult }
