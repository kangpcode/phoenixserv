export const SITE = {
  name: 'PhoeniXServ',
  title: 'Native local development environment',
  description:
    'PhoeniXServ is a native local development environment for Windows, macOS and Linux: PHP, Node.js, Python, Java, Go, databases, web servers and local HTTPS in one fast desktop app. Made in Indonesia by kangpcode.',
  tagline: 'Powerfull asal Indonesia oleh kangpcode.',
  locale: 'en',
  author: 'kangpcode',
  repo: 'https://github.com/kangpcode/phoenixserv',
  license: 'BSD-3-Clause',
  licenseDocs: 'https://kangpcode.github.io/phoenixserv/docs/license/',
  portal: 'https://portal-phxserv.vercel.app',
  portalFallback: 'https://api-phxserv.pcode.my.id',
  appVersion: '2.3.6',
  cloudVersion: '1.1.3',
  version: '2.3.6',
  ogImage: '/og.png',
  themeColor: '#0a0f1c'
} as const

export const NAV = [
  { label: 'Features', href: '/#features' },
  { label: 'Interface', href: '/#interface' },
  { label: 'Cloud Panel', href: '/#cloud' },
  { label: 'Docs', href: '/docs/' },
  { label: 'Dashboard', href: '/dashboard/' },
  { label: 'Changelog', href: '/changelog/' },
  { label: 'Roadmap', href: '/roadmap/' },
  { label: 'Creator', href: '/#creator' }
] as const

export const DOCS_NAV = [
  { label: 'Overview', href: '/docs/' },
  { label: 'Getting started', href: '/docs/getting-started/' },
  { label: 'Installation', href: '/docs/installation/' },
  { label: 'Features', href: '/docs/features/' },
  { label: 'License & activation', href: '/docs/license/' },
  { label: 'FAQ', href: '/docs/faq/' }
] as const

export const withBase = (path: string): string => {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  if (path === '/') return `${base}/`
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

export const absolute = (path: string): string =>
  new URL(withBase(path), 'https://kangpcode.github.io').href
