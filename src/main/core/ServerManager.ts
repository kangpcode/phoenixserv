import { isMacOS, isWindows } from '@shared/utils'
import { HostsFileLinux, HostsFileMacOS } from '@shared/PlatFormConst'
import { finishUnixHostsEditing, syncUnixHosts } from '../../fork/module/Host/UnixHosts'
import { parseProxyConfigCommand } from '@shared/installProxyEnv'
import { writeFileByRoot, readFileFixed } from '../utils'
import ServiceProcessManager from './ServiceProcess'
import ConfigManager from './ConfigManager'
import { DetermineRunPath } from '../utils/RunPath'
import { SetupGlobalPaths } from '../utils/ServerPath'
import { resolveWindowsElevationMethod } from '@shared/WindowsHelperState'
import { resolveWebserverPorts } from '@shared/webserverPorts'
import { launchWindowsDnsRefresh } from '@shared/WindowsDnsRefresh'
import { logServiceStopBoundary, timeServiceStopBoundary } from '@shared/ServiceStopDiagnostics'

export default class ServerManager {
  private configManager: ConfigManager

  constructor(configManager: ConfigManager) {
    this.configManager = configManager
    global.Server.Password = isWindows() ? this.configManager.getConfig('password') : ''
    if (!isWindows()) this.configManager.setConfig('password', '')
  }

  /**
   * Initialize the server directory
   */
  initServerDir(): Promise<boolean> {
    const runpath = DetermineRunPath()
    return SetupGlobalPaths(runpath)
  }

  /**
   * Set the proxy
   */
  setProxy(): Record<string, string> | undefined {
    const proxy = this.configManager.getConfig('setup.proxy')
    if (proxy.on && proxy.proxy) {
      const proxyDict = parseProxyConfigCommand(proxy.proxy)
      global.Server.Proxy = proxyDict
      return proxyDict
    } else {
      delete global.Server.Proxy
      return undefined
    }
  }

  /**
   * Get the proxy configuration
   */
  getProxy(): Record<string, string> | undefined {
    return global.Server.Proxy
  }

  /**
   * Stop the server
   */
  async stopServer() {
    // Only services are stopped here. Application closes the entries and drains accepted site/service requests first, then runs
    // stopServer in parallel with cleanHosts; old requests cannot write hosted domains back after the hosts cleanup.
    await this.stopServices()
  }

  /**
   * Stop services
   */
  private async stopServices() {
    try {
      await ServiceProcessManager.stop()
    } catch (e) {
      console.log('stopServerByPid e: ', e)
    }
  }

  /**
   * Clean the hosts file. The caller owns the exit interaction context and the privilege coordinator lifecycle;
   * read the system file directly, regardless of host.json and without rebuilding from the current site list.
   * On exit wait for existing hosts requests to settle first, then run in parallel with service stop; the file operation is done by main,
   * so it does not need the service process to exit. Privilege and EnvSync resources are still released by Application after the whole group.
   */
  async cleanHosts() {
    let file = ''
    if (isMacOS()) {
      file = HostsFileMacOS
    } else if (isWindows()) {
      // Use the real path initialized by main; exit cleanup and site writes must point at the same system file.
      file = global.Server.WindowsHostsFile ?? ''
    } else {
      file = HostsFileLinux
    }

    if (!file) {
      logServiceStopBoundary('quit.hosts-skipped', { reason: 'no-hosts-path' })
      return
    }

    if (!isWindows()) {
      await finishUnixHostsEditing()
      await syncUnixHosts()
      return
    }
    // Do not log hosts content; each phase reuses Application's quitId/stopId so follow-up actions can be correlated.
    const hosts = await timeServiceStopBoundary('quit.hosts-read', { file }, () =>
      readFileFixed(file)
    )
    // Delete every complete PhoeniXServ managed block and keep content outside it; write or request UAC only when something changed.
    // Without a complete marker pair do not truncate the file; block boundaries still follow the existing PhoeniXServ marker protocol.
    const cleaned = hosts.replace(/(#X-HOSTS-BEGIN#)([\s\S]*?)(#X-HOSTS-END#)/g, '')
    if (cleaned === hosts) {
      logServiceStopBoundary('quit.hosts-skipped', { file, reason: 'no-managed-block-change' })
      return
    }
    await timeServiceStopBoundary(
      'quit.hosts-write',
      { file, operation: 'tools.writeFileByRoot' },
      () => writeFileByRoot(file, cleaned)
    )
    // Start the refresh after the file write succeeds; do not wait for the result and do not create a privilege broker for DNS.
    // A failed refresh is logged by the shared executor and returns false, without negating the completed file cleanup.
    // launch.completed only means the attempt returned; the real result is in dns.refresh-spawned/failed.
    if (isWindows()) {
      await timeServiceStopBoundary(
        'quit.dns-refresh-launch',
        { operation: 'ipconfig.flushdns', waitingForExit: false, bestEffort: true },
        () => launchWindowsDnsRefresh()
      )
    }
  }

  /**
   * Get the global server configuration
   */
  getGlobalServer(): typeof global.Server {
    return JSON.parse(JSON.stringify(global.Server))
  }

  /**
   * Update the global configuration
   */
  updateGlobalConfig() {
    global.Server.ForceStart = this.configManager.getConfig('setup.forceStart')
    global.Server.Licenses = this.configManager.getConfig('setup.license')
    global.Server.UserUUID = this.configManager.getConfig('setup.user_uuid')
    global.Server.ApiUrl = this.configManager.getConfig('setup.apiUrl') ?? ''
    global.Server.ApiKey = this.configManager.getConfig('setup.apiKey') ?? ''
    global.Server.WindowsElevationMethod = resolveWindowsElevationMethod(
      this.configManager.getConfig('setup.windowsElevationMethod')
    )
    // The default method and the user confirmation marker are broadcast separately; no module may treat an old default as authorization.
    global.Server.WindowsElevationChoiceVersion = this.configManager.getConfig(
      'setup.windowsElevationChoiceVersion'
    )
    // Forked host tasks create sites without renderer state; publish the same
    // coexistence defaults they must use when no per-site ports are supplied.
    global.Server.WebserverPorts = resolveWebserverPorts(
      this.configManager.getConfig('setup.webserverPorts')
    ) as any
  }
}
