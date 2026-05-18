# Codex Proxy

A localhost proxy for OpenAI Codex CLI that manages multiple Gmail/OpenAI accounts with automatic rotation and failover. When one account hits its quota limit, the proxy automatically switches to the next available account — no manual intervention needed.


```
Codex CLI ──► Codex Proxy (localhost:4000) ──► OpenAI API
                      │
               Picks best account
               Auto-rotates on quota limit
               Refreshes tokens automatically
```

---

## Requirements

- **Node.js** v18 or higher
- **OpenAI Codex CLI** installed (`npm i -g @openai/codex`)
- One or more **Gmail/OpenAI accounts** with ChatGPT access

---

## Setup

### 1. Install

```bash
git clone https://github.com/FF-Rohman/codex_proxy_server.git
cd codex-proxy
npm install
```

### 2. Configure Codex CLI Profile

This creates a `proxy` profile in Codex so it routes through your proxy:

```bash
# Add this to your Codex config (one-time setup)
cat >> ~/.codex/config.toml << 'EOF'

[profiles.proxy]
openai_base_url = "http://localhost:4000/v1/"
EOF
```

### 3. Start the Proxy

```bash
npm start
```

You should see:

```
Codex Proxy running on http://localhost:4000
Dashboard: http://localhost:4000
Proxy endpoint: http://localhost:4000/v1/
Accounts: 0 (0 enabled)
Mode: API Keys
Strategy: round-robin
```

### 4. Import Your Gmail Accounts

You need to login to each Gmail account in Codex, then import the session into the proxy. Repeat this for every account you want to add (up to 10):

**Terminal A** (keep the proxy running here):
```bash
npm start
```

**Terminal B** (import accounts here):
```bash
# Login with your first Gmail account
codex logout
codex login
# → Browser opens → login with gmail1@gmail.com → close browser

# Now import this account into the proxy
# Go to http://localhost:4000 → Accounts tab → click "Import from Codex"

# Login with your second Gmail account
codex logout
codex login
# → Browser opens → login with gmail2@gmail.com → close browser

# Import again
# Go to http://localhost:4000 → Accounts tab → click "Import from Codex"

# Repeat for all your accounts...
```

Each imported account appears in the dashboard with its email, plan type, and status.

### 5. Use Codex Through the Proxy

```bash
codex --profile proxy
```

That's it. Codex now routes through your proxy with automatic account rotation.

---

## Dashboard

Open **http://localhost:4000** in your browser.

### Tabs

| Tab | What It Shows |
|-----|--------------|
| **Dashboard** | Overview — total accounts, available, rate limited, request count, current mode |
| **Accounts** | All imported Gmail accounts with toggle, plan type, status, request stats, operations |
| **Logs** | Full request history — method, path, model, which account handled it, status, latency |
| **Settings** | Rotation strategy selector, proxy endpoint info, Codex CLI setup reference |

### Account Table

Each account row shows:

- **Toggle** — enable/disable the account
- **Email** — the Gmail address
- **Source** — OAUTH (imported from Codex login)
- **Plan** — FREE, PLUS, PRO, or TEAM
- **Requests** — total requests handled by this account
- **Status** — OK (green), Limited (red), or Disabled (gray)
- **Operations** — refresh token, remove account

---

## How It Works

### Request Flow

```
1. You run: codex --profile proxy "fix the bug"
2. Codex sends the request to localhost:4000/v1/chat/completions
3. Proxy receives the request
4. Proxy picks the best available account (based on strategy)
5. Proxy injects that account's OAuth access token
6. Proxy forwards the request to api.openai.com
7. OpenAI responds → proxy forwards the response back to Codex
```

### Auto-Failover (Rate Limit Rotation)

This is the core feature:

```
Request comes in
  → Proxy picks Account #1
  → Forwards to OpenAI
  → Response: 429 (quota exceeded)?
     YES → Mark Account #1 as rate-limited (with cooldown timer)
         → Immediately retry with Account #2
         → Account #2 also 429?
            → Retry with Account #3
            → Up to 4 total attempts
         → Account #2 works? Return response to Codex ✓
     NO  → Return response to Codex ✓

  → After cooldown expires, Account #1 automatically re-enters rotation
```

The proxy detects these as "quota exceeded":
- HTTP 429 (rate limited)
- HTTP 402/403 with "quota", "billing", or "exceeded" in the response body

### Rotation Strategies

| Strategy | Behavior |
|----------|----------|
| **Round Robin** (default) | Cycles through accounts sequentially: #1, #2, #3, #1, #2... |
| **Least Used** | Always picks the account with the fewest total requests |
| **Failover Priority** | Uses Account #1 until it's limited, then #2, then #3, etc. |

