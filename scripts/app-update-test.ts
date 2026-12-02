import assert from 'node:assert/strict'
import {
  buildGitHubAssetDownloadUrl,
  buildPlatformAssetName,
  parseLatestAppFromRss,
  parseLatestCloudFromRss,
  pickBestGitHubAsset,
  pickLatestGitHubAppRelease,
  selectBestCloudUpdateCandidate,
  selectBestUpdateCandidate
} from '../src/shared/AppUpdate'

function main() {
  assert.equal(buildPlatformAssetName('1.3.7', 'linux', 'x64', true), 'PhoeniXServ-1.3.7-x64.deb')
  assert.equal(
    buildPlatformAssetName('1.3.7', 'linux', 'arm64', false),
    'PhoeniXServ-1.3.7-arm64.rpm'
  )
  assert.equal(buildPlatformAssetName('1.3.7', 'win', 'x64'), 'PhoeniXServ-Setup-1.3.7.exe')
  assert.equal(buildPlatformAssetName('1.3.7', 'mac', 'arm64'), 'PhoeniXServ-1.3.7-mac-arm64.dmg')

  assert.equal(
    buildGitHubAssetDownloadUrl('v1.3.7', 'PhoeniXServ-1.3.7-x64.deb'),
    'https://github.com/kangpcode/phoenixserv/releases/download/v1.3.7/PhoeniXServ-1.3.7-x64.deb'
  )

  const assets = [
    {
      name: 'PhoeniXServ-1.3.7-retro-amd64.deb',
      browser_download_url: 'https://example.test/retro.deb'
    },
    {
      name: 'PhoeniXServ-1.3.7-x64.deb',
      browser_download_url: 'https://example.test/x64.deb'
    },
    {
      name: 'PhoeniXServ-1.3.7-arm64.deb',
      browser_download_url: 'https://example.test/arm64.deb'
    },
    {
      name: 'PhoeniXServ-Setup-1.3.7.exe',
      browser_download_url: 'https://example.test/setup.exe'
    },
    {
      name: 'PhoeniXServ-1.3.7-mac-arm64.dmg',
      browser_download_url: 'https://example.test/mac-arm64.dmg'
    }
  ]

  assert.equal(pickBestGitHubAsset(assets, 'linux', 'x64', true), 'https://example.test/x64.deb')
  assert.equal(
    pickBestGitHubAsset(assets, 'linux', 'arm64', true),
    'https://example.test/arm64.deb'
  )
  assert.equal(pickBestGitHubAsset(assets, 'win', 'x64'), 'https://example.test/setup.exe')
  assert.equal(pickBestGitHubAsset(assets, 'mac', 'arm64'), 'https://example.test/mac-arm64.dmg')

  // Older installed device version -> update available
  const olderRes = selectBestUpdateCandidate(
    '1.2.0',
    [
      { version: '1.3.6', source: 'portal', notes: 'Portal notes' },
      {
        version: 'v1.3.7',
        source: 'github',
        url: 'https://example.test/1.3.7.deb',
        notes: 'GH notes'
      }
    ],
    'linux',
    'x64',
    true
  )
  assert.equal(olderRes.app, '1.2.0')
  assert.equal(olderRes.online, '1.3.7')
  assert.ok(olderRes.check > 0)
  assert.equal(olderRes.url, 'https://example.test/1.3.7.deb')
  assert.equal(olderRes.source, 'github')

  // Portal preferred on equal version
  const tieRes = selectBestUpdateCandidate(
    '1.3.5',
    [
      { version: 'v1.3.6', source: 'github', url: 'https://gh.test/1.3.6.deb' },
      { version: '1.3.6', source: 'portal', url: 'https://portal.test/1.3.6.deb' }
    ],
    'linux',
    'x64',
    true
  )
  assert.equal(tieRes.source, 'portal')
  assert.equal(tieRes.url, 'https://portal.test/1.3.6.deb')
  assert.ok(tieRes.check > 0)

  // Up-to-date
  const sameRes = selectBestUpdateCandidate(
    '1.3.6',
    [{ version: '1.3.6', source: 'portal' }],
    'win',
    'x64'
  )
  assert.equal(sameRes.check, 0)

  // Newer local dev build
  const newerLocal = selectBestUpdateCandidate(
    '1.4.0',
    [{ version: '1.3.6', source: 'portal' }],
    'mac',
    'arm64'
  )
  assert.ok(newerLocal.check < 0)

  const sampleRss = `<rss><channel>
    <item>
      <title>PhoeniXServ Cloud Panel 1.1.3 — Test</title>
      <description>Cloud panel update notes</description>
      <link>https://kangpcode.github.io/phoenixserv/changelog/#cloud-v1.1.3</link>
      <category>release</category><category>cloud</category><category>v1.1.3</category>
    </item>
  </channel></rss>`
  const parsedCloud = parseLatestCloudFromRss(sampleRss)
  assert.ok(parsedCloud)
  assert.equal(parsedCloud?.version, '1.1.3')
  assert.equal(parsedCloud?.source, 'feed')

  const cloudUpdate = selectBestCloudUpdateCandidate(
    '1.1.2',
    [parsedCloud!, { version: '1.1.3', source: 'portal', notes: 'Portal cloud notes' }],
    true,
    '/opt/phxserv-cloud'
  )
  assert.equal(cloudUpdate.current, '1.1.2')
  assert.equal(cloudUpdate.online, '1.1.3')
  assert.ok(cloudUpdate.check > 0)
  assert.equal(cloudUpdate.source, 'portal')
  assert.equal(cloudUpdate.installed, true)

  const pickedRelease = pickLatestGitHubAppRelease([
    { tag_name: 'v1.3.6-retro-20260401', draft: false, prerelease: false, body: 'Retro release' },
    { tag_name: 'phxserv-cloud-v1.1.3', draft: false, prerelease: false, body: 'Cloud release' },
    { tag_name: 'v2.4.0-beta.1', draft: false, prerelease: true, body: 'Beta release' },
    { tag_name: 'v2.3.9', draft: false, prerelease: false, body: 'Stable release' },
    { tag_name: 'v2.5.0', draft: true, prerelease: false, body: 'Draft release' }
  ])
  assert.equal(pickedRelease?.tag_name, 'v2.3.9')

  const parsedAppRss = parseLatestAppFromRss(
    [
      '<feed>',
      '  <entry>',
      '    <title>phxserv-cloud-v1.1.3</title>',
      '    <link href="https://github.com/kangpcode/phoenixserv/releases/tag/phxserv-cloud-v1.1.3" />',
      '    <content>Cloud panel update</content>',
      '  </entry>',
      '  <entry>',
      '    <title>PhoeniXServ v2.3.8</title>',
      '    <link href="https://github.com/kangpcode/phoenixserv/releases/tag/v2.3.8" />',
      '    <content>Stable desktop update</content>',
      '  </entry>',
      '  <entry>',
      '    <title>v1.3.6-retro-20260401</title>',
      '    <link href="https://github.com/kangpcode/phoenixserv/releases/tag/v1.3.6-retro-20260401" />',
      '    <content>Retro tag</content>',
      '  </entry>',
      '</feed>'
    ].join('\n')
  )
  assert.ok(parsedAppRss)
  assert.equal(parsedAppRss.version, '2.3.8')
  assert.equal(parsedAppRss.source, 'feed')

  console.log('app-update-test: all assertions passed')
}

main()
