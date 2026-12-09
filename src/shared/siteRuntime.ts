import type { AppHost, SoftInstalled } from '@shared/app'

export const DEFAULT_WEB_SERVER_ORDER = [
  'caddy',
  'nginx',
  'apache',
  'frankenphp',
  'tomcat'
] as const

export const splitHostAliases = (alias?: string): string[] => {
  return `${alias ?? ''}`
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export const buildSiteHostnames = (
  site?: Partial<Pick<AppHost, 'name' | 'alias'>> | null
): string[] => {
  const primary = `${site?.name ?? ''}`.trim()
  return [primary, ...splitHostAliases(site?.alias)].filter(
    (item, index, list) => item.length > 0 && list.indexOf(item) === index
  )
}

export const LOCAL_DEV_TLDS = new Set([
  'test',
  'localhost',
  'local',
  'internal',
  'lan',
  'home',
  'arpa',
  'example',
  'invalid',
  'localdomain'
])

export const normalizeHostLabel = (raw?: string): string => {
  const trimmed = `${raw ?? ''}`.trim().toLowerCase()
  if (!trimmed) return ''
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.replace(/\.$/, '').toLowerCase()
    }
  } catch {}
  return trimmed.split(':')[0].replace(/\.$/, '')
}

export const isLocalDevHostname = (rawDomain: string): boolean => {
  const domain = normalizeHostLabel(rawDomain)
  if (!domain) return true
  if (domain === 'localhost') return true
  // IPv4 / IPv6 literals are non-public local/IP addresses
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain) || domain.includes(':')) return true
  const bare = domain.startsWith('*.') ? domain.slice(2) : domain
  const labels = bare.split('.').filter(Boolean)
  if (labels.length < 2) return true
  return LOCAL_DEV_TLDS.has(labels[labels.length - 1])
}

export const isPublicAcmeHostname = (rawDomain: string): boolean => {
  const domain = normalizeHostLabel(rawDomain)
  if (!domain || domain.includes('*')) return false
  if (isLocalDevHostname(domain)) return false
  const labels = domain.split('.').filter(Boolean)
  return (
    labels.length >= 2 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
}

export const defaultSSLProviderForHost = (
  site?: Partial<Pick<AppHost, 'name' | 'alias'>> | null
): 'letsencrypt' | 'mkcert' => {
  const names = buildSiteHostnames(site)
  if (names.length === 0) return 'letsencrypt'
  return names.some((n) => isLocalDevHostname(n)) ? 'mkcert' : 'letsencrypt'
}

export const resolveSitePhpVersion = (
  site: Pick<AppHost, 'phpVersion'>,
  phpVersions: SoftInstalled[]
): SoftInstalled | undefined => {
  if (!site?.phpVersion) {
    return undefined
  }
  return phpVersions.find((version) => version?.num === site.phpVersion)
}

export const isDirectProjectSite = (site: Pick<AppHost, 'type' | 'subType' | 'projectPort'>) => {
  const type = site?.type ?? ''
  return (
    ['node', 'go', 'python'].includes(type) || (type === 'java' && site?.subType === 'springboot')
  )
}

export const isTomcatSite = (site: Pick<AppHost, 'type' | 'subType'>) => {
  const type = site?.type ?? ''
  return type === 'tomcat' || (type === 'java' && site?.subType === 'other')
}

export const hasProjectRuntime = (
  site: Pick<AppHost, 'projectName' | 'projectPort' | 'startCommand'>
) => {
  return !!(site?.projectName || site?.projectPort || site?.startCommand)
}

export const resolvePreferredWebServer = (
  site: Pick<AppHost, 'type' | 'subType' | 'projectPort'>,
  runningFlags: Set<string>,
  installedFlags: Set<string>
): string | null => {
  if (isTomcatSite(site)) {
    return 'tomcat'
  }
  if (isDirectProjectSite(site)) {
    return null
  }
  for (const flag of DEFAULT_WEB_SERVER_ORDER) {
    if (runningFlags.has(flag)) {
      return flag
    }
  }
  for (const flag of DEFAULT_WEB_SERVER_ORDER) {
    if (installedFlags.has(flag)) {
      return flag
    }
  }
  return DEFAULT_WEB_SERVER_ORDER[0]
}
