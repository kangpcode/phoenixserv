# AKUN.md — PhoeniXServ Account & Credentials Reference

Referensi akun, kredensial, dan environment variable untuk seluruh ekosistem PhoeniXServ.
**Jangan commit nilai rahasia yang sebenarnya.** Ganti semua default sebelum produksi.

---

## 1. Komponen

| Komponen | Peran | Sumber |
| :--- | :--- | :--- |
| **PhoeniXServ (desktop app)** | Launcher lokal (Windows/macOS/Linux) | `src/` (repo ini) |
| **Portal** | API terpusat + dashboard lisensi (Vercel Edge) | `portal/` (privat, deploy `vercel --prod`) |
| **phxserv-cloud** | Panel hosting multi-tenant (file/DB manager, billing) | `phxserv-cloud/` (privat) |
| **Website** | Situs publik + changelog | `website/` (GitHub Pages) |

---

## 2. Portal (Vercel)

Login admin dashboard: `https://portal-phxserv.vercel.app/login`

Environment (`portal/.env` atau Vercel Project Settings):

| Var | Keterangan |
| :--- | :--- |
| `ADMIN_USERNAME` | Username admin portal |
| `ADMIN_PASSWORD` / `ADMIN_PASSWORD_HASH` | Password / hash (PBKDF2) |
| `SESSION_SECRET` | Rahasia sesi (acak, panjang) |
| `BOOTSTRAP_API_KEY` | API key awal untuk app/cloud |
| `REQUIRE_API_KEY` | `true`/`false` |
| `PUBLIC_BASE_URL` | URL publik portal |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Vercel KV / Upstash (storage persisten) |
| `CRON_SECRET` | Header `Authorization: Bearer` untuk cron harian |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | **GitHub App milik PhoeniXServ** (bukan PhoeniXServ) |

API key diterbitkan/rotasi di **Dashboard → API Keys**.

---

## 3. phxserv-cloud (Panel Hosting)

Login: `http://<host>:8888/login` (default port `8888`).

Environment (`phxserv-cloud/.env`, dibuat installer):

| Var | Default / Keterangan |
| :--- | :--- |
| `PORT` / `HOST` | `8888` / `0.0.0.0` |
| `CLOUD_ADMIN_USER` | `rootadmin` |
| `CLOUD_ADMIN_PASS` | **digenerate acak oleh installer** (lihat output `Admin credentials`) |
| `CLOUD_SESSION_SECRET` | **digenerate acak** |
| `CLOUD_EXEC_MODE` | `dry-run` (aman) atau `systemd` (eksekusi nyata) |
| `CLOUD_WORKSPACE_ROOT` | `<CLOUD_DIR>/workspace` |
| `CLOUD_DATA_FILE` | `<CLOUD_DIR>/.data/state.json` |
| `PHOENIXSERV_API_URL` | `https://portal-phxserv.vercel.app` |
| `PHOENIXSERV_API_KEY` | API key dari Portal |
| `CLOUD_LICENSE_KEY` | Kode lisensi node cloud |

Installer: `curl -fsSL .../scripts/install.sh | bash` (idempotent; `.env` lama dipertahankan).

---

## 4. GitHub App PhoeniXServ (login GitHub di aplikasi)

App memakai **GitHub App milik PhoeniXServ sendiri** (bukan PhoeniXServ).

### Cara membuat (satu perintah)
```bash
node scripts/create-github-app.mjs
```
- Script membuka `http://127.0.0.1:32482/`, men-submit manifest `github-app-manifest.json` ke GitHub, menunggu redirect setup, lalu menukar code dan mencetak `client_id` / `client_secret` (juga menulis `github-app-credentials.json` yang **git-ignored**).
- Approve app di tab GitHub yang terbuka.

### Atau manual
GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**:
- Name: `PhoeniXServ`
- Homepage URL: `https://kangpcode.github.io/phoenixserv/`
- **Callback URL (OAuth)**: `http://127.0.0.1:32481/callback`
- Setup URL (opsional): `http://127.0.0.1:32482/setup`
- Permissions: **Metadata → Read** (cukup; hanya baca profil publik via OAuth)
- Public: yes (agar user lain bisa login)

### Set kredensial
- App (build/runtime): `PHOENIXSERV_GITHUB_CLIENT_ID=<client id>`
- Portal: `GITHUB_CLIENT_ID=<client id>`, `GITHUB_CLIENT_SECRET=<client secret>`
- Callback app: `http://127.0.0.1:32481/callback`.

Alur: app membuka authorize → callback lokal → kirim `{uuid, code, redirect_uri}` ke Portal `/api/app/user_github_auth_by_code` → Portal menukar code dengan secret (server-side) → user GitHub dikembalikan & diikat ke lisensi device.

Tanpa env di atas, login GitHub membalas `400 GitHub App not configured`.

---

## 5. Website

Tidak ada akun. Deploy via GitHub Actions (*Deploy website*) pada branch `phoenixserv`.

---

## 6. Checklist keamanan

- [ ] Ganti semua password/secret default (portal, cloud, DB).
- [ ] `CLOUD_EXEC_MODE=systemd` hanya di server tepercaya.
- [ ] `GITHUB_CLIENT_SECRET` hanya di server (jangan di app/renderer).
- [ ] Rotasi API key & session secret secara berkala.
- [ ] Jangan commit `.env`, token, atau secret ke repo.