# PhoeniXServ Changelog

All notable releases of **PhoeniXServ** (forked from FlyEnv 4.21.1, maintained by `kangpcode`), listed in chronological release order from newest to oldest.

## Release Sequence Summary

| Sequence | Version | Date | Milestone | Source State |
| :--- | :--- | :--- | :--- | :--- |
| 13 | **2.3.5** | 2026-12-02 | Dual-Endpoint API, Native Licensing & Cloud 1.1.2 | Current `phoenixserv` tree |
| — | **cloud 1.1.2** | 2026-12-02 | Cloud Panel: One-Shot Install, Native Licensing & Manual Payment | Current `phxserv-cloud` tree (independent version line) |
| 12 | **2.1.0** | 2026-12-02 | Auto-Update Popup, Cloud Node Sync & Production Release | Current `phoenixserv` tree |
| 11 | **2.0.0** | 2026-12-02 | Centralized Internal API Portal (`api-phxserv.pcode.my.id`) & Multi-Platform CI | Reconstructed / pre-2.1.0 milestone |
| 10 | **1.3.6** | 2026-12-02 | Final Rebrand Pass, Icons & Installer | Tag `v1.3.6` (`7fba546e7`) |
| 9 | **1.3.5** | 2026-12-02 | Status Dashboard & RSS Feeds | Changelog / retro reconstruction |
| 8 | **1.3.4** | 2026-12-02 | SEO Hardening & Structured Metadata | Changelog / retro reconstruction |
| 7 | **1.3.3** | 2026-12-02 | Astro Documentation Site & GitHub Pages | Changelog / retro reconstruction |
| 6 | **1.3.2** | 2026-12-02 | About Screen, Linux Installer & Icon Variants | Changelog / retro reconstruction |
| 5 | **1.3.1** | 2026-12-01 | Creator Page & Bundled License Terms | Changelog / retro reconstruction |
| 4 | **1.3.0** | 2026-12-01 | Standalone License Documents & Update Channel Isolation | Changelog / retro reconstruction |
| 3 | **1.2.1** | 2026-11-30 | Data Migration from FlyEnv Profile | Changelog / retro reconstruction |
| 2 | **1.2.0** | 2026-11-30 | Liquid Glass Theme Layer | Changelog / retro reconstruction |
| 1 | **1.1.0** | 2026-11-30 | Initial PhoeniXServ Fork Release (from FlyEnv 4.21.1) | Commit `112bbf13f` |

---

## [2.3.5] — 2026-12-02

### PhoeniXServ 2.3.5 — Dual-Endpoint API, Native Licensing & Cloud 1.1.2

- **Dual-Endpoint API (`src/shared/InternalApi.ts`, `src/fork/module/App/index.ts`)**:
  - The desktop app now supports two API endpoints: primary `https://portal-phxserv.vercel.app` with automatic fallback to `https://api-phxserv.pcode.my.id`.
  - Update checks try each endpoint in order before falling back to GitHub Releases.
- **Native Licensing (`src/render/components/About`, `src/render/components/Setup`)**:
  - Removed all external FlyEnv license references (`flyenv.com/license.html`, `github.com/xpf0000/FlyEnv`); everything now points to `https://kangpcode.github.io/phoenixserv/docs/license/`.
  - Renamed internal `flyenv-*` storage keys to `phoenixserv-*`.
- **Portal (`portal/`)**:
  - Shows app version `2.3.5` and cloud version `1.1.2` separately (independent versioning).
  - Added free (Community) and paid (Pro/Enterprise) license plans; the portal takes no payments — all transactions happen inside the app and phxserv-cloud, keeping the portal safe from Vercel suspension/bans.
- **phxserv-cloud 1.1.2 (`phxserv-cloud/`)**:
  - Added one-shot `curl` install and update scripts; bumped panel version to `1.1.2`.
- **Packaging & Docs**:
  - Updated application version to `2.3.5` across `package.json`, `configs/electron-builder*.ts`, `README.md`, `portal/`, `website/`, and multi-platform CI workflows.

---

## [cloud 1.1.2] — 2026-12-02

### PhoeniXServ Cloud Panel 1.1.2 — One-Shot Install, Native Licensing & Manual Payment

The Cloud Panel is versioned independently from the desktop app (current panel line `1.1.2`, app line `2.3.5`).

- **One-Shot Install & Update (`phxserv-cloud/scripts/`)**:
  - Install: `curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/install.sh | bash`.
  - Update: `curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/update.sh | bash`.
- **Native Licensing**:
  - All license references point to `https://kangpcode.github.io/phoenixserv/docs/license/` (no external FlyEnv URLs).
- **Manual Payment Flow (`portal/`, `phxserv-cloud/`)**:
  - The portal only displays static bank / e-wallet / QRIS info — no payment gateway, keeping the portal safe from Vercel suspension.
  - Users submit payment proof from the app or cloud panel (`/api/app/payment_request`, `/api/cloud/payment_request`); the portal admin reviews the proof and applies the license (`/api/admin/payment-submissions/:id/decision`).
  - The changelog now tracks the cloud panel version separately from the app version.

---

## [2.1.0] — 2026-12-02

### PhoeniXServ 2.1.0 — Auto-Update Popup, Cloud Node Sync & Production Release

- **Multi-Source Auto-Update & Upgrade Popup (`src/fork/module/App/index.ts`, `src/render/components/Setup/About`)**:
  - Added version update checker comparing installed app version against both GitHub Releases and the internal API Portal (`/api/app/check_update`).
  - Added interactive upgrade notification modal/popup prompting users running older builds to upgrade to the latest release with direct OS/architecture installer download links (`.deb`, `.rpm`, `.AppImage`, `.exe`, `.dmg`).
