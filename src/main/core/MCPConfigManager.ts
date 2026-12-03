import Store from 'electron-store'
import { randomUUID } from 'crypto'
import { type Options } from 'electron-store'
import {
  MCP_DEFAULT_APPROVAL,
  MCP_DEFAULT_ENABLED_TOOLS,
  type MCPApprovalPolicy
} from '@shared/mcpToolCatalog'

/**
 * MCP server config - an electron-store independent of user.json (stored as mcp.json).
 * It is a separate store because ConfigManager's ConfigOptions is already large enough,
 * and the MCP switch / port / token / tool allow-list / approval policy should not be added to it.
 */
export interface MCPConfigOptions {
  /** Whether PhoeniXServ starts the MCP server automatically at launch */
  autoStart: boolean
  /** Whether group start/stop skips MCP services */
  independentService: boolean
  /** Transport switch. Phase one implements only http; stdio is reserved */
  transport: {
    http: boolean
    stdio: boolean
  }
  /** Listen address, loopback only by default */
  host: string
  /** Listen port */
  port: number
  /** Bearer token; generated automatically at startup when empty */
  token: string
  /** Tool allow-list: only tools listed here are registered to MCP clients */
  enabledTools: string[]
  /** Approval policy per tool: auto executes directly, confirm needs a native dialog */
  approval: Record<string, MCPApprovalPolicy>
  /** Whether non-loopback access is allowed. Default false (forces 127.0.0.1) */
  allowRemote: boolean
  /** Browser page origins allowed to connect directly. */
  allowedOrigins: string[]
  /**
   * Whether outbound content is key-masked (password= in logs/config). Default false.
   * PhoeniXServ is a local dev tool; bin/path/credentials are needed by AI agents to run tasks, so they are not masked by default;
   * the switch remains for cautious users who share the screen or worry about cloud logs.
   */
  maskSecrets: boolean
}

export const MCP_DEFAULT_PORT = 7682
export const MCP_DEFAULT_HOST = '127.0.0.1'

export default class MCPConfigManager {
  config?: Store<MCPConfigOptions>

  constructor() {
    this.initConfig()
  }

  initConfig() {
    const options: Options<MCPConfigOptions> = {
      name: 'mcp',
      defaults: {
        autoStart: false,
        independentService: false,
        transport: {
          http: true,
          stdio: false
        },
        host: MCP_DEFAULT_HOST,
        port: MCP_DEFAULT_PORT,
        token: '',
        enabledTools: [...MCP_DEFAULT_ENABLED_TOOLS],
        approval: { ...MCP_DEFAULT_APPROVAL },
        allowRemote: false,
        allowedOrigins: [],
        maskSecrets: false
      }
    }
    this.config = new Store<MCPConfigOptions>(options)

    // Generate a random token on first start or when the token is lost
    if (!this.config.get('token')) {
      this.config.set('token', randomUUID().replace(/-/g, ''))
    }
  }

  getConfig(key?: any, defaultValue?: any) {
    if (typeof key === 'undefined' && typeof defaultValue === 'undefined') {
      return this.config?.store
    }
    return this.config?.get(key, defaultValue)
  }

  setConfig(key: string | Partial<MCPConfigOptions>, ...args: any) {
    if (key === 'allowedOrigins') key = { allowedOrigins: args[0] }
    if (typeof key !== 'string' && 'allowedOrigins' in key) {
      if (!Array.isArray(key.allowedOrigins)) throw new Error('mcp.invalidBrowserOrigin')
      const origins = key.allowedOrigins.map((origin) => {
        const url = typeof origin === 'string' && URL.canParse(origin) ? new URL(origin) : undefined
        if (
          !url ||
          (url.protocol !== 'http:' && url.protocol !== 'https:') ||
          url.hostname.includes('*') ||
          url.username ||
          url.password ||
          url.pathname !== '/' ||
          url.search ||
          url.hash
        ) {
          throw new Error('mcp.invalidBrowserOrigin')
        }
        return url.origin
      })
      key = { ...key, allowedOrigins: [...new Set(origins)] }
    }
    // electron-store supports both set(key, value) and set(object)
    // @ts-ignore - the overloads cannot express the forwarded argument tuple
    this.config?.set(key, ...args)
    return this.config?.store
  }

  /** Reset to defaults and regenerate the token */
  reset() {
    this.config?.clear()
    this.initConfig()
  }
}
