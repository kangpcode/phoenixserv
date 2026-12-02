export interface ChangelogEntry {
  version: string
  date: string
  title: string
  summary: string
  changes: string[]
  component?: 'app' | 'cloud'
}

export const changelog: ChangelogEntry[] = [
  {
    version: '1.1.2',
    date: '2026-12-02',
    title: 'PhoeniXServ Cloud Panel 1.1.2 — One-Shot Install, Native Licensing & Manual Payment',
    component: 'cloud',
    summary:
      'The phxserv-cloud panel is versioned independently from the desktop app. 1.1.2 ships one-shot curl install & update, native licensing docs, and a manual payment flow (rekening / e-wallet / QRIS statis) verified by the portal admin.',
    changes: [
      'One-shot install: curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/install.sh | bash.',
      'One-shot update: curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/update.sh | bash.',
      'Native licensing docs at https://kangpcode.github.io/phoenixserv/docs/license/ (no external FlyEnv references).',
      'Manual payments: portal shows static bank/e-wallet/QRIS info; users submit proof from the app or cloud panel; the portal admin verifies and applies the license.',
      'Independent cloud version 1.1.2, separate from desktop app 2.3.5.'
    ]
  },
  {
    version: '2.3.5',
    date: '2026-12-02',
    title: 'PhoeniXServ 2.3.5 — Dual-Endpoint API, Native Licensing & Cloud 1.1.2',
    component: 'app',
    summary:
      'App 2.3.5 supports two API endpoints (portal-phxserv.vercel.app + api-phxserv.pcode.my.id fallback), fully native licensing docs, and ships alongside the separately versioned phxserv-cloud 1.1.2 with one-shot curl install & update.',
    changes: [
      'Dual-endpoint API support: primary https://portal-phxserv.vercel.app with automatic fallback to https://api-phxserv.pcode.my.id.',
      'Removed all external license references; licensing is native at https://kangpcode.github.io/phoenixserv/docs/license/.',
      'Portal now lists app version 2.3.5 and cloud version 1.1.2 separately, plus free (Community) and paid (Pro/Enterprise) license plans with no payment on the portal.',
      'phxserv-cloud 1.1.2 adds one-shot curl install and update scripts; all transactions stay inside the app and cloud.',
      'Independent versioning: desktop app 2.3.5, phxserv-cloud 1.1.2.'
    ]
  },
  {
    version: '2.1.0',
    date: '2026-12-02',
    title: 'PhoeniXServ 2.1.0 — Auto-Update Popup & Cloud Panel Integration',
    summary:
      'Multi-source auto-update engine with upgrade popup notifications, centralized Portal Cloud Node & Plugin Marketplace management, and full 2.1.0 multi-platform builds.',
    changes: [
      'Multi-source version update checker (GitHub Releases + internal API Portal) with platform asset resolution (.deb, .rpm, .exe, .dmg).',
      'Interactive upgrade popup notification when an older installed version detects a newer PhoeniXServ release.',
      'Portal Cloud Nodes & aaPanel-style Plugin Catalog APIs integrated for standalone phxserv-cloud hosting clusters.',
      'Updated app metadata, installer scripts, documentation, and changelogs cleanly in sequence to v2.1.0.'
    ]
  },
  {
    version: '2.0.0',
    date: '2026-12-02',
    title: 'PhoeniXServ 2.0.0 — Centralized Internal API Portal & Multi-Platform CI',
    summary:
      'Replaces upstream api.one-env.com with PhoeniXServ own centralized Portal (api-phxserv.pcode.my.id) and overhauled Linux, Windows, and macOS release workflows.',
    changes: [
      'Login-gated Portal Admin Dashboard for API keys, runtime catalogs (Caddy, Apache, Nginx, PHP, MySQL, Redis, Go, Python), AI prompts, and licenses.',
      'Multi-platform GitHub Actions workflows for Linux (.deb, .rpm, .AppImage), Windows (.exe installer & portable), and macOS (.dmg & .zip).',
      'Synchronized domain configuration to https://api-phxserv.pcode.my.id across desktop app and Portal.'
    ]
  },
  {
    version: '1.3.6',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.6 — final rebrand pass',
    summary:
      'Remaining upstream strings and file names are replaced, legacy FlyEnv artwork is removed, and the installer works from a clean checkout.',
    changes: [
      'Replaced the last user-facing FlyEnv strings in MCP titles, host remarks, helper errors and Windows shell integration messages.',
      'Renamed the MCP bridge, shell helper scripts, auto-start scripts and helper components to phoenixserv-*.',
      'Renamed fork documentation, skills and task files that still carried the upstream name.',
      'Removed the legacy FlyEnv marketing images that were no longer referenced.',
      'Regenerated the application icon set (16–1024 px, @2x variants, multi-size .ico, favicon).',
      'Installation script: architecture checks, dependency fallback, dry-run, uninstall and purge modes.'
    ]
  },
  {
    version: '1.3.5',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.5 — dashboard and release feeds',
    summary:
      'Adds a status dashboard to the website and publishes the changelog as an RSS feed.',
    changes: [
      'New /dashboard/ page with current version, download targets, feed status and quick links.',
      'Changelog page rendered from one data source and exposed at /rss.xml.',
      'Footer and navigation links to the dashboard, feeds and llms.txt.'
    ]
  },
  {
    version: '1.3.4',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.4 — SEO hardening',
    summary: 'Stronger metadata and machine-readable discovery for the website.',
    changes: [
      'Canonical URLs, Open Graph and Twitter cards with a generated 1200×630 image.',
      'JSON-LD for SoftwareApplication, WebSite, BreadcrumbList and FAQPage.',
      'sitemap.xml alias for the generated sitemap index, plus robots.txt and web manifest.',
      'Fixed the page title template so the product name is not duplicated.'
    ]
  },
  {
    version: '1.3.3',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.3 — documentation site',
    summary: 'Astro documentation site with a landing page and GitHub Pages deployment.',
    changes: [
      'Landing page with feature matrix, interface gallery, license summary, creator section and FAQ.',
      'Documentation: overview, getting started, installation, features, license and FAQ.',
      'llms.txt for AI assistants and a GitHub Actions workflow that deploys to Pages.'
    ]
  },
  {
    version: '1.3.2',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.2 — About and installer',
    summary: 'A rebuilt About screen, a real installer script and a corrected icon set.',
    changes: [
      'About page redesigned with the product icon, tagline, version badge and direct links.',
      'Added scripts/install.sh with install, uninstall, purge and dry-run modes.',
      'Corrected the @2x icon sizes and added the 1024 px and 24/48/64 px variants.'
    ]
  },
  {
    version: '1.3.1',
    date: '2026-12-01',
    title: 'PhoeniXServ 1.3.1 — Creator page',
    summary: 'The app now documents its maintainer and license inside the interface.',
    changes: [
      'New Creator tab in Settings with maintainer, origin, repository and upstream credit.',
      'License tab now leads with the project BSD 3-Clause terms and a shortcut to LICENSE/NOTICE.',
      'LICENSE and NOTICE are shipped inside the application resources.'
    ]
  },
  {
    version: '1.3.0',
    date: '2026-12-01',
    title: 'PhoeniXServ 1.3.0 — independent licensing documents',
    summary: 'Self-contained license files and an update channel that cannot be replaced upstream.',
    changes: [
      'LICENSE rewritten as a standalone BSD 3-Clause document covering the fork and the retained upstream notice.',
      'NOTICE expanded with trademarks, service scope and support channels.',
      'Upstream auto-update feed disabled; update checks point at the PhoeniXServ repository.'
    ]
  },
  {
    version: '1.2.1',
    date: '2026-11-30',
    title: 'PhoeniXServ 1.2.1 — data migration',
    summary: 'Existing FlyEnv profiles can be moved to the PhoeniXServ data directory without loss.',
    changes: [
      'Documented migration to ~/.config/PhoenixServ, including absolute-path rewrites in generated configs.',
      'Verified host, vhost, runtime and project data during migration.',
      'Profile paths in user.json point at the new directory.'
    ]
  },
  {
    version: '1.2.0',
    date: '2026-11-30',
    title: 'PhoeniXServ 1.2.0 — Liquid Glass interface',
    summary: 'A new visual layer across the whole application.',
    changes: [
      'Added the Liquid Glass theme layer with light and dark tokens, ambient gradients and glass surfaces.',
      'Refined controls, dialogs, tabs and side panels for readability in long sessions.',
      'Imported the theme after the base styles so plugins inherit it.'
    ]
  },
  {
    version: '1.1.0',
    date: '2026-11-30',
    title: 'PhoeniXServ 1.1.0 — first fork release',
    summary: 'FlyEnv 4.21.1 rebranded as PhoeniXServ with new identity and versioning.',
    changes: [
      'Rebranded product, executable, package name, desktop entry, icons and all bundled locales.',
      'App identity: com.phoenixserv.app, package phoenixserv, version line restarted at 1.1.0.',
      'Internal identifiers kept stable so existing plugins, data and tooling continue to work.'
    ]
  }
]
