# PhoeniXServ

<div align="center">
  <img src="build/icons/256x256.png" width="132" alt="PhoeniXServ logo" />

  <h3>Powerful, native, built in Indonesia by kangpcode.</h3>

  <p><strong>PhoeniXServ</strong> is a native all-in-one local development environment for Windows, macOS, and Linux, wrapped in a Liquid Glass interface with a centralized Portal, native licensing, and Cloud Panel integration.</p>

  <p>
    <img src="https://img.shields.io/badge/version-2.5.2-blue" alt="Version 2.5.2">
    <img src="https://img.shields.io/badge/cloud-1.1.3-0ea5e9" alt="Cloud Panel 1.1.3">
    <img src="https://img.shields.io/badge/license-BSD--3--Clause-blue" alt="BSD 3-Clause">
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey" alt="Platforms">
  </p>

  <p><sub>Desktop App <strong>v2.5.2</strong> · Cloud Panel <strong>v1.1.3</strong> · Maintainer <strong>kangpcode</strong> (Indonesia)</sub></p>
</div>

![PhoeniXServ startup groups](docs/screenshots/startup-groups.png)

## What it does

PhoeniXServ runs a complete local development stack natively, without containers or an external dashboard:

- **Runtimes** — PHP, Node.js, Python, Java, Go, Rust, .NET, Flutter, Deno and Bun, installed and switched per project.
- **Databases** — MySQL, MariaDB, PostgreSQL, MongoDB, Redis, Memcached, Elasticsearch, Neo4j, RabbitMQ.
- **Web servers** — Nginx, Apache, Caddy, Tomcat, with automatic virtual hosts and local HTTPS.
- **Startup Groups** — start and stop exact service versions in a controlled order.
- **Sites & MkCert** — per-project hosts, SSL certificates, and DNS helpers.
- **AI Coding helpers** — one-click setup for Claude Code, Codex, GitHub Copilot CLI, Antigravity CLI, Kimi, OpenCode, plus MCP access to the local environment.
- **Plugin Market** — extend the app with additional modules (including AI Memory, MySQL/MariaDB Cluster, llama.cpp, OpenSearch, NTP Server).
- **Native Updater (App & Cloud Panel)** — dedicated **Cek Update Aplikasi** and **Cek Update Cloud Panel** controls inside Settings & About, backed by the PhoeniXServ Portal and GitHub Releases.
- **Creator & License pages** — Settings → Creator and Settings → License manage maintainer info, Portal API configuration, native license activation, and plans.

## Interface

Liquid Glass theme layer: translucent surfaces, layered ambient gradients, refined controls, and full light/dark support.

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

Pin a release: add `-s -- --version 2.3.7` after `sudo bash`.

From a checkout:

```bash
# installer script (installs the newest build in release/)
sudo ./scripts/install.sh

# or point it at a specific package
sudo ./scripts/install.sh release/PhoeniXServ-2.3.7-x64.deb

# inspect the plan without changing anything
./scripts/install.sh --dry-run

# remove the app (keeps user data) / remove everything
sudo ./scripts/install.sh --uninstall
sudo ./scripts/install.sh --purge
```

Plain `dpkg`/`apt` works too:

```bash
sudo apt install ./PhoeniXServ-2.3.7-x64.deb
phoenixserv
```

The package installs to `/opt/PhoeniXServ` and registers the `phoenixserv` command, desktop entry, and icons (`16`–`1024 px`, `@2x` variants, plus a multi-size `icon.ico`).

> Linux builds require the privileged helper for hosts-file edits, ports below 1024, and system environment changes. On first launch PhoeniXServ offers to install it.

### Data location

PhoeniXServ stores all user data natively in the per-user config directory:

- Linux: `~/.config/PhoenixServ`
- macOS: `~/Library/Application Support/PhoenixServ`
- Windows: `%APPDATA%\PhoenixServ`

Runtimes and service data are stored under `app/` and `server/` inside that directory.

## Build from source

Requirements: Node.js 22+, Go 1.24.5+, Yarn via Corepack.

```bash
corepack yarn install --frozen-lockfile

# privileged helper (required by the packaged app)
cd src/helper-go && bash build-os.sh && cd ../..

NODE_OPTIONS=--max-old-space-size=8192 corepack yarn build
```

Artifacts:

- `release/PhoeniXServ-2.3.7-x64.deb`
- `release/linux-unpacked/` — run directly with `--no-sandbox` when testing as root

The `build` script expects `yarn` on `PATH`. If Yarn is provided through Corepack, `.bin/yarn` in this repository is a shim that forwards to `corepack yarn`.

## Website and documentation

The landing page, docs, changelog, and SEO feeds live in `website/` (Astro, static output).

```bash
cd website
npm install
npm run dev      # local preview at http://localhost:4321/phoenixserv/
npm run build    # static site in website/dist
```

Published automatically to GitHub Pages by `.github/workflows/deploy-site.yml` on every push to `phoenixserv` (or `main`) that touches `website/`.

Website URL: <https://kangpcode.github.io/phoenixserv/>

## Project layout

```
configs/            electron-builder configuration (base, linux, macOS, win)
src/main/           Electron main process (services, updater, windows, tray)
src/render/         Vue 3 renderer (components, store, style)
src/render/style/   liquid-glass.scss — PhoeniXServ theme layer
src/helper-go/      privileged helper written in Go
src/lang/           translations across 25+ locales
build/icons/        application icons (16–1024 px, @2x variants, multi-size .ico)
scripts/install.sh  install / uninstall / purge helper for deb-based systems
website/            Astro landing page, docs and SEO feeds (GitHub Pages)
docs/screenshots/   screenshots used by this README
```

## Internal API Portal & Cloud Panel

PhoeniXServ uses a centralized API Portal with automatic endpoint fallback:

- **Primary Portal**: `https://portal-phxserv.vercel.app`
- **Fallback Endpoint**: `https://api-phxserv.pcode.my.id`
- **Desktop Configuration**: override via `PHOENIXSERV_API_URL` / `PHOENIXSERV_API_KEY` or inside **Settings → License**.
- **Native Licensing**: Community (free), Pro, and Enterprise plans with native device binding and manual payment verification inside the desktop app and `phxserv-cloud` panel.
- **Cloud Panel (`phxserv-cloud` v1.1.3)**: independently versioned server hosting panel with one-shot install/update scripts and in-app update checking.

## License

PhoeniXServ is distributed under the **BSD 3-Clause License**. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for full license terms and attribution.

## Links

- Website: <https://kangpcode.github.io/phoenixserv/>
- Repository: <https://github.com/kangpcode/phoenixserv>
- Releases: <https://github.com/kangpcode/phoenixserv/releases>
- License Docs: <https://kangpcode.github.io/phoenixserv/docs/license/>
