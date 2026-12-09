# PhoeniXServ Changelog

All notable releases of **PhoeniXServ** (maintained by `kangpcode`), listed in chronological release order from newest to oldest.

## Release Sequence Summary

| Sequence | Version | Date | Milestone | Source State |
| :-- | :-- | :-- | :-- | :-- |
| 26 | **2.5.7** | 2026-12-09 | PostgreSQL Auto-Port Fallback (`5432` Conflict) & Active Port Indicator | Tag `v2.5.7` |
| 25 | **2.5.6** | 2026-12-09 | Fix `buildSiteHostnames` & `hostAlias` `.length` Crash in Add Site Fork | Tag `v2.5.6` |
| 24 | **2.5.5** | 2026-12-09 | Add-Site Undefined `.length` Fixes & Real-Time License Enforcement Sync | Tag `v2.5.5` |
| 23 | **2.5.4** | 2026-12-09 | SSL SAN/Port Diagnostics, 1-Click 80/443 Binding & Single-Server Defaults | Tag `v2.5.4` |
| 22 | **2.5.3** | 2026-12-09 | Full MkCert UI Routing (`issueLetsEncrypt`) & Expanded NSS/Startup Trust | Tag `v2.5.3` |
| 21 | **2.5.2** | 2026-12-09 | Perfected MkCert Page (`Let's Encrypt` Default) & Add-Site SSL Sync | Tag `v2.5.2` |
| 20 | **2.5.1** | 2026-12-09 | Smart Local `.local`/`.test` -> `mkcert` Auto-Routing & Auto-Download | Tag `v2.5.1` |
| 19 | **2.5.0** | 2026-12-09 | Default Let's Encrypt ACMEv2 SSL, Perfected mkcert & X.509 Inspector | Tag `v2.5.0` |
| 18 | **2.4.1** | 2026-12-07 | Global Webserver Port Settings & Portal Nginx Prebuilt Catalog | Tag `v2.4.1` |
| 17 | **2.4.0** | 2026-12-07 | Multi-Webserver Runtime & One-Click Nginx Binaries | Tag `v2.4.0` |
| 16 | **2.3.10** | 2026-12-07 | Browser Certificate Trust (NSS) & Bundled `certutil` | Tag `v2.3.10` |
| 15 | **2.3.9** | 2026-12-07 | License Decryption Fix & First Complete Multi-Platform Release | Tag `v2.3.9` (`db6e6a671`) |
| 14 | **2.3.6** | 2026-12-03 | Linux Blank-Window Fix, OAuth Defaults & Public Roadmap | Current `phoenixserv` tree |
| — | **cloud 1.1.3** | 2026-12-03 | Cloud Panel: Release Sync, Roadmap & Changelog | Current `phxserv-cloud` tree (independent version line) |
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
| 3 | **1.2.1** | 2026-11-30 | Native Profile & Storage Layout | Changelog / retro reconstruction |
| 2 | **1.2.0** | 2026-11-30 | Liquid Glass Theme Layer | Changelog / retro reconstruction |
| 1 | **1.1.0** | 2026-11-30 | Initial PhoeniXServ Release | Commit `112bbf13f` |

---

## [2.5.7] — 2026-12-09

### PhoeniXServ 2.5.7 — PostgreSQL Port Conflict Resolution & UI Sync

- **Automatic PostgreSQL Port Conflict Recovery (`src/fork/module/Postgresql/index.ts`, `pgAdmin.ts`)**:
  - Probes both `127.0.0.1` and `::1` before launching PostgreSQL; when port `5432` (or another configured port) is occupied by an existing postmaster/system PostgreSQL service, automatically selects the next available loopback port (e.g. `5433`), updates `postgresql.conf`, logs the port switch cleanly, and cleans stale unowned `postmaster.pid` lock files.
- **PostgreSQL Module Tab & Active Port UI (`src/render/components/PostgreSql/Index.vue`)**:
  - Fixed `AppModuleSetup('postgresql')` (previously bound to `'nginx'`) and displays the active/configured PostgreSQL `Port` badge beside the Data Directory toolbar so reassigned ports remain immediately visible.

## [2.5.6] — 2026-12-09

