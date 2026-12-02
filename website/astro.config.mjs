import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'

// Project page: https://kangpcode.github.io/PhoeniXServ
export default defineConfig({
  site: 'https://kangpcode.github.io',
  base: '/PhoeniXServ',
  trailingSlash: 'always',
  integrations: [
    sitemap({
      changefreq: 'weekly',
      priority: 0.7,
      lastmod: new Date('2026-12-02'),
      filter: (page) => !page.includes('/404')
    })
  ],
  build: {
    inlineStylesheets: 'auto'
  },
  compressHTML: true
})
