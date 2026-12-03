#!/usr/bin/env node
// Create the PhoeniXServ GitHub App from github-app-manifest.json (GitHub App Manifest flow).
//
//   node scripts/create-github-app.mjs
//
// It opens a local page that submits the manifest to GitHub, waits for the setup
// redirect, exchanges the one-time code, and prints the app's client_id / client_secret
// (also writes github-app-credentials.json — keep it private, do not commit).
import http from 'node:http'
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const MANIFEST_PATH = join(ROOT, 'github-app-manifest.json')
const CREDS_PATH = join(ROOT, 'github-app-credentials.json')
const PORT = 32482
const SETUP_PATH = '/setup'

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  execFile(cmd, args, () => {})
}

async function exchange(code) {
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'User-Agent': 'PhoeniXServ-App-Creator' }
  })
  if (!res.ok) throw new Error(`conversion failed: HTTP ${res.status}`)
  return res.json()
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  if (u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><meta charset="utf-8"><title>Create PhoeniXServ GitHub App</title>
<body style="font-family:sans-serif;background:#0a0f1c;color:#fff;padding:40px">
<h2>Creating the PhoeniXServ GitHub App…</h2>
<p>Submitting the app manifest to GitHub. Continue in the GitHub tab.</p>
<form id="f" method="post" action="https://github.com/settings/apps/new">
  <input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
</form>
<script>document.getElementById('f').submit()</script>`)
    return
  }
  if (u.pathname === SETUP_PATH) {
    const code = u.searchParams.get('code')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;background:#0a0f1c;color:#fff;padding:40px">
<h2>GitHub App created</h2><p>Exchanging code for credentials… you can close this tab.</p></body>`)
    if (!code) {
      console.error('No code in setup redirect')
      process.exit(1)
    }
    exchange(code)
      .then((app) => {
        const out = {
          id: app.id,
          node_id: app.node_id,
          name: app.name,
          client_id: app.client_id,
          client_secret: app.client_secret,
          redirect_url: app.redirect_url || manifest.redirect_url,
          setup_url: app.setup_url || manifest.setup_url,
          html_url: app.html_url
        }
        writeFileSync(CREDS_PATH, JSON.stringify(out, null, 2) + '\n')
        console.log('\n=== PhoeniXServ GitHub App created ===')
        console.log('client_id    :', out.client_id)
        console.log('client_secret:', out.client_secret)
        console.log('app id       :', out.id)
        console.log('\nAdd to the app build/runtime:')
        console.log('  PHOENIXSERV_GITHUB_CLIENT_ID=' + out.client_id)
        console.log('\nAdd to the Portal (Vercel Project Settings / portal/.env):')
        console.log('  GITHUB_CLIENT_ID=' + out.client_id)
        console.log('  GITHUB_CLIENT_SECRET=' + out.client_secret)
        console.log('\nCredentials also written to:', CREDS_PATH, '(keep private, do not commit)')
        setTimeout(() => process.exit(0), 500)
      })
      .catch((e) => {
        console.error('Failed:', e.message)
        process.exit(1)
      })
    return
  }
  res.writeHead(404)
  res.end('Not Found')
})

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`
  console.log('Open this URL (a browser tab will open automatically):')
  console.log('  ' + url)
  console.log('Then approve the app on GitHub. Waiting for the setup redirect…')
  openBrowser(url)
})

setTimeout(() => {
  console.error('Timed out waiting for GitHub setup (5 min).')
  process.exit(1)
}, 5 * 60 * 1000)