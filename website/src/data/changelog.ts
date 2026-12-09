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
    version: '2.5.7',
    date: '2026-12-09',
    title: 'PhoeniXServ 2.5.7 — PostgreSQL Auto-Port Fallback & Active Port Indicator',
    component: 'app',
    summary:
      'Prevents PostgreSQL startup failures when port 5432 is already in use by system PostgreSQL or another process by automatically switching postgresql.conf to the next free loopback port and displaying the active port in the PostgreSQL UI.',
    changes: [
      'Checks IPv4 and IPv6 loopback availability before launching PostgreSQL, reassigning postgresql.conf to the next free port (e.g. 5433) when 5432 is occupied and clearing stale unowned postmaster.pid locks.',
      'Fixes AppModuleSetup("postgresql") in PostgreSql/Index.vue and displays the live Port badge next to the data directory.'
    ]
  },
  {
    version: '2.5.6',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.6 — Complete Add-Site Fork & UI '.length' Crash Fix",
    component: 'app',
    summary:
      "Fixes the exact root cause of TypeError: Cannot read properties of undefined (reading 'length') inside buildSiteHostnames/hostAlias during Add Site (updateAutoSSL with empty prior host), plus extra lazy-modal and payment-list guards.",
    changes: [
      'Guards buildSiteHostnames, defaultSSLProviderForHost, normalizeHostLabel, hostAlias, updateAutoSSL, and Nginx/Apache template builders against missing/undefined host or old fields.',
      'Awaits lazy component imports in ListTable and VhostTmpl and guards payment plans/accounts arrays on the License screen.'
    ]
  },
  {
    version: '2.5.5',
    date: '2026-12-09',
    title: 'PhoeniXServ 2.5.5 — Add-Site Crash Fix & License Enforcement Sync',
    component: 'app',
    summary:
      "Resolves TypeError: Cannot read properties of undefined (reading 'length') during Add Site and synchronizes license activation immediately across Main, Fork workers, and Renderer.",
    changes: [
      'Awaits Edit.vue chunk loading cleanly and guards reverseProxy, ssl, name, root, filePaths, and host list sorting against undefined values.',
      'Broadcasts global.Server.Licenses immediately to active fork workers and renderer on activation or settings save while enforcing the 3-site free tier and unlimited Portal/RSA licenses.'
    ]
  },
  {
    version: '2.5.4',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.4 — SSL SAN/Port Diagnostics & 1-Click 80/443 Binding",
    component: 'app',
    summary:
      "Prevents multi-vhost :443 vs :8443 SSL mismatches by showing verified SAN domains and active HTTPS URLs on every MkCert card, adding a 1-click Use Port 80/443 fix, and defaulting single running web servers (Apache/Caddy/FrankenPHP) to 80/443 on new sites.",
    changes: [
      'MkCert Certificates card displays inspected SAN domains, exact active HTTPS URL, non-443 port warning, and 1-click Use Port 80/443 binding.',
      'New sites created when a single non-Nginx web server is running default cleanly to 80/443 instead of 8080/8443, and reloadWebServer now reloads FrankenPHP alongside Nginx/Apache/Caddy.'
    ]
  },
  {
    version: '2.5.3',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.3 — Zero-Error MkCert Page Issuance & Complete Browser NSS Trust",
    component: 'app',
    summary:
      "Routes direct Issue Let's Encrypt actions on the MkCert page cleanly to mkcert for local domains and expands startup & browser NSS trust to cover all Chromium, Snap, Flatpak and Firefox databases.",
    changes: [
      "MkCert.issueLetsEncrypt now automatically delegates .local, .test, and .localhost domains to mkcert without throwing public HTTP-01 validation errors.",
      "trustRootCAAtStartup and nssDatabases trust mkcert rootCA.pem across all Chromium, Snap Chromium, Flatpak, and Firefox profiles."
    ]
  },
  {
    version: '2.5.2',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.2 — Perfected MkCert Page (Let's Encrypt Default) & Add-Site SSL Sync",
    component: 'app',
    summary:
      "The MkCert & SSL module now opens directly on Certificates & SSL with a persistent Default SSL Settings panel defaulting to Let's Encrypt, synced across PHP/Web and Tomcat Add Site flows.",
    changes: [
      'MkCert module opens directly on Certificates & SSL alongside Setup & CA and Version Manager, exposing Default SSL Provider (Let\'s Encrypt default), Default ACME Email, and Staging mode.',
      'Add Site & Tomcat Edit inherit MkCertStore defaults, preserve all SSL/ACME fields across edits, and keep the editor open on issuance errors instead of closing silently.'
    ]
  },
  {
    version: '2.5.1',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.1 — Smart Local-Domain mkcert Routing & Auto-Bootstrap",
    component: 'app',
    summary:
      "Local development domains (.local, .test, .localhost) now automatically select and route to mkcert—with automatic mkcert v1.4.4 binary download & Chrome/Firefox NSS browser trust—while public domains continue defaulting to genuine ACMEv2 Let's Encrypt.",
    changes: [
      'Added shared domain classification so .local, .test, and .localhost hosts auto-select mkcert in Host & Tomcat editors and route cleanly in makeAutoSSL without failing on public HTTP-01 validation.',
      'Added automatic official mkcert v1.4.4 binary bootstrap when mkcert is missing on the machine, plus non-TTY Linux sudo resilience during CA initialization.'
    ]
  },
  {
    version: '2.5.0',
    date: '2026-12-09',
    title: "PhoeniXServ 2.5.0 — Genuine Let's Encrypt Default SSL, Perfected mkcert & X.509 Inspector",
    component: 'app',
    summary:
      "Automatic SSL now defaults to genuine ACMEv2 Let's Encrypt certificates for public domains and perfected mkcert local CAs for .test/.localhost sites, with full X.509 issuer verification and never falling back to fake self-signed certs.",
    changes: [
      "Added full RFC-8555 ACMEv2 client (ECDSA P-256 JWK, HTTP-01 webroot + ephemeral :80 responder, pure-DER PKCS#10 CSR, Production & Staging) issuing verified fullchain.pem & privkey.pem certificates.",
      'Strict domain validation rejects .test/.localhost/.local/wildcard domains when Let\'s Encrypt is selected and guides users to mkcert without substituting PhoeniXServ-Root-CA.crt.',
      'Upgraded mkcert module with backend installCA, issueHostCert, checkBin, issueLetsEncrypt, inspectHostCerts, and automatic Chrome/Firefox NSS browser trust import.',
      'Redesigned Site SSL controls (Host/Edit.vue & Tomcat) and MkCert Certificates view with real X.509 issuer badges, expiry countdowns, and one-click certificate issuance.',
      'Aligned phxserv-cloud executor with X.509 inspection plus systemd certbot & mkcert issuance.'
    ]
  },
  {
    version: '2.4.1',
    date: '2026-12-07',
    title: 'PhoeniXServ 2.4.1 — Global Webserver Port Settings & Portal Nginx Prebuilt Catalog',
    component: 'app',
    summary:
      'Adds global webserver port preferences across Settings, UI site creation, MCP tools and AI tasks, plus prebuilt standalone Nginx binary resolution in the Portal.',
    changes: [
      'Global webserver port coexistence defaults configurable in Settings → Web Server Ports.',
      'Prebuilt standalone Nginx binary URLs and automated upstream version sync in the Portal.'
    ]
  },
  {
    version: '2.4.0',
    date: '2026-12-07',
    title: 'PhoeniXServ 2.4.0 — Multi-Webserver Runtime & One-Click Nginx Binaries',
    component: 'app',
    summary:
      'Enables Nginx, Apache, Caddy and FrankenPHP to run concurrently with distinct default ports and one-click prebuilt Nginx binaries on Linux, macOS and Windows.',
    changes: [
      'Prebuilt Nginx binary installer for Linux x64/arm64, macOS arm64/x64, and Windows x64.',
      'Coexistence default ports: Nginx 80/443, Apache 8080/8443, Caddy 8081/8444, FrankenPHP 8082/8445.',
      'Cleaned deprecated PHP 8.4 session.sid_* ini directives.'
    ]
  },
  {
    version: '2.3.10',
    date: '2026-12-07',
    title: 'PhoeniXServ 2.3.10 — Browser Certificate Trust (NSS) & Bundled certutil',
    component: 'app',
    summary:
      'Chrome, Chromium, Edge and Firefox now trust the local PhoeniXServ root CA, so local HTTPS sites stop failing with net::ERR_CERT_AUTHORITY_INVALID; certutil ships with the app instead of relying on libnss3-tools.',
    changes: [
      'The PhoeniXServ-Root-CA is imported into every browser NSS database (Chromium shared database, Flatpak app databases, Firefox, Snap and Flatpak profiles) with C,, trust, which is what Chrome/Chromium/Edge on Linux and Firefox on Linux/macOS actually read.',
      'The import runs automatically on application start, so existing installs are repaired without editing a site; an up-to-date entry is skipped and a regenerated CA replaces the stale one.',
      'Mozilla NSS certutil (x64 and arm64) is bundled in static/bin and copied to the data directory on first use; a system certutil is still preferred when installed.',
      'Site certificates now include extendedKeyUsage=serverAuth and subjectKeyIdentifier=hash so strict validators accept them for TLS server authentication.',
      'Windows installers can be Authenticode-signed through SignPath and macOS builds signed and notarized with a Developer ID certificate; builds stay unsigned by default when the credentials are not configured.'
    ]
  },
  {
    version: '2.3.9',
    date: '2026-12-07',
    title: 'PhoeniXServ 2.3.9 — License Decryption Fix & First Complete Multi-Platform Release',
    component: 'app',
    summary:
      'Fixes the RSA license decryption crash in the Host, Image and Ollama modules, repairs the release pipeline so binaries are actually published, and ships every platform artifact in one release.',
    changes: [
      'License import no longer crashes with error:04000070:RSA routines:OPENSSL_internal:DATA_LEN_NOT_EQUAL_TO_MOD_LEN; Host, Image and Ollama now decrypt through the shared safe helper in src/shared/license.ts and treat an unusable key as “no license” instead of throwing.',
      'Removed the duplicate RSA key helper from the three fork modules; PHX-LIC- codes keep validating against the portal.',
      'Release workflow fixed: the stale yarn.lock made every job fail at yarn install --frozen-lockfile, and the unused rpm@0.0.0 dependency (engine node ~0.4.12) was dropped.',
      'First release with the full artifact set: .deb / .rpm / AppImage for Linux x64 & arm64, Setup & Portable .exe for Windows x64, .dmg & .zip for macOS arm64 & x64, plus SHA256SUMS.txt.',
      'Release workflow can now sign Windows installers through SignPath and sign + notarize macOS builds with a Developer ID certificate and notarytool; unsigned builds remain the default when credentials are not configured.'
    ]
  },
  {
    version: '1.1.3',
    date: '2026-12-03',
    title: 'PhoeniXServ Cloud Panel 1.1.3 — Release Sync, Roadmap & Changelog',
    component: 'cloud',
    summary:
      'The phxserv-cloud panel keeps its own version line. 1.1.3 syncs the update checker with the portal and GitHub releases, and publishes the shared roadmap next to the changelog.',
    changes: [
      'Panel version bumped to 1.1.3; update checks compare against phxserv-cloud-v1.1.3.',
      'Portal seed releases and admin defaults advertise cloud 1.1.3 and app 2.3.6.',
      'Shared roadmap published at /roadmap/ and in ROADMAP.md for both version lines.',
      'No license or payment schema changes; existing installs update in place.',
      'Independent cloud version 1.1.3, separate from desktop app 2.3.6.'
    ]
  },
  {
    version: '2.3.6',
    date: '2026-12-03',
    title: 'PhoeniXServ 2.3.6 — Linux Blank-Window Fix, OAuth Defaults & Public Roadmap',
    component: 'app',
    summary:
      'Fixes blank windows on Linux by disabling GPU compositing and hardware acceleration, hardens window re-creation and storage parsing, refreshes GitHub OAuth defaults, and adds a public roadmap alongside the changelog.',
    changes: [
      'Linux: GPU compositing and hardware acceleration are disabled to prevent blank/white windows on hybrid-GPU and high-DPI desktops.',
      'Reopening the main window resets renderer readiness and clears stale window references before rendering.',
      'Storage reads no longer throw on empty or expired cache entries; Podman and Startup Groups handle missing values safely.',
      'Updated the default GitHub OAuth client ID and added a GitHub App manifest with an automated creation script.',
      'New public roadmap at /roadmap/ plus ROADMAP.md; version bumped to 2.3.6 across app, portal and website.'
    ]
  },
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
      'Native licensing docs at https://kangpcode.github.io/phoenixserv/docs/license/.',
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
    title: 'PhoeniXServ 1.3.6 — final branding pass',
    summary:
      'All user-facing strings, icons, and scripts are unified under PhoeniXServ, and the installer works from a clean checkout.',
    changes: [
      'Unified user-facing strings in MCP titles, host remarks, helper errors and Windows shell integration messages.',
      'Renamed the MCP bridge, shell helper scripts, auto-start scripts and helper components to phoenixserv-*.',
      'Renamed documentation, skills and task files to phoenixserv-*.',
      'Cleaned up unreferenced marketing assets.',
      'Regenerated the application icon set (16–1024 px, @2x variants, multi-size .ico, favicon).',
      'Installation script: architecture checks, dependency fallback, dry-run, uninstall and purge modes.'
    ]
  },
  {
    version: '1.3.5',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.3.5 — dashboard and release feeds',
    summary: 'Adds a status dashboard to the website and publishes the changelog as an RSS feed.',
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
    title: 'PhoeniXServ 1.2.1 — native profile storage',
    summary:
      'PhoeniXServ stores profiles, configs, and runtime paths natively under ~/.config/PhoenixServ.',
    changes: [
      'Documented the native ~/.config/PhoenixServ directory layout and config path resolution.',
      'Verified host, vhost, runtime and project data persistence across upgrades.',
      'Profile paths in user.json resolve directly to the native directory.'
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
    title: 'PhoeniXServ 1.1.0 — initial release',
    summary: 'Initial release of PhoeniXServ with native identity, icons, and versioning.',
    changes: [
      'Established product, executable, package name, desktop entry, icons and all bundled locales for PhoeniXServ.',
      'App identity: com.phoenixserv.app, package phoenixserv, version line starting at 1.1.0.',
      'Preserved stable internal plugin and configuration interfaces.'
    ]
  }
]
