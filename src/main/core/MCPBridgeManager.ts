import { dirname, join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

/**
 * Runtime external materialization of the MCP stdio bridge script.
 *
 * In production the static resource lives inside the asar and an external Node process cannot execute it directly.
 * So the packaged bridge script is copied to userData/mcp/ on first use,
 * and that external executable path is returned to the renderer to build the client config snippet.
 */
export default class MCPBridgeManager {
  private get sourcePath(): string {
    return join(global.Server.Static!, 'mcp', 'phoenixserv-mcp-stdio.mjs')
  }

  private get externalDir(): string {
    return join(dirname(global.Server.BaseDir!), 'mcp')
  }

  private get externalPath(): string {
    return join(this.externalDir, 'phoenixserv-mcp-stdio.mjs')
  }

  /** Ensure the external bridge script is up to date and return its external path */
  ensureBridge(): string {
    try {
      if (!existsSync(this.sourcePath)) {
        console.log('MCPBridgeManager source not found:', this.sourcePath)
        return this.externalPath
      }
      if (!existsSync(this.externalDir)) {
        mkdirSync(this.externalDir, { recursive: true })
      }
      const source = readFileSync(this.sourcePath, 'utf-8')
      let write = true
      if (existsSync(this.externalPath)) {
        const existing = readFileSync(this.externalPath, 'utf-8')
        write = existing !== source
      }
      if (write) {
        writeFileSync(this.externalPath, source, 'utf-8')
      }
    } catch (e) {
      console.log('MCPBridgeManager ensureBridge error: ', e)
    }
    return this.externalPath
  }

  getBridgePath(): string {
    return this.ensureBridge()
  }
}
