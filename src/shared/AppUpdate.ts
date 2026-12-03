import { compareVersions } from './compare-versions'

export type AppPlatformOS = 'mac' | 'linux' | 'win'
export type AppPlatformArch = 'x64' | 'arm64'

export interface UpdateCandidate {
  version: string
  url?: string
  releaseUrl?: string
  changelogUrl?: string
  notes?: string
  source: 'portal' | 'github' | 'feed'
}

export interface AppUpdateInfo {
  app: string
  online: string
  check: number
  url: string
  releaseUrl: string
  changelogUrl: string
  notes: string
  source: 'portal' | 'github' | 'feed' | 'none'
}

export interface PaymentAccountInfo {
  id: string
  method: 'bank' | 'ewallet' | 'qris' | string
  label: string
  accountName: string
  accountNumber: string
  bank?: string
  logoUrl?: string
  note?: string
}

export interface LicensePlanInfo {
  id: string
  tier: string
  name: string
  priceLabel: string
  free: boolean
  maxTenants?: number
  maxDomains?: number
  proPluginsEnabled?: boolean
  whmcsBillingEnabled?: boolean
  features: string[]
}

export interface PaymentInfoPayload {
  manual: boolean
  note: string
  accounts: PaymentAccountInfo[]
  plans: LicensePlanInfo[]
}

export const PHOENIXSERV_RELEASES_PAGE = 'https://github.com/kangpcode/phoenixserv/releases'
export const PHOENIXSERV_CHANGELOG_URL = 'https://kangpcode.github.io/phoenixserv/changelog/'
export const CLOUD_DEFAULT_DIR = '/opt/phxserv-cloud'
export const CLOUD_CHANGELOG_URL = 'https://kangpcode.github.io/phoenixserv/changelog/#cloud'
export const CLOUD_INSTALL_CMD =
  'curl -fsSL https://raw.githubusercontent.com/kangpcode/phxserv-cloud/main/scripts/install.sh | bash'
export const CLOUD_UPDATE_CMD =
  'curl -fsSL https://raw.githubusercontent.com/kangpcode/phxserv-cloud/main/scripts/update.sh | bash'

export interface CloudUpdateCandidate {
  version: string
  url?: string
  releaseUrl?: string
  changelogUrl?: string
  notes?: string
  source: 'portal' | 'github' | 'feed'
}

export interface CloudUpdateInfo {
  current: string
  online: string
  check: number
  installed: boolean
  dir: string
  url: string
  releaseUrl: string
  changelogUrl: string
  installCmd: string
  updateCmd: string
  notes: string
  source: 'portal' | 'github' | 'feed' | 'none'
}

export function normalizeVersionTag(raw?: string): string {
  return (raw || '')
    .trim()
    .replace(/^phxserv-cloud-v/i, '')
    .replace(/^cloud-v/i, '')
    .replace(/^v/i, '')
}

export function buildPlatformAssetName(
  version: string,
  os: AppPlatformOS,
  arch: AppPlatformArch,
  isDeb = true
): string {
  if (os === 'mac') {
    return `PhoeniXServ-${version}-mac-${arch}.dmg`
  }
  if (os === 'linux') {
    const ext = isDeb ? '.deb' : '.rpm'
    return `PhoeniXServ-${version}-${arch}${ext}`
  }
  return `PhoeniXServ-Setup-${version}.exe`
}

export function buildGitHubAssetDownloadUrl(version: string, assetName: string): string {
  const clean = normalizeVersionTag(version)
  return `https://github.com/kangpcode/phoenixserv/releases/download/v${clean}/${assetName}`
}

