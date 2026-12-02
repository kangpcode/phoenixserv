import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, resolve } from 'node:path'
import { handlePortalRequest } from './app'
import type { PortalEnv, PortalState, PortalStorage } from './types'

class FilePortalStorage implements PortalStorage {
  constructor(private readonly filePath: string) {}

  async get(): Promise<PortalState | null> {
    if (!existsSync(this.filePath)) return null
    try {
      return JSON.parse(readFileSync(this.filePath, 'utf8')) as PortalState
    } catch {
      return null
    }
  }

  async set(state: PortalState): Promise<void> {
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf8')
  }
}

const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '0.0.0.0'
const dataFile = resolve(process.env.PORTAL_DATA_FILE || './.data/store.json')
const storage = new FilePortalStorage(dataFile)

const env: PortalEnv = {
  ADMIN_USERNAME: process.env.ADMIN_USERNAME,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
  SESSION_SECRET: process.env.SESSION_SECRET,
  BOOTSTRAP_API_KEY: process.env.BOOTSTRAP_API_KEY,
  REQUIRE_API_KEY: process.env.REQUIRE_API_KEY,
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || `http://localhost:${port}`
}

const server = http.createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || `localhost:${port}`}`)
  const headers = new Headers()
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) val.forEach((v) => headers.append(key, v))
    else if (typeof val === 'string') headers.set(key, val)
  }

  const webReq = new Request(reqUrl.toString(), {
    method: req.method || 'GET',
    headers,
    body: req.method && ['GET', 'HEAD'].includes(req.method.toUpperCase()) ? undefined : body
  })

  const webRes = await handlePortalRequest(webReq, storage, env)
  res.statusCode = webRes.status
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value)
  })
  const arr = new Uint8Array(await webRes.arrayBuffer())
  res.end(Buffer.from(arr))
})

server.listen(port, host, () => {
  console.log(`PhoeniXServ Portal listening on http://${host}:${port} (login: /login, data: ${dataFile})`)
})