Change the strategy in the dashboard Settings tab.

### Token Management

- **Access tokens** expire (usually after ~10 days)
- The proxy **automatically refreshes** tokens before they expire using the refresh token
- If auto-refresh fails, click the refresh button (↻) in the Accounts tab
- If refresh still fails, re-import the account: `codex logout` → `codex login` → "Import from Codex"

### API Key Fallback

If no OAuth accounts are available, the proxy falls back to API keys (`sk-...`). You can add API keys in the Accounts tab under "API Keys (Fallback)". These use your OpenAI API credit balance (separate from ChatGPT subscription).

---

## File Structure

```
codex-proxy/
├── package.json
├── bin/
│   └── cli.js                    # CLI: start/stop/status commands
├── src/
│   ├── index.js                  # Entry point
│   ├── server.js                 # Express app setup
│   ├── config.js                 # Config file I/O
│   ├── constants.js              # Port, URLs, defaults
│   ├── account-manager/
│   │   └── index.js              # OAuth account CRUD, token refresh, rotation
│   ├── key-manager/
│   │   ├── index.js              # API key CRUD, selection, health tracking
│   │   ├── strategies.js         # Round-robin, least-used, failover
│   │   └── rate-tracker.js       # Per-key rate limit state
│   ├── proxy/
│   │   ├── handler.js            # Request forwarding, 429 detection, retry
│   │   └── streaming.js          # SSE streaming passthrough
│   ├── dashboard/
│   │   ├── routes.js             # Dashboard REST API
│   │   └── public/               # Frontend (HTML/CSS/JS)
│   └── utils/
│       ├── logger.js             # Colored console logger
│       └── request-log.js        # In-memory request history
└── tests/
    └── key-manager.test.js       # Unit tests
```

### Data Storage

All data is stored in `~/.codex-proxy/`:

| File | Content |
|------|---------|
| `accounts.json` | OAuth account tokens, emails, stats |
| `keys.json` | API keys and stats |
| `config.json` | Strategy and proxy settings |

---

## CLI Usage

```bash
# Start proxy in foreground
npm start

# Start proxy in background (daemon)
node bin/cli.js start

# Check status
node bin/cli.js status

# Stop background proxy
node bin/cli.js stop

# Add API key via CLI
node bin/cli.js add-key sk-your-key-here "my-key-name"

# List all keys
node bin/cli.js list-keys
```

---

## API Endpoints

### Proxy (forward to OpenAI)

| Method | Path | Description |
|--------|------|-------------|
| `*` | `/v1/*` | Proxied to api.openai.com with account/key rotation |

### Dashboard API

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/accounts` | List all OAuth accounts |
| `POST` | `/api/accounts/import` | Import current Codex login session |
| `PATCH` | `/api/accounts/:id/toggle` | Enable/disable an account |
| `POST` | `/api/accounts/:id/refresh` | Refresh account's OAuth token |
| `DELETE` | `/api/accounts/:id` | Remove an account |
| `GET` | `/api/keys` | List all API keys |
| `POST` | `/api/keys` | Add an API key |
| `DELETE` | `/api/keys/:id` | Remove an API key |
| `GET` | `/api/stats` | Combined stats |
| `GET` | `/api/logs` | Recent request logs |
| `PUT` | `/api/strategy` | Change rotation strategy |
| `GET` | `/health` | Health check with full status |

---

## Quick Reference

```bash
# One-time setup
npm install
cat >> ~/.codex/config.toml << 'EOF'

[profiles.proxy]
openai_base_url = "http://localhost:4000/v1/"
EOF

# Daily usage
npm start                      # Terminal 1: start proxy
codex --profile proxy          # Terminal 2: use Codex through proxy

# Import new account
codex logout && codex login    # Login with new Gmail
# → Dashboard → Accounts → "Import from Codex"
```

---

## Troubleshooting

**Codex not using the proxy?**
Run `codex --profile proxy` — the `--profile proxy` flag is required. Without it, Codex goes directly to OpenAI.

**"Quota exceeded" on all accounts?**
All imported accounts have hit their limits. Wait for quota to reset, or import more accounts.

**Token refresh failed?**
Re-import: `codex logout` → `codex login` (with that Gmail) → "Import from Codex" in dashboard. This overwrites the old tokens.

**Port 4000 in use?**
Set a custom port: `CODEX_PROXY_PORT=5000 npm start`
Then update `~/.codex/config.toml` to match: `openai_base_url = "http://localhost:5000/v1/"`

**Dashboard not loading?**
Make sure you're opening `http://localhost:4000` (not https).

---

## License

MIT
# codex_proxy_server
