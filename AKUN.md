# AKUN.md — PhoeniXServ Account & Credentials Reference

Referensi akun, kredensial, dan environment variable untuk seluruh ekosistem PhoeniXServ.
**Jangan commit nilai rahasia yang sebenarnya.** Ganti semua default sebelum produksi.

> Status versi: app desktop **2.3.6**, portal **2.3.5**, phxserv-cloud **1.1.2**, website **2.3.5**.

---

## 1. Komponen

| Komponen | Peran | Sumber |
| :--- | :--- | :--- |
| **PhoeniXServ (desktop app)** | Launcher lokal (Windows/macOS/Linux) | `src/` (repo ini) |
| **Portal** | API terpusat + dashboard lisensi (Vercel Edge) | `portal/` (privat, deploy `vercel --prod`) |
| **phxserv-cloud** | Panel hosting multi-tenant (file/DB manager, billing) | `phxserv-cloud/` (privat) |
| **Website** | Situs publik + changelog + news | `website/` (GitHub Pages) |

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
| `CRON_SECRET` | Header `Authorization: Bearer` untuk cron harian (`0 0 * * *`) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | **GitHub App milik PhoeniXServ** (bukan FlyEnv) |

API key diterbitkan/rotasi di **Dashboard → API Keys**.

**Akun Superadmin (portal):**
- **Username**: `superadmin`
- **Password**: tersimpan di `portal/.env` (git-ignored) — **set juga di Vercel Project Settings** (`ADMIN_USERNAME` / `ADMIN_PASSWORD`).
- Login: `https://portal-phxserv.vercel.app/login` (akses penuh: lisensi, rilis, pengumuman, payment, cloud, dll).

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

App memakai **GitHub App milik PhoeniXServ sendiri** (bukan FlyEnv).

**Akun GitHub App yang terpasang saat ini:**
- **Client ID**: `Iv23lis9m87SjZbXLqNH`
- **Client Secret**: tersimpan di `portal/.env` (git-ignored) dan Vercel Project Settings — **tidak ditulis di dokumen ini**.
- **Callback URL (OAuth)**: `http://127.0.0.1:32481/callback`
- **Setup URL (opsional)**: `http://127.0.0.1:32482/setup`
- **Permissions**: Metadata → Read
- **Public**: yes

### Cara membuat ulang (satu perintah)
```bash
node scripts/create-github-app.mjs
```
- Membuka `http://127.0.0.1:32482/`, submit manifest `github-app-manifest.json`, tunggu redirect setup, tukar code → cetak `client_id` / `client_secret` (juga menulis `github-app-credentials.json` yang **git-ignored**).

### Set kredensial
- App (build/runtime): `PHOENIXSERV_GITHUB_CLIENT_ID=Iv23lis9m87SjZbXLqNH`
- Portal: `GITHUB_CLIENT_ID=Iv23lis9m87SjZbXLqNH`, `GITHUB_CLIENT_SECRET=<secret>`

### Alur & auto-save akun
app membuka authorize → callback lokal 32481 → kirim `{uuid, code, redirect_uri}` ke Portal `/api/app/user_github_auth_by_code` → Portal menukar code dengan secret (server-side) → mengembalikan `user` (dengan `uuid`) + `license`, dan **menyimpan akun** ke `githubAccounts`. App menyimpan `user_uuid` + `githubUser` secara lokal, sehingga **tidak minta login lagi** di sesi berikutnya (dipulihkan via `/api/app/user_github_auth`).

Tanpa env di atas, login GitHub membalas `400 GitHub App not configured`.

---

## 5. Fitur akun & lisensi (portal)

- **Kelola lisensi**: terbitkan, **edit plan** (community/pro/enterprise) via dropdown, disable/enable, **revoke/hapus** — di **Dashboard → Licenses**.
- **GitHub account**: tersimpan otomatis per device (uuid) → login GitHub persisten.
- **Pengumuman/Berita**: admin buat di **Dashboard → Announcements** → tersinkron ke aplikasi (check_update), panel cloud (sync), dan website (`/news/`).

---

## 6. Website

Tidak ada akun. Deploy via GitHub Actions (*Deploy website*) pada branch `phoenixserv`. Endpoint portal/API **tidak ditampilkan** di keterangan demi keamanan.

---

## 7. Checklist keamanan

- [ ] Ganti semua password/secret default (portal, cloud, DB).
- [ ] `CLOUD_EXEC_MODE=systemd` hanya di server tepercaya.
- [ ] `GITHUB_CLIENT_SECRET` hanya di server (jangan di app/renderer).
- [ ] Rotasi `GITHUB_CLIENT_SECRET` bila pernah terekspos, lalu perbarui di Vercel.
- [ ] Rotasi API key & session secret secara berkala.
- [ ] Jangan commit `.env`, token, atau secret ke repo.