export function pickBestGitHubAsset(
  assets: Array<{ name?: string; browser_download_url?: string }> | undefined,
  os: AppPlatformOS,
  arch: AppPlatformArch,
  isDeb = true
): string | undefined {
  if (!Array.isArray(assets) || assets.length === 0) return undefined
  const lower = (s?: string) => (s || '').toLowerCase()

  if (os === 'win') {
    const setup = assets.find(
      (a) => lower(a.name).includes('setup') && lower(a.name).endsWith('.exe')
    )
    const exe = setup || assets.find((a) => lower(a.name).endsWith('.exe'))
    return exe?.browser_download_url
  }

  if (os === 'mac') {
    const dmg = assets.find((a) => lower(a.name).endsWith('.dmg') && lower(a.name).includes(arch))
    const fallbackDmg = dmg || assets.find((a) => lower(a.name).endsWith('.dmg'))
    return fallbackDmg?.browser_download_url
  }

  const preferredExt = isDeb ? '.deb' : '.rpm'
  const exact = assets.find(
    (a) =>
      lower(a.name).endsWith(preferredExt) &&
      !lower(a.name).includes('-retro-') &&
      lower(a.name).includes(arch)
  )
  if (exact?.browser_download_url) return exact.browser_download_url

  const appImage = assets.find(
    (a) => lower(a.name).endsWith('.appimage') && lower(a.name).includes(arch)
  )
  return appImage?.browser_download_url
}

export function safeCompareVersions(a: string, b: string): number {
  try {
    return compareVersions(normalizeVersionTag(a), normalizeVersionTag(b))
  } catch {
    return 0
  }
}

export function selectBestUpdateCandidate(
  currentVersion: string,
  candidates: UpdateCandidate[],
  os: AppPlatformOS,
  arch: AppPlatformArch,
  isDeb = true
): AppUpdateInfo {
  const cleanCurrent = normalizeVersionTag(currentVersion) || '0.0.0'
  const valid = candidates.filter((c) => {
    const clean = normalizeVersionTag(c.version)
    if (!clean) return false
    try {
      compareVersions(clean, cleanCurrent)
      return true
    } catch {
      return false
    }
  })

  if (valid.length === 0) {
    return {
      app: cleanCurrent,
      online: cleanCurrent,
      check: 0,
      url: PHOENIXSERV_RELEASES_PAGE,
      releaseUrl: PHOENIXSERV_RELEASES_PAGE,
      changelogUrl: PHOENIXSERV_CHANGELOG_URL,
      notes: '',
      source: 'none'
    }
  }

  const rank = (s: UpdateCandidate['source']) => (s === 'portal' ? 0 : s === 'github' ? 1 : 2)
  valid.sort((a, b) => {
    const cmp = safeCompareVersions(b.version, a.version)
    if (cmp !== 0) return cmp
    // Prefer portal over github over feed on version tie
    return rank(a.source) - rank(b.source)
  })

  const best = valid[0]
  const bestVersion = normalizeVersionTag(best.version)
  const check = safeCompareVersions(bestVersion, cleanCurrent)
  const defaultAsset = buildPlatformAssetName(bestVersion, os, arch, isDeb)

  return {
    app: cleanCurrent,
    online: bestVersion,
    check,
    url: best.url || buildGitHubAssetDownloadUrl(bestVersion, defaultAsset),
    releaseUrl: best.releaseUrl || `${PHOENIXSERV_RELEASES_PAGE}/tag/v${bestVersion}`,
    changelogUrl: best.changelogUrl || PHOENIXSERV_CHANGELOG_URL,
    notes: best.notes || '',
    source: best.source
  }
}

export function pickLatestGitHubAppRelease(releases: any[]): any | null {
  if (!Array.isArray(releases) || releases.length === 0) return null
  const candidates = releases.filter((r) => {
    if (!r || r.draft) return false
    const tag = String(r.tag_name || '').trim()
    const name = String(r.name || '').trim()
    if (!tag || /^phxserv-cloud-v/i.test(tag)) return false
    if (/retro/i.test(tag) || /retro/i.test(name)) return false
    return /^\d+\.\d+\.\d+$/.test(normalizeVersionTag(tag))
  })
  if (candidates.length === 0) return null
  const stable = candidates.filter((r) => !r.prerelease)
  const pool = stable.length > 0 ? stable : candidates
  pool.sort((a, b) => safeCompareVersions(String(b.tag_name || ''), String(a.tag_name || '')))
  return pool[0] ?? null
}

