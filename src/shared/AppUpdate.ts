import { compareVersions } from './compare-versions'

export type AppPlatformOS = 'mac' | 'linux' | 'win'
export type AppPlatformArch = 'x64' | 'arm64'

export interface UpdateCandidate {
  version: string
  url?: string
  releaseUrl?: string
  changelogUrl?: string
  notes?: string
  source: 'portal' | 'github'
}

export interface AppUpdateInfo {
  app: string
  online: string
  check: number
  url: string
  releaseUrl: string
  changelogUrl: string
  notes: string
  source: 'portal' | 'github' | 'none'
}

export const PHOENIXSERV_RELEASES_PAGE = 'https://github.com/kangpcode/phoenixserv/releases'
export const PHOENIXSERV_CHANGELOG_URL = 'https://kangpcode.github.io/phoenixserv/changelog/'

export function normalizeVersionTag(raw?: string): string {
  return (raw || '').trim().replace(/^v/i, '')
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

  valid.sort((a, b) => {
    const cmp = safeCompareVersions(b.version, a.version)
    if (cmp !== 0) return cmp
    // Prefer portal over github on version tie
    return a.source === 'portal' ? -1 : 1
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
