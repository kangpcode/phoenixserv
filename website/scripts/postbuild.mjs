import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dist = new URL('../dist/', import.meta.url).pathname

const required = ['llms.txt', 'robots.txt', 'rss.xml', 'sitemap-index.xml', 'og.png']
for (const file of required) {
  if (!existsSync(join(dist, file))) {
    throw new Error(`postbuild: missing ${file} in dist`)
  }
}

// Sitemap index is valid under either name; expose the conventional /sitemap.xml too.
copyFileSync(join(dist, 'sitemap-index.xml'), join(dist, 'sitemap.xml'))

const pages = readdirSync(dist, { recursive: true }).filter((f) => String(f).endsWith('index.html'))
console.log(`postbuild: ${pages.length} html pages, sitemap.xml + sitemap-index.xml ready`)