### PhoeniXServ 2.5.6 — Complete Add-Site Fork & UI `.length` Crash Fix

- **Fixed Root Cause of `TypeError: Cannot read properties of undefined (reading 'length')` During Add Site (`src/shared/siteRuntime.ts`, `src/fork/Fn.ts`, `src/fork/module/Host/Host.ts`)**:
  - Adding a new site passes `old = {}` into `updateAutoSSL(host, old)` -> `defaultSSLProviderForHost(old)` -> `buildSiteHostnames(old)`, where `old.name` was `undefined` and `.filter((item) => item.length > 0)` threw inside the Host fork process.
  - Guarded `buildSiteHostnames`, `defaultSSLProviderForHost`, `normalizeHostLabel`, `hostAlias`, `updateAutoSSL`, `Nginx/Host.ts`, and `Apache/Host.ts` cleanly against partial or empty `host`/`old` objects.
- **Additional Renderer Safety Guards (`Host/ListTable.vue`, `Host/VhostTmpl/index.vue`, `Host/Edit/rewrite.ts`, `Setup/Licenses/index.vue`)**:
  - Awaited lazy chunk loaders before opening Edit/Log/Config/Link/Sort/VhostTemplate drawers and added `Array.isArray` guards for license payment plans/accounts and custom Nginx rewrite reads.

## [2.5.5] — 2026-12-09

### PhoeniXServ 2.5.5 — Add-Site Crash Fix & License Enforcement Sync

- **Fixed `TypeError: Cannot read properties of undefined (reading 'length')` on Add Site (`Host/Index.vue`, `Host/Edit.vue`, `Host/ListTable.vue`, `Host/Tomcat/*`, `Host/Edit/rewrite.ts`, `Host/Edit/nginxRewrite.vue`)**:
  - Awaited dynamic `Edit.vue` chunk loading before opening the Add Site / Create Project drawer (`loadPhpEditVM`) so fast clicks never pass `undefined`.
  - Normalized `reverseProxy`, `ssl`, `nginx`, `name`, `root`, `filePaths`, `hosts`, `rewrites`, and `fetchHostList()` arrays/strings across PHP, Tomcat, Apache, and Host fork flows.
- **Instant Multi-Process License Synchronization & Gating (`IPCHandler.ts`, `Application.ts`, `shared/license.ts`, `Host/index.ts`)**:
  - Broadcasts `global.Server` to all active fork workers and updates `window.Server` immediately on `APP-Licenses-Code` and `application:save-preference` changes, preventing stale fork license state after activation and avoiding duplicate `licensesInit` feedback loops.
  - Enforces the 3-site free tier and unlimited Pro/Portal (`PHX-LIC-...` or RSA-UUID) licensing consistently across both Add Site UI and fork `handleHost` (including parked subdomains).

## [2.5.4] — 2026-12-09

### PhoeniXServ 2.5.4 — SSL SAN/Port Inspection, 1-Click `:80/:443` Fix & Single-Server Defaults

- **Eliminated Multi-VHost `:443` vs `:8443` Certificate Mismatches (`MkCert/Certs.vue`, `MkCertStore.ts`, `Host/Edit.vue`, `Service.ts`)**:
  - Displayed verified SAN domains and exact active HTTPS URLs (`https://<domain>:<port>`) on every certificate card in MkCert → Certificates.
  - Added a port warning badge and 1-click **Use Port 80/443** action whenever the running Apache/Caddy/FrankenPHP server listens on non-443 (`8443`/`8444`/`8445`) so sites stop falling back to another vhost's `:443` certificate in browsers.
  - When adding a new site with only Apache (or Caddy/FrankenPHP) running and no custom global port override, defaults the active web server to `80 / 443`, and includes FrankenPHP in `reloadWebServer`.

## [2.5.3] — 2026-12-09

### PhoeniXServ 2.5.3 — Zero-Error MkCert Page Issuance & Complete Browser NSS Trust

- **MkCert Page `Issue Let's Encrypt` Local Routing (`src/fork/module/MkCert/index.ts`, `MkCertStore.ts`)**:
  - Clicking **Issue Let's Encrypt** on the MkCert page for any `.local`/`.test`/`.localhost` host now seamlessly delegates to `issueHostCert` (`mkcert`) with `effectiveProvider: 'mkcert'`, eliminating the last HTTP-01 validation error path.
