const API = '/api';

// ── Navigation ──
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', (e) => {
    e.preventDefault();
    switchPage(item.dataset.page);
  });
});

function switchPage(page) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelector(`[data-page="${page}"]`)?.classList.add('active');
  document.getElementById(`page-${page}`)?.classList.add('active');
  location.hash = page;
  if (page === 'logs') loadLogs();
  if (page === 'settings') loadSettings();
}

// ── API ──
async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts });
  return res.json();
}

// ── Toast notifications ──
function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ── Dashboard ──
async function loadDashboard() {
  const [stats, logs] = await Promise.all([api('/stats'), api('/logs?limit=10')]);
  document.getElementById('dash-accounts').textContent = stats.totalAccounts || 0;
  document.getElementById('dash-available').textContent = stats.availableAccounts || 0;
  document.getElementById('dash-limited').textContent = stats.rateLimitedAccounts || 0;
  document.getElementById('dash-requests').textContent = stats.totalRequests || 0;
  document.getElementById('dash-errors').textContent = stats.totalErrors || 0;
  document.getElementById('dash-mode').textContent = stats.mode === 'oauth' ? 'OAuth' : 'API Key';

  const tbody = document.getElementById('dash-recent-logs');
  tbody.innerHTML = logs.length === 0
    ? '<tr><td colspan="7" class="empty-row">No requests yet</td></tr>'
    : logs.map(renderLogRow7).join('');
}

// ── Accounts ──
async function loadAccounts() {
  const [accounts, stats] = await Promise.all([api('/accounts'), api('/accounts/stats')]);
  document.getElementById('acc-counter').textContent = `${stats.enabledAccounts}/${stats.totalAccounts}`;

  const instructions = document.getElementById('import-instructions');
  instructions.style.display = accounts.length === 0 ? 'block' : 'none';

  const tbody = document.getElementById('accounts-body');
  if (accounts.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-row">No accounts imported yet. Follow the steps above.</td></tr>';
    return;
  }

  tbody.innerHTML = accounts.map(a => {
    let statusClass, statusText;
    if (!a.enabled) {
      statusClass = 'status-disabled'; statusText = 'Disabled';
    } else if (a.rateLimited) {
      statusClass = 'status-limited'; statusText = `Limited (${a.cooldownRemaining}s)`;
    } else {
      statusClass = 'status-ok'; statusText = 'OK';
    }

    const planBadge = a.planType === 'go' ? 'PLUS'
      : a.planType === 'team' ? 'TEAM'
      : a.planType === 'pro' ? 'PRO'
      : a.planType?.toUpperCase() || 'FREE';

    return `<tr>
      <td>
        <label class="toggle-switch">
          <input type="checkbox" ${a.enabled ? 'checked' : ''} onchange="toggleAccount('${a.id}')">
          <span class="toggle-slider"></span>
        </label>
      </td>
      <td>${esc(a.email)}</td>
      <td><span class="badge badge-api">OAUTH</span></td>
      <td><span class="badge badge-free">${planBadge}</span></td>
      <td>${a.stats.requests}</td>
      <td><span class="status-indicator ${statusClass}"><span class="dot"></span>${statusText}</span></td>
      <td>
        <div class="ops-buttons">
          <button class="btn-icon" title="Refresh token" onclick="refreshAccount('${a.id}')">&#x21bb;</button>
          <button class="btn-icon danger" title="Remove" onclick="removeAccount('${a.id}')">&#x1D5B;</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

async function importFromCodex() {
  try {
    const res = await fetch(`${API}/accounts/import`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Import failed', 'error');
      return;
    }
    toast(`Imported: ${data.email} (${data.planType})`);
    refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
}


async function toggleAccount(id) {
  await fetch(`${API}/accounts/${id}/toggle`, { method: 'PATCH' });
  refresh();
}

async function removeAccount(id) {
  if (!confirm('Remove this account?')) return;
  await fetch(`${API}/accounts/${id}`, { method: 'DELETE' });
  refresh();
}

async function refreshAccount(id) {
  toast('Refreshing token...');
  const data = await api(`/accounts/${id}/refresh`, { method: 'POST' });
  if (data.ok) {
    toast('Token refreshed');
  } else {
    toast('Refresh failed — try re-importing', 'error');
  }
  loadAccounts();
}

// ── API Keys (fallback) ──
async function loadKeys() {
  const keys = await api('/keys');
  const tbody = document.getElementById('keys-body');
  if (keys.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-row">No API keys</td></tr>';
    return;
  }
  tbody.innerHTML = keys.map(k => {
    let statusClass, statusText;
    if (!k.enabled) { statusClass = 'status-disabled'; statusText = 'Disabled'; }
    else if (k.rateLimited) { statusClass = 'status-limited'; statusText = 'Limited'; }
    else { statusClass = 'status-ok'; statusText = 'OK'; }

    return `<tr>
      <td><label class="toggle-switch"><input type="checkbox" ${k.enabled ? 'checked' : ''} onchange="toggleKey('${k.id}')"><span class="toggle-slider"></span></label></td>
      <td>${esc(k.name)}</td>
      <td><span class="key-preview">${esc(k.keyPreview)}</span></td>
      <td>${k.stats.requests}</td>
      <td><span class="status-indicator ${statusClass}"><span class="dot"></span>${statusText}</span></td>
      <td><button class="btn-icon danger" onclick="deleteKey('${k.id}')">&#x1D5B;</button></td>
    </tr>`;
  }).join('');
}

async function addApiKey() {
  const keyInput = document.getElementById('apikey-input');
  const nameInput = document.getElementById('apikey-name');
  if (!keyInput.value) return;
  const res = await fetch(`${API}/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: keyInput.value, name: nameInput.value }),
  });
  const data = await res.json();
  if (!res.ok) { toast(data.error, 'error'); return; }
  keyInput.value = ''; nameInput.value = '';
  toast(`Key added: ${data.name}`);
  loadKeys();
}

