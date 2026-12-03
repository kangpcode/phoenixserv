#!/usr/bin/env node
/**
 * PhoeniXServ MCP stdio bridge
 *
 * Thin proxy that exposes PhoeniXServ's MCP HTTP endpoint over stdio.
 * AI clients (Claude Desktop, Cursor, Cline, Windsurf, ...) can add this script
 * as an MCP server; it forwards JSON-RPC messages to the running PhoeniXServ app.
 *
 * Environment variables:
 *   PHOENIXSERV_MCP_URL   - PhoeniXServ MCP HTTP endpoint, default http://127.0.0.1:7682
 *   PHOENIXSERV_MCP_TOKEN - Bearer token for authentication
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema
} from '@modelcontextprotocol/sdk/types.js'

const url = process.env.PHOENIXSERV_MCP_URL || 'http://127.0.0.1:7682'
const token = process.env.PHOENIXSERV_MCP_TOKEN

if (!token) {
  console.error('[phoenixserv-mcp-stdio] PHOENIXSERV_MCP_TOKEN is not set.')
  console.error('[phoenixserv-mcp-stdio] Please copy the token from the PhoeniXServ MCP panel.')
  process.exit(1)
}

async function main() {
  let client
  try {
    client = new Client({ name: 'phoenixserv-mcp-bridge', version: '1.0.0' })
    const fetchWithAuth = (target, init) => {
      const headers = new Headers(init?.headers)
      headers.set('Authorization', `Bearer ${token}`)
      return fetch(target, { ...(init || {}), headers })
    }
    const transport = new StreamableHTTPClientTransport(new URL(url), { fetch: fetchWithAuth })
    await client.connect(transport)
  } catch (e) {
    console.error(`[phoenixserv-mcp-stdio] Cannot connect to PhoeniXServ at ${url}: ${e?.message || e}`)
    console.error('[phoenixserv-mcp-stdio] Make sure PhoeniXServ is running and the MCP Server is started.')
    process.exit(1)
  }

  const server = new Server(
    { name: 'phoenixserv-mcp-stdio-bridge', version: '1.0.0' },
    { capabilities: { tools: {}, resources: {} } }
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => client.listTools())
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    client.callTool(request.params)
  )
  server.setRequestHandler(ListResourcesRequestSchema, async () => client.listResources())
  server.setRequestHandler(ReadResourceRequestSchema, async (request) =>
    client.readResource({ uri: request.params.uri })
  )

  const stdioTransport = new StdioServerTransport()
  await server.connect(stdioTransport)

  // Keep the process alive until stdin closes
  process.stdin.on('end', () => {
    client.close().catch(() => {})
    server.close().catch(() => {})
  })
}

main().catch((e) => {
  console.error('[phoenixserv-mcp-stdio] Unexpected error:', e)
  process.exit(1)
})
