import rss from '@astrojs/rss'
import { changelog } from '../data/changelog'
import { SITE } from '../consts'

export function GET(context) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  return rss({
    title: `${SITE.name} changelog`,
    description: `Release notes and updates for ${SITE.name}, a native local development environment.`,
    site: new URL(base || '/', context.site),
    items: changelog.map((entry) => ({
      title: entry.title,
      description: entry.summary,
      pubDate: new Date(entry.date),
      link: `${base}/changelog/#v${entry.version}`,
      guid: `${base}/changelog/#v${entry.version}`,
      categories: ['release', `v${entry.version}`],
      author: 'kangpcode'
    })),
    customData: '<language>en</language>',
    stylesheet: false
  })
}