async function toggleKey(id) {
  await fetch(`${API}/keys/${id}/toggle`, { method: 'PATCH' });
  loadKeys();
}

async function deleteKey(id) {
  if (!confirm('Delete this key?')) return;
  await fetch(`${API}/keys/${id}`, { method: 'DELETE' });
  loadKeys();
}

// ── Logs ──
async function loadLogs() {
  const logs = await api('/logs?limit=200');
  const tbody = document.getElementById('logs-body');
  tbody.innerHTML = logs.length === 0
    ? '<tr><td colspan="8" class="empty-row">No logs yet</td></tr>'
    : logs.map(renderLogRow8).join('');
}

async function clearLogs() {
  await fetch(`${API}/logs`, { method: 'DELETE' });
  loadLogs();
}

function renderLogRow7(l) {
  const time = new Date(l.timestamp).toLocaleTimeString();
  const sc = l.status < 300 ? 'log-status-2xx' : l.status < 500 ? 'log-status-4xx' : 'log-status-5xx';
  return `<tr><td>${time}</td><td>${l.method}</td><td>${esc(l.path)}</td><td>${esc(l.model)}</td><td>${esc(l.keyName)}</td><td><span class="log-status ${sc}">${l.status}</span></td><td>${l.duration}ms</td></tr>`;
}

function renderLogRow8(l) {
  const time = new Date(l.timestamp).toLocaleTimeString();
  const sc = l.status < 300 ? 'log-status-2xx' : l.status < 500 ? 'log-status-4xx' : 'log-status-5xx';
  const info = l.streaming ? 'stream' : (l.error || '-');
  return `<tr><td>${time}</td><td>${l.method}</td><td>${esc(l.path)}</td><td>${esc(l.model)}</td><td>${esc(l.keyName)}</td><td><span class="log-status ${sc}">${l.status}</span></td><td>${l.duration}ms</td><td>${esc(info)}</td></tr>`;
}

// ── Settings ──
async function loadSettings() {
  const s = await api('/settings');
  document.querySelectorAll('input[name="strategy"]').forEach(r => { r.checked = r.value === s.strategy; });
}

document.getElementById('strategy-options').addEventListener('change', async (e) => {
  if (e.target.name === 'strategy') {
    await fetch(`${API}/strategy`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ strategy: e.target.value }) });
    toast(`Strategy: ${e.target.value}`);
  }
});

// ── Utilities ──
function esc(s) { if (s == null) return '-'; const el = document.createElement('span'); el.textContent = String(s); return el.innerHTML; }

function refresh() {
  loadDashboard();
  loadAccounts();
  loadKeys();
}

const startPage = location.hash.replace('#', '') || 'dashboard';
if (startPage !== 'dashboard') switchPage(startPage);

window.addEventListener('hashchange', () => {
  const page = location.hash.replace('#', '') || 'dashboard';
  switchPage(page);
});

refresh();
setInterval(refresh, 5000);
