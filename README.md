# PhoeniXServ

<div align="center">
  <img src="build/icons/256x256.png" width="132" alt="PhoeniXServ logo" />

  <h3>Powerfull asal Indonesia oleh kangpcode.</h3>

  <p><strong>PhoeniXServ is a rebranded, independently maintained build of FlyEnv</strong> — a native local development environment for Windows, macOS, and Linux, wrapped in a Liquid Glass interface, with a dedicated Creator page.</p>

  <p>
    <img src="https://img.shields.io/badge/version-1.3.6-blue" alt="Version 1.3.6">
    <img src="https://img.shields.io/badge/license-BSD--3--Clause-blue" alt="BSD 3-Clause">
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey" alt="Platforms">
  </p>

  <p><sub>Version <strong>1.3.6</strong> · Maintainer <strong>kangpcode</strong> · Upstream <a href="https://github.com/xpf0000/FlyEnv">FlyEnv</a> by Pengfei Xu</sub></p>
</div>

![PhoeniXServ startup groups](docs/screenshots/startup-groups.png)

## What it does

PhoeniXServ runs a complete local development stack natively, without containers or a
separate control panel:

- **Runtimes** — PHP, Node.js, Python, Java, Go, Rust, .NET, Flutter and more, installed
  and switched per project.
- **Databases** — MySQL, MariaDB, PostgreSQL, MongoDB, Redis, Memcached, Elasticsearch,
  Neo4j, RabbitMQ.
- **Web servers** — Nginx, Apache, Caddy, Tomcat, with automatic virtual hosts and
  local HTTPS (`PhoeniXServ-Root-CA`).
- **Startup Groups** — start and stop exact service versions in a controlled order.
- **Sites & MkCert** — per-project hosts, SSL certificates, and DNS helpers.
- **AI Coding helpers** — one-click setup for Claude Code, Codex, GitHub Copilot CLI,
  Antigravity CLI, Kimi, OpenCode, plus MCP access to the local environment.
- **Plugin Market** — extend the app with additional modules.
- **Creator page** — Settings → Creator documents the maintainer, project origin and
  license of this build.

## Interface

Liquid Glass theme layer: translucent surfaces, layered ambient gradients, refined
controls, and full light/dark support.

| Settings | Creator |
| --- | --- |
| ![Settings](docs/screenshots/settings.png) | ![Creator](docs/screenshots/creator.png) |

| License | About |
| --- | --- |
| ![License](docs/screenshots/license.png) | ![About](docs/screenshots/about.png) |

## Install

### Debian / Ubuntu — one command

```bash
curl -fsSL https://raw.githubusercontent.com/kangpcode/phoenixserv/phoenixserv/scripts/install.sh \
  | sudo bash
```

Pin a release: add `-s -- --version 1.3.6` after `sudo bash`.

From a checkout:

```bash
# installer script (installs the newest build in release/)
sudo ./scripts/install.sh

# or point it at a specific package
sudo ./scripts/install.sh release/PhoeniXServ-1.3.6-x64.deb

# inspect the plan without changing anything
./scripts/install.sh --dry-run

# remove the app (keeps user data) / remove everything
sudo ./scripts/install.sh --uninstall
sudo ./scripts/install.sh --purge
```

Plain `dpkg`/`apt` works too:

```bash
sudo apt install ./PhoeniXServ-1.3.6-x64.deb
phoenixserv
```

The package installs to `/opt/PhoeniXServ` and registers the `phoenixserv` command,
desktop entry and icons (16, 24, 32, 48, 64, 128, 256, 512 and 1024 px; `@2x`
variants included, plus a multi-size `icon.ico`).

> Linux builds require the privileged helper for hosts-file edits, ports below 1024
> and system environment changes. On first launch PhoeniXServ offers to install it.

### Data location

User data lives in the per-user config directory:

- Linux: `~/.config/PhoenixServ`
- macOS: `~/Library/Application Support/PhoenixServ`
- Windows: `%APPDATA%\PhoenixServ`

Runtimes and service data are stored under `app/` and `server/` inside that directory.
Data from an existing FlyEnv installation can be copied in as-is:

```bash
cp -a ~/.config/FlyEnv/. ~/.config/PhoenixServ/
```

## Build from source

Requirements: Node.js 22+, Go 1.21+, Yarn via Corepack.

```bash
corepack yarn install --frozen-lockfile

# privileged helper (required by the packaged app)
cd src/helper-go && bash build-os.sh && cd ../..

NODE_OPTIONS=--max-old-space-size=8192 corepack yarn build
```