- **Expanded NSS & Startup CA Trust (`src/fork/module/Host/SSL.ts`)**:
  - `trustRootCAAtStartup` now trusts both `PhoeniXServ-Root-CA` and `mkcert`'s `rootCA.pem` on launch, and `nssDatabases` imports across all existing Chromium/XDG/Snap Chromium/Flatpak/Firefox NSS databases.

## [2.5.2] — 2026-12-09

### PhoeniXServ 2.5.2 — Perfected MkCert Page (`Let's Encrypt` Default) & Add-Site SSL Integration

- **MkCert Page Redesigned (`src/render/components/MkCert/Index.vue`, `Certs.vue`, `MkCertStore.ts`)**:
  - Opening the MkCert module now lands directly on **Certificates & SSL** (`Certs.vue`) instead of an empty daemon tab or Version Manager, alongside **Setup & CA** (`Setup.vue`) and **Version Manager**.
  - Added a persistent **Default SSL Settings** control card inside `Certs.vue` defaulting to **Let's Encrypt** (`defaultSSLProvider: 'letsencrypt'`, with default ACME Email & Staging mode persisted cleanly in `MkCertStore`).
- **Consistent Add-Site SSL Behavior (`Host/Edit.vue`, `Host/Tomcat/Edit.vue`, `Host/Tomcat/site.ts`)**:
  - Adding/editing sites inherits `MkCertStore.defaultSSLProvider` (`'letsencrypt'` default), keeps **Let's Encrypt** selected in UI while seamlessly routing `.local`/`.test`/`.localhost` to `mkcert` on save, keeps the drawer open on validation/issuance errors, and preserves `sslProvider`/`acmeEmail`/`acmeStaging` on Tomcat edits.

## [2.5.1] — 2026-12-09

### PhoeniXServ 2.5.1 — Smart Local-Domain `mkcert` Routing & Automatic `mkcert` Binary Bootstrap

- **Zero-error SSL for `.local`, `.test`, and `.localhost` domains (`src/shared/siteRuntime.ts`, `Host/SSL.ts`, `Host/Edit.vue`, `Host/Tomcat/Edit.vue`)**:
  - Added shared domain classification (`isLocalDevHostname`, `defaultSSLProviderForHost`) so local domains (e.g. `kelana.digitechuniversity.local`, `*.test`, `localhost`) automatically select `mkcert`, while public domains remain on genuine Let's Encrypt ACMEv2 (`sslProvider: 'letsencrypt'`).
  - Even if a site is saved with `'letsencrypt'` on a `.local`/`.test`/`.localhost` hostname, `makeAutoSSL` automatically routes it to `mkcert` and updates `host.sslProvider = 'mkcert'` cleanly instead of throwing a public HTTP-01 error.
- **Automatic `mkcert` binary & browser NSS bootstrap (`src/fork/module/MkCert/index.ts`, `MkCert/Certs.vue`)**:
  - Automatically downloads official `mkcert v1.4.4` into the app data directory if missing on the system, gracefully handles non-TTY `sudo` exit during `mkcert -install` on Linux desktops, and trusts `rootCA.pem` directly into Chrome/Chromium/Firefox NSS databases.

## [2.5.0] — 2026-12-09

### PhoeniXServ 2.5.0 — Genuine Let's Encrypt Default SSL, Perfected mkcert & X.509 Certificate Inspector