- **Centralized Portal Cloud Ecosystem (`portal/`)**:
  - Added Cloud Node registration, live heartbeat tracking (`/api/cloud/register`, `/api/cloud/heartbeat`), Cloud License entitlement verification (`/api/cloud/license/verify`), and Cloud Plugin Marketplace catalog (`/api/cloud/plugins`).
  - Integrated ecosystem support for the standalone `phxserv-cloud` monolith modular Cloud Hosting Panel (cPanel + WHMCS + aaPanel + PhoeniXServ).
- **Packaging & Docs**:
  - Updated application version to `2.1.0` across `package.json`, `configs/electron-builder*.ts`, `README.md`, `portal/`, `website/`, and multi-platform CI workflows.

---

## [2.0.0] — 2026-12-02

### PhoeniXServ 2.0.0 — Centralized API Portal & Multi-Platform Releases

- **Internal API Portal Migration (`https://api-phxserv.pcode.my.id`)**:
  - Replaced legacy `api.one-env.com` endpoints with PhoeniXServ's own centralized Vercel-compatible API & login-protected Admin Dashboard.
  - Added centralized management for internal API keys, software catalogs (Caddy, Apache, Nginx, PHP, MySQL, MariaDB, PostgreSQL, Redis, Python, Go, Ollama), AI prompts/languages, telemetry, and device license requests.
- **Multi-Platform Release Automation (`.github/workflows/release.yml`, `retro-release.yml`)**:
  - Overhauled GitHub Actions matrix to build Linux (`deb`, `rpm`, `AppImage` x64/arm64), Windows (`exe` installer & portable), and macOS (`dmg` & `zip` Apple Silicon/Intel).
  - Updated GitHub Pages deployment workflow for `/phoenixserv`.

---

## [1.3.6] — 2026-12-02

### PhoeniXServ 1.3.6 — Final Rebrand Pass

- Replaced the last user-facing FlyEnv strings in MCP titles, host remarks, helper errors and Windows shell integration messages.
- Renamed the MCP bridge, shell helper scripts, auto-start scripts and helper components to `phoenixserv-*`.
- Renamed fork documentation, skills and task files that still carried the upstream name.
- Removed unreferenced legacy FlyEnv marketing images and regenerated the icon set (`16–1024 px`, `@2x` variants, multi-size `.ico`, favicon).
- Added architecture checks, dependency fallback, dry-run, uninstall and purge modes in `scripts/install.sh`.

---

## [1.3.5] — 2026-12-02

### PhoeniXServ 1.3.5 — Dashboard & Release Feeds

- Added `/dashboard/` status page to the website with current version, download targets, feed status and quick links.
- Rendered the changelog from a single data source and exposed `/rss.xml`.
- Added footer and navigation links to the dashboard, feeds and `llms.txt`.

---

## [1.3.4] — 2026-12-02

### PhoeniXServ 1.3.4 — SEO Hardening

- Canonical URLs, Open Graph and Twitter cards with a generated `1200×630` image.
- JSON-LD for `SoftwareApplication`, `WebSite`, `BreadcrumbList` and `FAQPage`.
- `sitemap.xml` alias, `robots.txt` and web manifest; fixed page title template duplication.

---

## [1.3.3] — 2026-12-02

### PhoeniXServ 1.3.3 — Documentation Site

- Astro documentation site with landing page, feature matrix, interface gallery, license summary, creator section and FAQ.
- Documentation covering Overview, Getting Started, Installation, Features, License and FAQ.
- Added `llms.txt` and GitHub Pages deployment workflow.

---

## [1.3.2] — 2026-12-02

### PhoeniXServ 1.3.2 — About & Installer

- Redesigned About screen with product icon, tagline, version badge and direct links.
- Added `scripts/install.sh` with install, uninstall, purge and dry-run modes.
- Corrected `@2x` icon sizes and added `1024 px` and `24/48/64 px` variants.

---

## [1.3.1] — 2026-12-01

### PhoeniXServ 1.3.1 — Creator Page

- Added Creator tab in Settings documenting maintainer, origin, repository and upstream credit.
- Updated License tab with standalone BSD 3-Clause terms and shortcuts to `LICENSE`/`NOTICE` shipped inside app resources.

---

## [1.3.0] — 2026-12-01

### PhoeniXServ 1.3.0 — Independent Licensing Documents

- Rewrote `LICENSE` as a standalone BSD 3-Clause document covering the fork alongside retained upstream copyright notice.
- Expanded `NOTICE` with trademarks, service scope and support channels.
- Disabled upstream auto-update feed so FlyEnv releases never overwrite PhoeniXServ builds.

---

## [1.2.1] — 2026-11-30

### PhoeniXServ 1.2.1 — Data Migration

- Documented profile migration to `~/.config/PhoenixServ`, including path rewrites in generated configs.
- Verified host, vhost, runtime and project data during migration.

---

## [1.2.0] — 2026-11-30

### PhoeniXServ 1.2.0 — Liquid Glass Interface

- Added Liquid Glass theme layer (`src/render/style/liquid-glass.scss`) with light and dark tokens, ambient gradients and glass surfaces.
- Refined controls, dialogs, tabs and side panels for readability in long sessions.

---

## [1.1.0] — 2026-11-30

### PhoeniXServ 1.1.0 — First Fork Release

- Rebranded upstream FlyEnv 4.21.1 into PhoeniXServ (`com.phoenixserv.app`, package `phoenixserv`, restarted versioning at `1.1.0`).
- Kept internal identifiers stable so existing plugins, configurations and tooling remain compatible.

