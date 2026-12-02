export function renderLoginPage(siteName = 'PhoeniXServ Control Portal'): string {
  const safeTitle = escapeHtml(siteName)
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Login · ${safeTitle}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #050811;
      --card: rgba(16, 23, 42, 0.78);
      --border: rgba(255, 255, 255, 0.1);
      --text: #f3f6ff;
      --dim: #9aa7c7;
      --accent: #ff8a3d;
      --accent2: #58a6ff;
      --danger: #ff6b6b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      background:
        radial-gradient(800px 420px at 15% 15%, rgba(255, 138, 61, 0.14), transparent 60%),
        radial-gradient(700px 420px at 85% 85%, rgba(88, 166, 255, 0.14), transparent 60%),
        var(--bg);
      color: var(--text);
    }
    .card {
      width: 100%;
      max-width: 420px;
      padding: 32px;
      border-radius: 20px;
      background: var(--card);
      border: 1px solid var(--border);
      backdrop-filter: blur(20px);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 138, 61, 0.12);
      border: 1px solid rgba(255, 138, 61, 0.25);
      color: #ffb07a;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 14px;
    }
    h1 { margin: 0 0 8px; font-size: 24px; letter-spacing: -0.02em; }
    p.sub { margin: 0 0 24px; color: var(--dim); font-size: 14px; line-height: 1.5; }
    label { display: block; font-size: 13px; color: var(--dim); margin-bottom: 6px; }
    input {
      width: 100%;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: rgba(5, 8, 17, 0.72);
      color: var(--text);
      font-size: 14px;
      margin-bottom: 16px;
      outline: none;
    }
    input:focus { border-color: var(--accent); }
    button {
      width: 100%;
      padding: 12px 16px;
      border: 0;
      border-radius: 10px;
      background: linear-gradient(135deg, #ff8a3d, #ff6347);
      color: #090d16;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
    }
    button:disabled { opacity: 0.6; cursor: wait; }
    .err {
      display: none;
      margin-bottom: 14px;
      padding: 10px 12px;
      border-radius: 10px;
      background: rgba(255, 107, 107, 0.12);
      border: 1px solid rgba(255, 107, 107, 0.35);
      color: #ff9c9c;
      font-size: 13px;
    }
    .err.show { display: block; }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">PhoeniXServ Internal Portal</div>
    <h1>Sign in to Dashboard</h1>
    <p class="sub">Kelola API Key, katalog versi (Caddy, Apache, PHP, Nginx, Database), AI prompt, dan lisensi perangkat.</p>
    <div id="err" class="err" role="alert"></div>
    <form id="login-form">
      <label for="username">Username / Email</label>
      <input id="username" name="username" autocomplete="username" required placeholder="admin" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required placeholder="••••••••" />
      <button id="submit-btn" type="submit">Login ke Dashboard</button>
    </form>
  </main>
  <script>
    const form = document.getElementById('login-form');
    const errEl = document.getElementById('err');
    const btn = document.getElementById('submit-btn');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.classList.remove('show');
      btn.disabled = true;
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: document.getElementById('username').value,
            password: document.getElementById('password').value
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          errEl.textContent = data.message || 'Username atau password salah.';
          errEl.classList.add('show');
          return;
        }
        window.location.assign('/dashboard');
      } catch (err) {
        errEl.textContent = 'Gagal terhubung ke server portal.';
        errEl.classList.add('show');
      } finally {
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`
}

export function renderDashboardPage(username: string, siteName = 'PhoeniXServ Control Portal'): string {
  const safeUser = escapeHtml(username)
  const safeTitle = escapeHtml(siteName)
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dashboard · ${safeTitle}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #050811;
      --panel: rgba(14, 21, 38, 0.82);
      --panel-solid: #0f172a;
      --line: rgba(255, 255, 255, 0.1);
      --text: #eef3ff;
      --dim: #97a6c4;
      --accent: #ff8a3d;
      --blue: #58a6ff;
      --green: #3fb950;
      --red: #f85149;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      background:
        radial-gradient(900px 480px at 10% 0%, rgba(255, 138, 61, 0.11), transparent 60%),
        radial-gradient(900px 480px at 90% 10%, rgba(88, 166, 255, 0.11), transparent 60%),
        var(--bg);
      color: var(--text);
      min-height: 100vh;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 20;
      backdrop-filter: blur(18px);
      background: rgba(5, 8, 17, 0.85);
      border-bottom: 1px solid var(--line);
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 16px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 12px var(--accent); }
    .user-bar { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--dim); }
    .wrap { max-width: 1260px; margin: 0 auto; padding: 22px; }
    .tabs {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 20px;
      border-bottom: 1px solid var(--line);
      padding-bottom: 12px;
    }
    .tab-btn {
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--dim);
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
    }
    .tab-btn:hover { color: var(--text); background: rgba(255, 255, 255, 0.05); }
    .tab-btn.active {
      color: var(--text);
      background: rgba(255, 138, 61, 0.14);
      border-color: rgba(255, 138, 61, 0.35);
    }
    .panel { display: none; }
    .panel.active { display: block; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 18px;
      margin-bottom: 18px;
    }
    .kpi-label { font-size: 12px; color: var(--dim); text-transform: uppercase; letter-spacing: 0.06em; }
    .kpi-val { font-size: 28px; font-weight: 700; margin-top: 6px; }
    h2 { margin: 0 0 14px; font-size: 18px; }
    h3 { margin: 0 0 10px; font-size: 15px; color: var(--dim); }
    .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: end; margin-bottom: 14px; }
    .field { display: flex; flex-direction: column; gap: 5px; min-width: 150px; flex: 1; }
    label { font-size: 12px; color: var(--dim); }
    input, select, textarea {
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: rgba(5, 8, 17, 0.72);
      color: var(--text);
      font-size: 13px;
      font-family: inherit;
    }
    .btn {
      padding: 9px 14px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: rgba(255, 255, 255, 0.06);
      color: var(--text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary {
      background: linear-gradient(135deg, #ff8a3d, #ff6347);
      color: #090d16;
      border: 0;
    }
    .btn-danger {
      border-color: rgba(248, 81, 73, 0.4);
      color: #ff9c97;
      background: rgba(248, 81, 73, 0.1);
    }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--line); vertical-align: middle; }
    th { color: var(--dim); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; }
    .table-wrap { overflow-x: auto; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      background: rgba(255, 255, 255, 0.06);
      padding: 2px 6px;
      border-radius: 6px;
    }
    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--line);
    }
    .pill-ok { color: #7ee787; border-color: rgba(63, 185, 80, 0.4); background: rgba(63, 185, 80, 0.1); }
    .pill-off { color: #ff9c97; border-color: rgba(248, 81, 73, 0.4); background: rgba(248, 81, 73, 0.1); }
    .pill-warn { color: #f2cc60; border-color: rgba(242, 204, 96, 0.4); background: rgba(242, 204, 96, 0.1); }
    .toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      padding: 11px 16px;
      border-radius: 10px;
      background: var(--panel-solid);
      border: 1px solid var(--accent);
      color: var(--text);
      font-size: 13px;
      display: none;
      z-index: 50;
    }
    .toast.show { display: block; }
    pre {
      background: rgba(5, 8, 17, 0.85);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 12px;
      overflow-x: auto;
      font-size: 12px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand"><span class="dot"></span> <span id="site-title">${safeTitle}</span></div>
    <div class="user-bar">
      <span>Signed in as <strong>${safeUser}</strong></span>
      <button class="btn btn-sm" id="refresh-btn">Refresh</button>
      <button class="btn btn-sm btn-danger" id="logout-btn">Logout</button>
    </div>
  </header>

  <div class="wrap">
    <nav class="tabs" aria-label="Dashboard sections">
      <button class="tab-btn active" data-tab="overview">Overview</button>
      <button class="tab-btn" data-tab="keys">API Keys</button>
      <button class="tab-btn" data-tab="versions">Software Versions</button>
      <button class="tab-btn" data-tab="ai">AI Prompts &amp; Langs</button>
      <button class="tab-btn" data-tab="licenses">Licenses &amp; Requests</button>
      <button class="tab-btn" data-tab="telemetry">Telemetry &amp; Feedback</button>
      <button class="tab-btn" data-tab="settings">Settings</button>
    </nav>

    <section id="tab-overview" class="panel active">
      <div class="grid" id="kpi-grid"></div>
      <div class="card">
        <h2>Koneksi Aplikasi Desktop PhoeniXServ</h2>
        <p style="color:var(--dim);font-size:13px;margin-top:0">
          Setel Base URL dan Internal API Key di <strong>Settings → Licenses / Internal API</strong> pada aplikasi PhoeniXServ atau melalui environment variable:
        </p>
        <pre id="connect-snippet"></pre>
      </div>
    </section>

    <section id="tab-keys" class="panel">
      <div class="card">
        <h2>Buat API Key Baru</h2>
        <form id="key-form" class="row">
          <div class="field"><label>Label / Nama</label><input id="key-name" required placeholder="Desktop Prod / Team Key" /></div>
          <div class="field"><label>Scopes (comma-separated)</label><input id="key-scopes" value="*" placeholder="*, versions, ai, license, telemetry" /></div>
          <button class="btn btn-primary" type="submit">Generate API Key</button>
        </form>
      </div>
      <div class="card">
        <h2>Daftar API Key</h2>
        <div class="table-wrap"><table><thead><tr><th>Nama</th><th>API Key</th><th>Scopes</th><th>Usage</th><th>Status</th><th>Aksi</th></tr></thead><tbody id="keys-tbody"></tbody></table></div>
      </div>
    </section>

    <section id="tab-versions" class="panel">
      <div class="card">
        <h2>Tambah / Update Versi Software</h2>
        <form id="ver-form" class="row">
          <div class="field"><label>Module (app)</label><input id="ver-app" required placeholder="caddy / apache / php / nginx" /></div>
          <div class="field"><label>OS</label><select id="ver-os"><option value="linux">linux</option><option value="mac">mac</option><option value="win">win</option></select></div>
          <div class="field"><label>Arch</label><select id="ver-arch"><option value="x86">x86</option><option value="arm">arm</option></select></div>
          <div class="field"><label>Version</label><input id="ver-version" required placeholder="2.9.1" /></div>
          <div class="field"><label>Major (mVersion)</label><input id="ver-mversion" required placeholder="2.9" /></div>
          <div class="field" style="flex:2;min-width:240px"><label>Download URL</label><input id="ver-url" required placeholder="https://..." /></div>
          <button class="btn btn-primary" type="submit">Simpan Versi</button>
        </form>
      </div>
      <div class="card">
        <h2>Katalog Versi Lengkap (Caddy, Apache, PHP, Nginx, DB, dll)</h2>
        <div class="row">
          <div class="field"><label>Filter Module</label><input id="filter-app" placeholder="contoh: caddy, apache, php" /></div>
          <div class="field"><label>Filter OS</label><select id="filter-os"><option value="">Semua OS</option><option value="linux">linux</option><option value="mac">mac</option><option value="win">win</option></select></div>
          <div class="field"><label>Filter Arch</label><select id="filter-arch"><option value="">Semua Arch</option><option value="x86">x86</option><option value="arm">arm</option></select></div>
        </div>
        <div class="table-wrap"><table><thead><tr><th>Module</th><th>OS / Arch</th><th>Version</th><th>Major</th><th>Download URL</th><th>Status</th><th>Aksi</th></tr></thead><tbody id="ver-tbody"></tbody></table></div>
      </div>
    </section>

    <section id="tab-ai" class="panel">
      <div class="card">
        <h2>AI Languages</h2>
        <form id="lang-form" class="row">
          <div class="field"><label>Code</label><input id="lang-code" required placeholder="id" /></div>
          <div class="field"><label>Nama Bahasa</label><input id="lang-name" required placeholder="Bahasa Indonesia" /></div>
          <button class="btn btn-primary" type="submit">Tambah Bahasa</button>
        </form>
        <div class="table-wrap"><table><thead><tr><th>Code</th><th>Nama</th><th>Aksi</th></tr></thead><tbody id="lang-tbody"></tbody></table></div>
      </div>
      <div class="card">
        <h2>AI Prompts</h2>
        <form id="prompt-form" class="row">
          <div class="field"><label>Judul</label><input id="prompt-title" required placeholder="Nginx Debug" /></div>
          <div class="field"><label>Kategori</label><input id="prompt-cat" required placeholder="Server" /></div>
          <div class="field" style="flex:2"><label>Prompt</label><input id="prompt-body" required placeholder="Analyze config..." /></div>
          <button class="btn btn-primary" type="submit">Tambah Prompt</button>
        </form>
        <div class="table-wrap"><table><thead><tr><th>Judul</th><th>Kategori</th><th>Prompt</th><th>Aksi</th></tr></thead><tbody id="prompt-tbody"></tbody></table></div>
      </div>
    </section>

    <section id="tab-licenses" class="panel">
      <div class="card">
        <h2>Terbitkan Lisensi Perangkat (Internal)</h2>
        <form id="lic-form" class="row">
          <div class="field"><label>Machine UUID</label><input id="lic-uuid" required placeholder="UUID perangkat dari PhoeniXServ" /></div>
          <div class="field"><label>Label / Pemilik</label><input id="lic-label" placeholder="Laptop Dev / Tim" /></div>
          <button class="btn btn-primary" type="submit">Issue License</button>
        </form>
        <div class="table-wrap"><table><thead><tr><th>License Code</th><th>Machine UUID</th><th>Label</th><th>Status</th><th>Aksi</th></tr></thead><tbody id="lic-tbody"></tbody></table></div>
      </div>
      <div class="card">
        <h2>Permintaan Aktivasi dari Aplikasi</h2>
        <div class="table-wrap"><table><thead><tr><th>UUID</th><th>Pesan</th><th>Status</th><th>Waktu</th><th>Aksi</th></tr></thead><tbody id="req-tbody"></tbody></table></div>
      </div>
    </section>

    <section id="tab-telemetry" class="panel">
      <div class="card">
        <h2>App Check-ins (/api/app/start)</h2>
        <div class="table-wrap"><table><thead><tr><th>UUID</th><th>OS</th><th>Version</th><th>Waktu</th></tr></thead><tbody id="tel-tbody"></tbody></table></div>
      </div>
      <div class="card">
        <h2>Feedback Pengguna (/api/app/feedback_app)</h2>
        <div class="table-wrap"><table><thead><tr><th>UUID</th><th>Isi</th><th>Status</th><th>Waktu</th></tr></thead><tbody id="fb-tbody"></tbody></table></div>
      </div>
    </section>

    <section id="tab-settings" class="panel">
      <div class="card">
        <h2>Pengaturan Portal &amp; Keamanan API</h2>
        <form id="settings-form" class="row">
          <div class="field"><label>Nama Portal</label><input id="set-sitename" /></div>
          <div class="field"><label>Public Base URL</label><input id="set-baseurl" /></div>
          <div class="field"><label>Wajibkan API Key untuk Endpoint App</label><select id="set-reqkey"><option value="true">Ya (Wajib X-API-Key / Bearer)</option><option value="false">Tidak (Mode Terbuka)</option></select></div>
          <button class="btn btn-primary" type="submit">Simpan Pengaturan</button>
        </form>
      </div>
      <div class="card">
        <h2>Backup / Export State JSON</h2>
        <button class="btn" id="export-btn">Download Backup JSON</button>
      </div>
    </section>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let STATE = null;
    const toast = (msg) => {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      setTimeout(() => el.classList.remove('show'), 2600);
    };
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    async function api(url, opts = {}) {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        ...opts
      });
      if (res.status === 401) {
        window.location.assign('/login');
        throw new Error('Unauthorized');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Request failed');
      return data;
    }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      });
    });

    function renderAll() {
      if (!STATE) return;
      document.getElementById('site-title').textContent = STATE.settings.siteName;
      const modulesCount = new Set(STATE.versions.map((v) => v.app)).size;
      const activeKeys = STATE.apiKeys.filter((k) => k.active).length;
      const pendingReq = STATE.activationRequests.filter((r) => r.status === 'pending').length;

      document.getElementById('kpi-grid').innerHTML = [
        ['API Keys Aktif', activeKeys + ' / ' + STATE.apiKeys.length],
        ['Module Software', modulesCount],
        ['Total Versi', STATE.versions.length],
        ['AI Prompts', STATE.aiPrompts.length],
        ['Lisensi Aktif', STATE.licenses.filter((l) => l.active).length],
        ['Request Pending', pendingReq]
      ].map(([k, v]) => '<div class="card"><div class="kpi-label">' + esc(k) + '</div><div class="kpi-val">' + esc(v) + '</div></div>').join('');

      const origin = window.location.origin;
      const sampleKey = (STATE.apiKeys.find((k) => k.active) || {}).key || '<BUAT_API_KEY_DI_TAB_API_KEYS>';
      document.getElementById('connect-snippet').textContent =
        'PHOENIXSERV_API_URL=' + origin + '\\n' +
        'PHOENIXSERV_API_KEY=' + sampleKey + '\\n\\n' +
        '# Contoh test POST /api/version/fetch (caddy / apache / php):\\n' +
        'curl -X POST ' + origin + '/api/version/fetch \\\\\\n' +
        '  -H "Content-Type: application/json" \\\\\\n' +
        '  -H "X-API-Key: ' + sampleKey + '" \\\\\\n' +
        '  -d \\'{"app":"caddy","os":"linux","arch":"x86"}\\'';

      document.getElementById('keys-tbody').innerHTML = STATE.apiKeys.map((k) =>
        '<tr>' +
        '<td><strong>' + esc(k.name) + '</strong></td>' +
        '<td><code>' + esc(k.key) + '</code> <button class="btn btn-sm" data-copy-key="' + esc(k.key) + '">Copy</button></td>' +
        '<td>' + esc((k.scopes || []).join(', ')) + '</td>' +
        '<td>' + esc(k.requestCount || 0) + '</td>' +
        '<td><span class="pill ' + (k.active ? 'pill-ok' : 'pill-off') + '">' + (k.active ? 'Active' : 'Disabled') + '</span></td>' +
        '<td>' +
          '<button class="btn btn-sm" data-toggle-key="' + esc(k.id) + '">' + (k.active ? 'Disable' : 'Enable') + '</button> ' +
          '<button class="btn btn-sm btn-danger" data-del-key="' + esc(k.id) + '">Revoke</button>' +
        '</td>' +
        '</tr>'
      ).join('') || '<tr><td colspan="6" style="color:var(--dim)">Belum ada API key. Buat satu di atas.</td></tr>';

      renderVersions();

      document.getElementById('lang-tbody').innerHTML = STATE.aiLangs.map((l) =>
        '<tr><td><code>' + esc(l.code) + '</code></td><td>' + esc(l.name) + '</td><td><button class="btn btn-sm btn-danger" data-del-lang="' + esc(l.id) + '">Hapus</button></td></tr>'
      ).join('');
      document.getElementById('prompt-tbody').innerHTML = STATE.aiPrompts.map((p) =>
        '<tr><td><strong>' + esc(p.title) + '</strong></td><td>' + esc(p.category) + '</td><td>' + esc(p.prompt) + '</td><td><button class="btn btn-sm btn-danger" data-del-prompt="' + esc(p.id) + '">Hapus</button></td></tr>'
      ).join('');

      document.getElementById('lic-tbody').innerHTML = STATE.licenses.map((l) =>
        '<tr><td><code>' + esc(l.license) + '</code></td><td><code>' + esc(l.uuid) + '</code></td><td>' + esc(l.label || '-') + '</td><td><span class="pill ' + (l.active ? 'pill-ok' : 'pill-off') + '">' + (l.active ? 'Active' : 'Revoked') + '</span></td><td><button class="btn btn-sm btn-danger" data-del-lic="' + esc(l.id) + '">Revoke</button></td></tr>'
      ).join('') || '<tr><td colspan="5" style="color:var(--dim)">Belum ada lisensi perangkat.</td></tr>';

      document.getElementById('req-tbody').innerHTML = STATE.activationRequests.map((r) =>
        '<tr><td><code>' + esc(r.uuid) + '</code></td><td>' + esc(r.message) + '</td><td><span class="pill ' + (r.status === 'approved' ? 'pill-ok' : r.status === 'rejected' ? 'pill-off' : 'pill-warn') + '">' + esc(r.status) + '</span></td><td>' + esc(r.createdAt) + '</td><td>' +
        (r.status === 'pending' ? '<button class="btn btn-sm btn-primary" data-req-approve="' + esc(r.id) + '">Approve</button> <button class="btn btn-sm btn-danger" data-req-reject="' + esc(r.id) + '">Reject</button>' : '-') +
        '</td></tr>'
      ).join('') || '<tr><td colspan="5" style="color:var(--dim)">Belum ada permintaan aktivasi.</td></tr>';

      document.getElementById('tel-tbody').innerHTML = STATE.telemetry.slice(0, 50).map((t) =>
        '<tr><td><code>' + esc(t.uuid) + '</code></td><td>' + esc(t.os) + '</td><td>' + esc(t.version) + '</td><td>' + esc(t.createdAt) + '</td></tr>'
      ).join('') || '<tr><td colspan="4" style="color:var(--dim)">Belum ada check-in aplikasi.</td></tr>';

      document.getElementById('fb-tbody').innerHTML = STATE.feedback.slice(0, 50).map((f) =>
        '<tr><td><code>' + esc(f.uuid) + '</code></td><td><code>' + esc(JSON.stringify(f.payload)) + '</code></td><td>' + esc(f.status) + '</td><td>' + esc(f.createdAt) + '</td></tr>'
      ).join('') || '<tr><td colspan="4" style="color:var(--dim)">Belum ada feedback.</td></tr>';

      document.getElementById('set-sitename').value = STATE.settings.siteName;
      document.getElementById('set-baseurl').value = STATE.settings.publicBaseUrl;
      document.getElementById('set-reqkey').value = String(STATE.settings.requireApiKey);
    }

    function renderVersions() {
      if (!STATE) return;
      const qApp = document.getElementById('filter-app').value.trim().toLowerCase();
      const qOs = document.getElementById('filter-os').value;
      const qArch = document.getElementById('filter-arch').value;
      const items = STATE.versions.filter((v) =>
        (!qApp || v.app.toLowerCase().includes(qApp) || v.version.toLowerCase().includes(qApp)) &&
        (!qOs || v.os === qOs) &&
        (!qArch || v.arch === qArch)
      );
      document.getElementById('ver-tbody').innerHTML = items.map((v) =>
        '<tr>' +
        '<td><strong>' + esc(v.app) + '</strong></td>' +
        '<td><code>' + esc(v.os) + '/' + esc(v.arch) + '</code></td>' +
        '<td>' + esc(v.version) + '</td>' +
        '<td>' + esc(v.mVersion) + '</td>' +
        '<td style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><a href="' + esc(v.url) + '" target="_blank" rel="noopener" style="color:var(--blue)">' + esc(v.url) + '</a></td>' +
        '<td><span class="pill ' + (v.enabled ? 'pill-ok' : 'pill-off') + '">' + (v.enabled ? 'Enabled' : 'Hidden') + '</span></td>' +
        '<td>' +
          '<button class="btn btn-sm" data-toggle-ver="' + esc(v.id) + '">' + (v.enabled ? 'Hide' : 'Show') + '</button> ' +
          '<button class="btn btn-sm btn-danger" data-del-ver="' + esc(v.id) + '">Hapus</button>' +
        '</td>' +
        '</tr>'
      ).join('') || '<tr><td colspan="7" style="color:var(--dim)">Tidak ada versi yang cocok dengan filter.</td></tr>';
    }

    async function loadState() {
      STATE = await api('/api/admin/state');
      renderAll();
    }

    document.getElementById('refresh-btn').addEventListener('click', () => loadState().then(() => toast('Data diperbarui')));
    document.getElementById('logout-btn').addEventListener('click', async () => {
      await fetch('/api/admin/logout', { method: 'POST' });
      window.location.assign('/login');
    });

    ['filter-app', 'filter-os', 'filter-arch'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderVersions);
      document.getElementById(id).addEventListener('change', renderVersions);
    });

    document.getElementById('key-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const scopes = document.getElementById('key-scopes').value.split(',').map((s) => s.trim()).filter(Boolean);
      await api('/api/admin/keys', {
        method: 'POST',
        body: JSON.stringify({ name: document.getElementById('key-name').value.trim(), scopes: scopes.length ? scopes : ['*'] })
      });
      document.getElementById('key-name').value = '';
      await loadState();
      toast('API Key berhasil dibuat');
    });

    document.getElementById('ver-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/api/admin/versions', {
        method: 'POST',
        body: JSON.stringify({
          app: document.getElementById('ver-app').value.trim().toLowerCase(),
          os: document.getElementById('ver-os').value,
          arch: document.getElementById('ver-arch').value,
          version: document.getElementById('ver-version').value.trim(),
          mVersion: document.getElementById('ver-mversion').value.trim(),
          url: document.getElementById('ver-url').value.trim()
        })
      });
      await loadState();
      toast('Versi software disimpan');
    });

    document.getElementById('lang-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/api/admin/ai/langs', {
        method: 'POST',
        body: JSON.stringify({ code: document.getElementById('lang-code').value.trim(), name: document.getElementById('lang-name').value.trim() })
      });
      await loadState();
      toast('Bahasa AI ditambahkan');
    });

    document.getElementById('prompt-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/api/admin/ai/prompts', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('prompt-title').value.trim(),
          category: document.getElementById('prompt-cat').value.trim(),
          prompt: document.getElementById('prompt-body').value.trim()
        })
      });
      await loadState();
      toast('Prompt AI ditambahkan');
    });

    document.getElementById('lic-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/api/admin/licenses', {
        method: 'POST',
        body: JSON.stringify({ uuid: document.getElementById('lic-uuid').value.trim(), label: document.getElementById('lic-label').value.trim() })
      });
      await loadState();
      toast('Lisensi diterbitkan');
    });

    document.getElementById('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          siteName: document.getElementById('set-sitename').value.trim(),
          publicBaseUrl: document.getElementById('set-baseurl').value.trim(),
          requireApiKey: document.getElementById('set-reqkey').value === 'true'
        })
      });
      await loadState();
      toast('Pengaturan disimpan');
    });

    document.getElementById('export-btn').addEventListener('click', () => {
      window.open('/api/admin/export', '_blank');
    });

    document.body.addEventListener('click', async (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (t.dataset.copyKey) {
        await navigator.clipboard.writeText(t.dataset.copyKey);
        toast('API Key disalin');
      } else if (t.dataset.toggleKey) {
        await api('/api/admin/keys/' + t.dataset.toggleKey, { method: 'PATCH', body: JSON.stringify({ toggle: true }) });
        await loadState();
      } else if (t.dataset.delKey) {
        await api('/api/admin/keys/' + t.dataset.delKey, { method: 'DELETE' });
        await loadState();
      } else if (t.dataset.toggleVer) {
        await api('/api/admin/versions/' + t.dataset.toggleVer, { method: 'PATCH', body: JSON.stringify({ toggle: true }) });
        await loadState();
      } else if (t.dataset.delVer) {
        await api('/api/admin/versions/' + t.dataset.delVer, { method: 'DELETE' });
        await loadState();
      } else if (t.dataset.delLang) {
        await api('/api/admin/ai/langs/' + t.dataset.delLang, { method: 'DELETE' });
        await loadState();
      } else if (t.dataset.delPrompt) {
        await api('/api/admin/ai/prompts/' + t.dataset.delPrompt, { method: 'DELETE' });
        await loadState();
      } else if (t.dataset.delLic) {
        await api('/api/admin/licenses/' + t.dataset.delLic, { method: 'DELETE' });
        await loadState();
      } else if (t.dataset.reqApprove) {
        await api('/api/admin/requests/' + t.dataset.reqApprove + '/decision', { method: 'POST', body: JSON.stringify({ decision: 'approved' }) });
        await loadState();
      } else if (t.dataset.reqReject) {
        await api('/api/admin/requests/' + t.dataset.reqReject + '/decision', { method: 'POST', body: JSON.stringify({ decision: 'rejected' }) });
        await loadState();
      }
    });

    loadState().catch((err) => toast(err.message));
  </script>
</body>
</html>`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
