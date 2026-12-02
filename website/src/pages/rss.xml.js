import rss from '@astrojs/rss'
import { changelog } from '../data/changelog'
import { SITE } from '../consts'

export function GET(context) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  const anchor = (entry) => `${entry.component === 'cloud' ? 'cloud-v' : 'v'}${entry.version}`
  return rss({
    title: `${SITE.name} changelog`,
    description: `Release notes and updates for ${SITE.name} desktop app and the phxserv-cloud panel.`,
    site: new URL(base || '/', context.site),
    items: changelog.map((entry) => ({
      title: entry.title,
      description: entry.summary,
      pubDate: new Date(entry.date),
      link: `${base}/changelog/#${anchor(entry)}`,
      guid: `${base}/changelog/#${anchor(entry)}`,
      categories: [
        'release',
        entry.component === 'cloud' ? 'cloud' : 'app',
        `v${entry.version}`
      ],
      author: 'kangpcode'
    })),
    customData: '<language>en</language>',
    stylesheet: false
  })
}
