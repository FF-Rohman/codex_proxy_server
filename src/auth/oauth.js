import { randomBytes, createHash } from 'node:crypto';
import { Router } from 'express';
import { PORT } from '../constants.js';
import { log } from '../utils/logger.js';

const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const AUTH_URL = 'https://auth.openai.com/authorize';
const TOKEN_URL = 'https://auth.openai.com/oauth/token';
const SCOPES = 'openid profile email offline_access';
const REDIRECT_URI = `http://localhost:${PORT}/auth/callback`;

const pendingSessions = new Map();

export function createAuthRoutes(accountManager) {
  const router = Router();

  router.get('/start', (_req, res) => {
    const state = randomBytes(16).toString('hex');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    pendingSessions.set(state, { codeVerifier, createdAt: Date.now() });

    // Clean up old sessions (older than 10 minutes)
    for (const [key, val] of pendingSessions) {
      if (Date.now() - val.createdAt > 600_000) pendingSessions.delete(key);
    }

    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'login',
    });

    const authUrl = `${AUTH_URL}?${params}`;
    log.info('OAuth login started');
    res.redirect(authUrl);
  });

  router.get('/callback', async (req, res) => {
    const { code, state, error } = req.query;

    if (error) {
      log.error(`OAuth error: ${error}`);
      return res.send(resultPage('Login Failed', `OAuth error: ${error}`, false));
    }

    if (!code || !state) {
      return res.send(resultPage('Login Failed', 'Missing authorization code or state.', false));
    }

    const session = pendingSessions.get(state);
    if (!session) {
      return res.send(resultPage('Login Failed', 'Invalid or expired session. Please try again.', false));
    }
    pendingSessions.delete(state);

    try {
      const tokenRes = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: CLIENT_ID,
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: session.codeVerifier,
        }),
      });

      if (!tokenRes.ok) {
        const err = await tokenRes.text();
        log.error(`Token exchange failed: ${tokenRes.status} ${err}`);
        return res.send(resultPage('Login Failed', `Token exchange failed (${tokenRes.status}). Try again.`, false));
      }

      const tokens = await tokenRes.json();

      const tokenInfo = decodeJwt(tokens.id_token || tokens.access_token);
      const email = tokenInfo.email
        || tokenInfo['https://api.openai.com/profile']?.email
        || 'unknown';
      const authInfo = tokenInfo['https://api.openai.com/auth'] || {};
      const planType = authInfo.chatgpt_plan_type || 'free';

      const existing = accountManager.accounts.find(a => a.email === email);
      if (existing) {
        existing.tokens = {
          id_token: tokens.id_token,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          account_id: authInfo.chatgpt_account_id || existing.tokens?.account_id,
        };
        existing.planType = planType;
        existing.lastRefresh = new Date().toISOString();
        accountManager.persist();
        accountManager.scheduleRefresh(existing);
        log.ok(`Updated account via OAuth: ${email}`);
        return res.send(resultPage('Account Updated', `${email} (${planType.toUpperCase()}) has been updated.`, true));
      }

      const { randomUUID } = await import('node:crypto');
      const account = {
        id: randomUUID(),
        email,
        planType,
        enabled: true,
        tokens: {
          id_token: tokens.id_token,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          account_id: authInfo.chatgpt_account_id,
        },
        addedAt: new Date().toISOString(),
        lastRefresh: new Date().toISOString(),
        stats: { requests: 0, errors: 0, lastUsed: null },
      };

      accountManager.accounts.push(account);
      accountManager.persist();
      accountManager.scheduleRefresh(account);
      log.ok(`Added account via OAuth: ${email} (plan: ${planType})`);

      return res.send(resultPage('Account Added', `${email} (${planType.toUpperCase()}) has been added successfully.`, true));

    } catch (err) {
      log.error(`OAuth callback error: ${err.message}`);
      return res.send(resultPage('Login Failed', `Error: ${err.message}`, false));
    }
  });

  return router;
}

function decodeJwt(token) {
  if (!token) return {};
  const parts = token.split('.');
  if (parts.length < 2) return {};
  const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(payload, 'base64').toString());
}

function resultPage(title, message, success) {
  const color = success ? '#22c55e' : '#ef4444';
  const icon = success ? '&#10003;' : '&#10007;';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title} — Codex Proxy</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0a0c10; color: #e4e6eb; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .card { background: #12141a; border: 1px solid #2a2d36; border-radius: 16px; padding: 3rem; text-align: center; max-width: 440px; }
    .icon { font-size: 3rem; color: ${color}; margin-bottom: 1rem; }
    h1 { font-size: 1.4rem; margin-bottom: 0.8rem; }
    p { color: #9ca0ab; font-size: 0.95rem; margin-bottom: 1.5rem; }
    a { display: inline-block; padding: 0.6rem 1.5rem; background: #a855f7; color: #fff; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 0.9rem; }
    a:hover { background: #7c3aed; }
    .close-hint { color: #6b7080; font-size: 0.8rem; margin-top: 1rem; }
    .countdown { color: #6b7080; font-size: 0.8rem; margin-top: 0.5rem; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${icon}</div>
    <h1>${title}</h1>
    <p>${message}</p>
    <a href="/">Go to Dashboard</a>
    <p class="close-hint">This tab will close automatically.</p>
    <p class="countdown" id="cd"></p>
  </div>
  <script>
    let s = 3;
    const el = document.getElementById('cd');
    const tick = setInterval(() => {
      el.textContent = 'Closing in ' + s + 's...';
      if (--s < 0) { clearInterval(tick); window.close(); location.href = '/'; }
    }, 1000);
  </script>
</body>
</html>`;
}