- **Let's Encrypt is now the default SSL provider (`src/fork/module/Host/LetsEncrypt.ts`, `Host/SSL.ts`)**:
  - New SSL-enabled sites default `sslProvider` to `'letsencrypt'` and issue genuine RFC-8555 ACMEv2 certificates (`fullchain.pem` & `privkey.pem`, supporting both Production and Staging environments, ECDSA P-256 JWK account registration, HTTP-01 `.well-known/acme-challenge/` webroot + opportunistic ephemeral `:80` responder, pure-DER PKCS#10 CSRs, and 30-day renewal reuse).
  - Strictly rejects `.test` / `.localhost` / `.local` / private/wildcard domains with an actionable prompt to use `mkcert` instead of silently substituting self-signed `PhoeniXServ-Root-CA.crt`.
- **Perfected `mkcert` workflow & browser trust (`src/fork/module/MkCert/index.ts`, `MkCertStore.ts`, `Setup.vue`, `Certs.vue`)**:
  - Added backend `checkBin`, `installCA`, `issueHostCert`, `issueLetsEncrypt`, and `inspectHostCerts` handlers with parameterized `execFile` execution and automatic browser NSS database import (`mkcert development CA`).
  - Redesigned the `mkcert` Setup and Certificates screens with CA trust status tags, one-click **Issue Let's Encrypt** & **Generate mkcert** buttons, and real `node:crypto.X509Certificate` inspection showing issuer CN, provider badge, and expiry countdown.
- **Host UI & Cloud Panel alignment (`Host/Edit.vue`, `Host/Tomcat/Edit.vue`, `phxserv-cloud/src/core/executor.ts`)**:
  - Enabling SSL automatically enables Auto SSL with provider selector (`Let's Encrypt`, `mkcert`, `PhoeniXServ Root CA`), optional ACME email, and Staging toggle.
  - `phxserv-cloud` gains X.509 certificate inspection (`inspectCloudCertificate`), `certbot` (systemd) + `mkcert` issuance support, and aligned `'letsencrypt'` defaults.

## [2.4.1] — 2026-12-07

### PhoeniXServ 2.4.1 — Global Webserver Port Settings & Portal Nginx Prebuilt Catalog

- **Global webserver port settings (`src/render/components/Setup/WebserverPorts`)**:
  - Added a Settings → Web Server Ports screen to change the coexistence defaults (Nginx/Apache/Caddy/FrankenPHP HTTP & HTTPS) globally.
  - New site creation in the app, AI site creation, forked random/PhpMyAdmin site tasks, and MCP `create_site` now read these saved defaults instead of hardcoded ports.
- **Portal catalog (`portal/src/upstreamSync.ts`, `portal/src/seed.ts`)**:
  - Nginx entries now serve prebuilt standalone binaries from the `nginx-binaries` index instead of `nginx.org` source tarballs.
  - Upstream sync fetches the latest prebuilt binary per platform.

## [2.4.0] — 2026-12-07

### PhoeniXServ 2.4.0 — Multi-Webserver Runtime & One-Click Nginx Binaries

- **Nginx install fixed on Linux/macOS (`src/fork/module/Nginx/index.ts`)**:
  - The version catalog only exposed `nginx.org` source tarballs for Unix, so the installer downloaded source code and produced no `sbin/nginx`.
  - Nginx now resolves prebuilt standalone binaries (Linux static x86_64/aarch64, macOS x86_64/arm64, Windows x86_64) from the `nginx-binaries` index, stores them per version and marks them executable before the platform check runs.
  - Catalog source downloads are filtered out so a failed upstream catalog can no longer install a non-working version.
- **Multi-webserver defaults (`Host/Edit.vue`, `Host/Task.ts`, `MCPTools.ts`)**:
  - Each web server now owns a distinct default port so Nginx, Apache, Caddy and FrankenPHP can run at the same time: Nginx `80/443`, Apache `8080/8443`, Caddy `8081/8444`, FrankenPHP `8082/8445`.
  - Existing sites keep their stored ports; new sites created from the UI, MCP tools or AI tasks use the coexistence defaults.
- **MariaDB root account**: MariaDB keeps listening on `3307` with `root` / `root`, and the generated phpMyAdmin config now documents `root` as the default username for both the MySQL `3306` and MariaDB `3307` entries.
- **PHP 8.4 deprecations removed** from the bundled `php.ini` templates (`session.sid_length`, `session.sid_bits_per_character`), so FastCGI output is clean on PHP 8.4.

## [2.3.10] — 2026-12-07

### PhoeniXServ 2.3.10 — Browser Certificate Trust (NSS) & Bundled `certutil`

- **Root CA trusted in browsers (`src/fork/module/Host/SSL.ts`)**:
  - Chrome/Chromium/Edge on Linux and Firefox on Linux/macOS read their own NSS database instead of the OS trust store, so a CA installed with `update-ca-certificates` or the macOS keychain still produced `net::ERR_CERT_AUTHORITY_INVALID` on sites such as `phpmyadmin.local`.
  - Every browser NSS database found in the home directory (Chromium shared DB, per-app Flatpak DBs, Firefox/Snap/Flatpak profiles) now receives the `PhoeniXServ-Root-CA` entry with `C,,` trust.
  - The root CA is re-imported on application start, so existing installations are fixed without editing a site first; a matching entry is skipped, a regenerated CA replaces the stale one.
- **Bundled `certutil` (`static/bin/linux-*`, `configs/plugs.build.ts`)**:
  - The importer no longer depends on the distro `libnss3-tools` package: x64 and arm64 builds of Mozilla NSS `certutil` are shipped, copied into the data directory on first use, and used only when no system `certutil` exists.
- **Leaf certificate profile**: site certificates now carry `extendedKeyUsage=serverAuth` and `subjectKeyIdentifier=hash` so strict browser validators accept them for TLS server authentication.
- **Release signing**: Windows installers can be Authenticode-signed through SignPath and macOS builds signed + notarized with a Developer ID certificate; unsigned builds remain the default when credentials are not configured.

## [2.3.9] — 2026-12-07

### PhoeniXServ 2.3.9 — License Decryption Fix & First Complete Multi-Platform Release

- **License decryption fix (`src/fork/module/Host/index.ts`, `Image/index.ts`, `Ollama/index.ts`)**:
  - Raw `crypto.publicDecrypt()` calls crashed activation with `error:04000070:RSA routines:OPENSSL_internal:DATA_LEN_NOT_EQUAL_TO_MOD_LEN` when a stored key did not match the bundled RSA modulus (for example an old or third-party `PHX-LIC-` code).
  - The three modules now decrypt through the shared `decryptLicenseUUID()` helper in `src/shared/license.ts`, which returns `undefined` for unusable keys instead of throwing, and the duplicated local `getRSAKey()` copies were removed.
- **Release pipeline (`package.json`, `yarn.lock`, `.github/workflows/release.yml`)**:
  - Every previous `Release` run failed at `yarn install --frozen-lockfile` because the lockfile was out of date, so the publish job never ran; the lockfile is now in sync.
  - Removed the unused `rpm@0.0.0` dependency (“Rika Package Manager”), whose `engines` range (`node ~0.4.12`) rejects current Node versions.
- **Release signing**:
  - Windows installers can be Authenticode-signed through SignPath (`signpath/github-action-submit-signing-request`) and verified with `Get-AuthenticodeSignature` before publishing.
  - macOS builds are signed with a Developer ID certificate and notarized/stabled through `build/notarize.ts` (`notarytool`); both paths stay optional and fall back to unsigned artifacts when the secrets are not configured.
- **Artifacts**:
  - First release with the complete set: `.deb` / `.rpm` / `.AppImage` (Linux x64 & arm64), `PhoeniXServ-Setup-*.exe` / `PhoeniXServ-Portable-*.exe` (Windows x64), `.dmg` / `.zip` (macOS arm64 & x64) and `SHA256SUMS.txt`.

---

## [2.3.6] — 2026-12-03

### PhoeniXServ 2.3.6 — Linux Blank-Window Fix, OAuth Defaults & Public Roadmap

- **Linux Blank Window Fix (`src/main/Application.ts`, `src/main/ui/WindowManager.ts`)**:
  - Disabled GPU compositing and hardware acceleration on Linux; the app no longer opens a blank/white window on high-DPI and hybrid-GPU desktops.
  - Recreating the main window now resets `rendererReady` and clears stale references, so reopening the app always renders normally.
- **Storage Resilience (`src/render/util/Storage.ts`)**:
  - Empty or expired cache entries resolve to `undefined` instead of throwing `expire` / `no found`; consumers in Podman and Startup Groups read them safely.
- **GitHub OAuth Defaults (`src/main`, `github-app-manifest.json`, `scripts/create-github-app.mjs`)**:
  - Updated the default GitHub OAuth client ID placeholder and added a GitHub App manifest with a creation script so sign-in works from a clean checkout.
- **Roadmap & Docs**:
  - Added `ROADMAP.md` and a `/roadmap/` page on the website; roadmap is linked from the nav next to the changelog.
  - Version bumped to `2.3.6` across `package.json`, `configs/electron-builder*.ts`, `portal/`, `website/`, and the panel defaults.

---

## [cloud 1.1.3] — 2026-12-03

### PhoeniXServ Cloud Panel 1.1.3 — Release Sync, Roadmap & Changelog

The Cloud Panel is versioned independently from the desktop app (current panel line `1.1.3`, app line `2.3.6`).

- **Version Sync (`phxserv-cloud/package.json`, `src/core/portalClient.ts`, `data/phxserv-cloud-state.json`)**:
  - Panel version bumped to `1.1.3`; the update checker now compares against `phxserv-cloud-v1.1.3` on the portal and GitHub Releases.
- **Roadmap & Changelog**:
  - Published a shared public roadmap (`ROADMAP.md`, `/roadmap/`) covering the app and the cloud panel.
  - Changelog entries for both version lines live at `/changelog/` and `CHANGELOG.md`.
- **Portal (`portal/`)**:
  - Seed releases, defaults and admin placeholders now advertise app `2.3.6` / cloud `1.1.3`; no license or payment schema changes.

---

## [2.3.5] — 2026-12-02

### PhoeniXServ 2.3.5 — Dual-Endpoint API, Native Licensing & Cloud 1.1.2

- **Dual-Endpoint API (`src/shared/InternalApi.ts`, `src/fork/module/App/index.ts`)**:
  - The desktop app now supports two API endpoints: primary `https://portal-phxserv.vercel.app` with automatic fallback to `https://api-phxserv.pcode.my.id`.
  - Update checks try each endpoint in order before falling back to GitHub Releases.
- **Native Licensing (`src/render/components/About`, `src/render/components/Setup`)**:
  - Removed all external legacy license references; everything now points natively to `https://kangpcode.github.io/phoenixserv/docs/license/` and `https://portal-phxserv.vercel.app`.
  - Standardized internal storage keys under `phoenixserv-*`.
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

The Cloud Panel is versioned independently from the desktop app (at the time of 1.1.2 the panel line was `1.1.2`, app line `2.3.5`).

- **One-Shot Install & Update (`phxserv-cloud/scripts/`)**:
  - Install: `curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/install.sh | bash`.
  - Update: `curl -fsSL https://kangpcode.github.io/phoenixserv/cloud/update.sh | bash`.
- **Native Licensing**:
  - All license references point to `https://kangpcode.github.io/phoenixserv/docs/license/` natively.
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

### PhoeniXServ 1.3.6 — Final Branding Pass

- Unified user-facing strings in MCP titles, host remarks, helper errors and Windows shell integration messages under PhoeniXServ.
- Renamed the MCP bridge, shell helper scripts, auto-start scripts and helper components to `phoenixserv-*`.
- Renamed documentation, skills and task files to `phoenixserv-*`.
- Regenerated the application icon set (`16–1024 px`, `@2x` variants, multi-size `.ico`, favicon).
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
- Disabled external update feeds so only verified PhoeniXServ releases are used.

---

## [1.2.1] — 2026-11-30

### PhoeniXServ 1.2.1 — Native Profile & Storage Layout

- Documented the native `~/.config/PhoenixServ` profile layout and path rewrites in generated configs.
- Verified host, vhost, runtime and project data persistence across upgrades.

---

## [1.2.0] — 2026-11-30

### PhoeniXServ 1.2.0 — Liquid Glass Interface

- Added Liquid Glass theme layer (`src/render/style/liquid-glass.scss`) with light and dark tokens, ambient gradients and glass surfaces.
- Refined controls, dialogs, tabs and side panels for readability in long sessions.

---

## [1.1.0] — 2026-11-30

### PhoeniXServ 1.1.0 — Initial Release

- Launched PhoeniXServ (`com.phoenixserv.app`, package `phoenixserv`, starting at `1.1.0`) as a native local development environment.
- Preserved stable internal plugin and configuration interfaces.