Artifacts:

- `release/PhoeniXServ-1.3.6-x64.deb`
- `release/linux-unpacked/` — run directly with `--no-sandbox` when testing as root

The `build` script expects `yarn` on `PATH`. If Yarn is provided through Corepack,
`.bin/yarn` in this repository is a shim that forwards to `corepack yarn`.

## Website and documentation

The landing page, docs, changelog and SEO feeds live in `website/` (Astro, static output).

```bash
cd website
npm install
npm run dev      # local preview at http://localhost:4321/phoenixserv/
npm run build    # static site in website/dist
```

Published automatically to GitHub Pages by `.github/workflows/deploy-site.yml` on every push
to `phoenixserv` (or `main`) that touches `website/`. The site ships:

- landing page, feature matrix, interface gallery, creator section and FAQ
- documentation pages with breadcrumbs and previous/next navigation
- `sitemap.xml` / `sitemap-index.xml`, `rss.xml`, `robots.txt` and `llms.txt`
- structured data (SoftwareApplication, WebSite, BreadcrumbList, FAQPage) and Open Graph images

Website URL: <https://kangpcode.github.io/phoenixserv/>

## Project layout

```
configs/            electron-builder configuration (base, linux, win)
src/main/           Electron main process (services, updater, windows)
src/render/         Vue 3 renderer (components, store, style)
src/render/style/   liquid-glass.scss — PhoeniXServ theme layer
src/helper-go/      privileged helper written in Go
src/lang/           translations (branding rebranded in values only)
build/icons/        application icons (16–1024 px, @2x variants, multi-size .ico)
scripts/install.sh  install / uninstall / purge helper for deb-based systems
portal/             Cloudflare Workers / Vercel Serverless API + login dashboard
website/            Astro landing page, docs and SEO feeds (GitHub Pages)
docs/screenshots/   screenshots used by this README
```

## Internal API Portal & Dashboard (`portal/`)

PhoeniXServ replaces `api.one-env.com` with a self-hosted API and login-gated admin dashboard in `portal/` (deployable to Cloudflare Workers or Vercel Serverless, or locally via Node.js):

- **Login-protected Dashboard** (`/login` → `/dashboard`) for managing internal API keys, software version catalogs (Caddy, Apache, PHP, Nginx, MySQL, PostgreSQL, Redis, Ollama, etc.), AI languages/prompts, device licenses, activation requests, and telemetry.
- **Desktop Configuration**: set `PHOENIXSERV_API_URL` and `PHOENIXSERV_API_KEY` as environment variables or configure them inside **Settings → License**.

```bash
cd portal
ADMIN_PASSWORD=your-password BOOTSTRAP_API_KEY=phx_dev_key npm run dev
```

## Differences from upstream FlyEnv

- Product name, version (`1.3.6`), icons, window title, installer metadata and desktop
  entry are PhoeniXServ-branded.
- New Liquid Glass theme layer (`src/render/style/liquid-glass.scss`).
- New **Creator** page in Settings (maintainer, origin, repository, license).
- Standalone LICENSE/NOTICE shipped inside the application resources
  (`resources/LICENSE`, `resources/NOTICE`) and summarised on the License page.
- User-facing strings rebranded across all 528 translation files; translation keys and
  internal identifiers are unchanged for compatibility.
- The upstream auto-update feed is disabled: a FlyEnv release must never replace this
  build. Update checks point at the PhoeniXServ repository instead.
- License and activation are **not** modified: activation, purchase and device binding
  are still served by the upstream FlyEnv license service.
- Internal identifiers (`FLYENV_*`, IPC channel names, config paths passed to plugins)
  are intentionally unchanged so plugins and existing data keep working.

See [NOTICE](NOTICE) for the full change list and attribution.

## License

PhoeniXServ is distributed under the **BSD 3-Clause License**.

- Original FlyEnv: Copyright (c) 2023 Pengfei Xu — see [LICENSE](LICENSE).
- PhoeniXServ modifications: Copyright (c) 2026 kangpcode.

The BSD license requires retaining the upstream copyright notice and disclaimer, so the
LICENSE text is kept intact and the fork's modifications are attributed in
[NOTICE](NOTICE).

## Links

- Repository: <https://github.com/kangpcode/phoenixserv>
- Upstream project: <https://github.com/xpf0000/FlyEnv>
- Upstream documentation: <https://flyenv.com>
