# PhoeniXServ Centralized API & Admin Portal

Centralized API server and login-protected dashboard replacing `api.one-env.com` for PhoeniXServ.

## Features

- **Login-gated Dashboard** (`/login` -> `/dashboard`): username + password authentication with HMAC-SHA256 `HttpOnly` session cookies.
- **API Key Management**: generate, enable/disable, revoke, scope, and track usage (`X-API-Key` or `Authorization: Bearer <key>`).
- **Software Version Catalog** (`POST /api/version/fetch`): manages versions & download URLs for Caddy, Apache, Nginx, PHP, FrankenPHP, MySQL, MariaDB, PostgreSQL, MongoDB, Redis, Ollama, and all other PhoeniXServ modules across `linux`, `mac`, and `win` (`x86` / `arm`).
- **AI Config** (`POST /api/ai/lang_list_all`, `POST /api/ai/prompt_list_all`): manage AI languages and prompts.
- **Licenses & Device Activation** (`POST /api/app/active_code_info`, `POST /api/app/active_code_request`, `user_github_*`): issue device licenses and approve/reject activation requests from the dashboard.
- **Telemetry & Feedback** (`POST /api/app/start`, `POST /api/app/feedback_app`).

## Local Development

```bash
cd portal
ADMIN_PASSWORD=secret BOOTSTRAP_API_KEY=phx_dev_key_123 npx tsx src/node.ts
```

Open `http://localhost:8787/login`.

## Deploy to Cloudflare Workers

1. Create a KV namespace (`npx wrangler kv namespace create PORTAL_KV`) and uncomment `[[kv_namespaces]]` in `wrangler.toml`.
2. Set secrets:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put BOOTSTRAP_API_KEY
   ```
3. Deploy:
   ```bash
   npx wrangler deploy
   ```

## Deploy to Vercel

1. Set `Root Directory` to `portal` (or deploy from `portal/`).
2. Configure environment variables from `.env.example` (plus `KV_REST_API_URL` and `KV_REST_API_TOKEN` for persistent KV storage).
3. Run `npx vercel --prod`.