export function parseLatestAppFromRss(xml: string): UpdateCandidate | null {
  if (!xml || typeof xml !== 'string') return null
  const items = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || []
  for (const item of items) {
    if (/<category>cloud<\/category>/i.test(item)) continue
    const catVer = item.match(/<category>v?(\d+\.\d+\.\d+(?:[-+][^<]+)?)<\/category>/i)?.[1]
    const title =
      item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1]?.trim() || ''
    if (/phxserv-cloud/i.test(title) || /retro/i.test(title)) continue
    const linkAttr = item.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]?.trim() || ''
    if (/phxserv-cloud/i.test(linkAttr) || /retro/i.test(linkAttr)) continue
    const titleVer = title.match(/(\d+\.\d+\.\d+)/)?.[1]
    const version = normalizeVersionTag(catVer || titleVer)
    if (!version) continue
    const desc =
      item
        .match(
          /<(?:description|content|summary)\b[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/(?:description|content|summary)>/i
        )?.[1]
        ?.trim() || ''
    const link =
      linkAttr || item.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || PHOENIXSERV_CHANGELOG_URL
    return {
      version,
      changelogUrl: link,
      releaseUrl: `${PHOENIXSERV_RELEASES_PAGE}/tag/v${version}`,
      notes: desc || title,
      source: 'feed'
    }
  }
  return null
}

export function parseLatestCloudFromRss(xml: string): CloudUpdateCandidate | null {
  if (!xml || typeof xml !== 'string') return null
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || []
  for (const item of items) {
    if (!/<category>cloud<\/category>/i.test(item)) continue
    const catVer = item.match(/<category>v?(\d+\.\d+\.\d+(?:[-+][^<]+)?)<\/category>/i)?.[1]
    const title =
      item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1]?.trim() || ''
    const titleVer = title.match(/(\d+\.\d+\.\d+)/)?.[1]
    const version = normalizeVersionTag(catVer || titleVer)
    if (!version) continue
    const desc =
      item
        .match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i)?.[1]
        ?.trim() || ''
    const link = item.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || CLOUD_CHANGELOG_URL
    return {
      version,
      changelogUrl: link,
      releaseUrl: PHOENIXSERV_RELEASES_PAGE,
      notes: desc || title,
      source: 'feed'
    }
  }
  return null
}

export function selectBestCloudUpdateCandidate(
  currentVersion: string,
  candidates: CloudUpdateCandidate[],
  installed = false,
  dir = CLOUD_DEFAULT_DIR
): CloudUpdateInfo {
  const cleanCurrent = normalizeVersionTag(currentVersion) || '1.1.3'
  const valid = candidates.filter((c) => {
    const clean = normalizeVersionTag(c.version)
    if (!clean) return false
    try {
      compareVersions(clean, cleanCurrent)
      return true
    } catch {
      return false
    }
  })

  if (valid.length === 0) {
    return {
      current: cleanCurrent,
      online: cleanCurrent,
      check: 0,
      installed,
      dir,
      url: CLOUD_CHANGELOG_URL,
      releaseUrl: PHOENIXSERV_RELEASES_PAGE,
      changelogUrl: CLOUD_CHANGELOG_URL,
      installCmd: CLOUD_INSTALL_CMD,
      updateCmd: CLOUD_UPDATE_CMD,
      notes: '',
      source: 'none'
    }
  }

  const rank = (s: CloudUpdateCandidate['source']) => (s === 'portal' ? 0 : s === 'github' ? 1 : 2)
  valid.sort((a, b) => {
    const cmp = safeCompareVersions(b.version, a.version)
    if (cmp !== 0) return cmp
    return rank(a.source) - rank(b.source)
  })

  const best = valid[0]
  const bestVersion = normalizeVersionTag(best.version)
  const check = safeCompareVersions(bestVersion, cleanCurrent)

  return {
    current: cleanCurrent,
    online: bestVersion,
    check,
    installed,
    dir,
    url: best.url || best.releaseUrl || CLOUD_CHANGELOG_URL,
    releaseUrl: best.releaseUrl || `${PHOENIXSERV_RELEASES_PAGE}/tag/phxserv-cloud-v${bestVersion}`,
    changelogUrl: best.changelogUrl || CLOUD_CHANGELOG_URL,
    installCmd: CLOUD_INSTALL_CMD,
    updateCmd: CLOUD_UPDATE_CMD,
    notes: best.notes || '',
    source: best.source
  }
}
