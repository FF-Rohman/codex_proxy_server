import { fetch } from 'undici';
import { OPENAI_BASE_URL, MAX_RETRIES } from '../constants.js';
import { streamResponse } from './streaming.js';
import { log } from '../utils/logger.js';

export function createProxyHandler(accountManager, keyManager, requestLog) {
  return async function proxyHandler(req, res) {
    const path = req.originalUrl;
    const isStreaming = req.body?.stream === true;
    const model = req.body?.model || '-';
    const triedIds = [];
    const startTime = Date.now();

    const hasAccounts = accountManager.getAvailableAccounts().length > 0;
    const mode = hasAccounts ? 'oauth' : 'apikey';

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      let authHeader;
      let entryId;
      let entryName;

      if (mode === 'oauth') {
        const account = accountManager.selectAccount(triedIds);
        if (!account) {
          const info = accountManager.getAllExhaustedInfo();
          const message = info
            ? `All accounts rate-limited. Earliest recovery: ${info.recoversAt}`
            : 'No accounts available. Import accounts from the dashboard.';
          log.error(message);
          requestLog.add({ method: req.method, path, model, status: 429, keyName: '-', duration: Date.now() - startTime, error: 'all_accounts_exhausted' });
          return res.status(429).json({ error: { message, type: 'proxy_error', code: 'all_accounts_exhausted' } });
        }
        authHeader = `Bearer ${account.tokens.access_token}`;
        entryId = account.id;
        entryName = account.email;
      } else {
        const keyEntry = keyManager.selectKey(triedIds);
        if (!keyEntry) {
          const info = keyManager.getAllKeysExhaustedInfo();
          const message = info
            ? `All API keys rate-limited. Earliest recovery: ${info.recoversAt}`
            : 'No API keys available. Add keys from the dashboard.';
          log.error(message);
          requestLog.add({ method: req.method, path, model, status: 429, keyName: '-', duration: Date.now() - startTime, error: 'all_keys_exhausted' });
          return res.status(429).json({ error: { message, type: 'proxy_error', code: 'all_keys_exhausted' } });
        }
        authHeader = `Bearer ${keyEntry.key}`;
        entryId = keyEntry.id;
        entryName = keyEntry.name;
      }

      try {
        const headers = {
          'Authorization': authHeader,
          'Content-Type': 'application/json',
        };

        const passthrough = ['openai-organization', 'openai-project'];
        for (const h of passthrough) {
          if (req.headers[h]) headers[h] = req.headers[h];
        }

        const upstreamUrl = `${OPENAI_BASE_URL}${path}`;
        const upstreamRes = await fetch(upstreamUrl, {
          method: req.method,
          headers,
          body: req.method !== 'GET' ? JSON.stringify(req.body) : undefined,
        });

        if (upstreamRes.status === 429 || isQuotaExceeded(upstreamRes.status, await peekBody(upstreamRes))) {
          const respHeaders = Object.fromEntries(upstreamRes.headers.entries());
          const cooldownMs = parseRetryAfter(respHeaders) || 60000;

          if (mode === 'oauth') {
            accountManager.markRateLimited(entryId, cooldownMs);
            accountManager.recordError(entryId);
          } else {
            keyManager.markRateLimited(entryId, respHeaders);
            keyManager.recordError(entryId);
          }
          triedIds.push(entryId);

          if (attempt < MAX_RETRIES) {
            log.warn(`Attempt ${attempt + 1}/${MAX_RETRIES + 1}: ${entryName} quota/rate limited, rotating...`);
            continue;
          }

          log.req(req.method, path, 429);
          requestLog.add({ method: req.method, path, model, status: 429, keyName: entryName, duration: Date.now() - startTime, error: 'rate_limited' });
          return res.status(429).json({
            error: { message: `All ${mode === 'oauth' ? 'accounts' : 'keys'} exhausted after ${attempt + 1} attempts`, type: 'proxy_error' },
          });
        }

        if (mode === 'oauth') {
          accountManager.recordRequest(entryId);
        } else {
          keyManager.recordRequest(entryId);
        }

        const duration = Date.now() - startTime;

        if (isStreaming && upstreamRes.ok) {
          log.req(req.method, path, 200);
          requestLog.add({ method: req.method, path, model, status: 200, keyName: entryName, duration, streaming: true });
          return await streamResponse(upstreamRes, res);
        }

        const responseBody = upstreamRes._bodyText || await upstreamRes.text();
        const status = upstreamRes.status;
        log.req(req.method, path, status);
        requestLog.add({ method: req.method, path, model, status, keyName: entryName, duration });

        const respHeaders = {};
        for (const [k, v] of upstreamRes.headers.entries()) {
          if (!['content-encoding', 'transfer-encoding', 'content-length'].includes(k.toLowerCase())) {
            respHeaders[k] = v;
          }
        }

        return res.status(status).set(respHeaders).send(responseBody);

      } catch (err) {
        if (mode === 'oauth') {
          accountManager.recordError(entryId);
        } else {
          keyManager.recordError(entryId);
        }
        triedIds.push(entryId);

        if (attempt < MAX_RETRIES) {
          log.warn(`Attempt ${attempt + 1} failed (${err.message}), trying next...`);
          continue;
        }

        log.error(`All attempts failed: ${err.message}`);
        requestLog.add({ method: req.method, path, model, status: 502, keyName: entryName, duration: Date.now() - startTime, error: err.message });
        return res.status(502).json({
          error: { message: `Proxy error: ${err.message}`, type: 'proxy_error', code: 'upstream_error' },
        });
      }
    }
  };
}

async function peekBody(res) {
  if (res._bodyText) return res._bodyText;
  try {
    const text = await res.text();
    res._bodyText = text;
    return text;
  } catch {
    return '';
  }
}

function isQuotaExceeded(status, bodyText) {
  if (status === 429) return true;
  if (status === 402 || status === 403) {
    const lower = bodyText.toLowerCase();
    return lower.includes('quota') || lower.includes('billing') || lower.includes('exceeded');
  }
  return false;
}

function parseRetryAfter(headers) {
  const retryAfter = headers['retry-after'];
  if (retryAfter) {
    const seconds = parseFloat(retryAfter);
    if (!isNaN(seconds)) return seconds * 1000;
  }
  const resetReq = headers['x-ratelimit-reset-requests'];
  if (resetReq) return parseDuration(resetReq);
  const resetTok = headers['x-ratelimit-reset-tokens'];
  if (resetTok) return parseDuration(resetTok);
  return null;
}

function parseDuration(str) {
  let ms = 0;
  const h = str.match(/(\d+)h/);
  const m = str.match(/(\d+)m(?!s)/);
  const s = str.match(/([\d.]+)s/);
  if (h) ms += parseInt(h[1]) * 3600000;
  if (m) ms += parseInt(m[1]) * 60000;
  if (s) ms += parseFloat(s[1]) * 1000;
  return ms || null;
}
