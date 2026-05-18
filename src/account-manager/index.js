import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { loadAccounts, saveAccounts, loadConfig, saveConfig } from '../config.js';
import { DEFAULT_STRATEGY } from '../constants.js';
import { log } from '../utils/logger.js';

const CODEX_AUTH_FILE = join(homedir(), '.codex', 'auth.json');

export class AccountManager {
  constructor() {
    this.accounts = loadAccounts();
    this.config = loadConfig();
    this.strategy = this.config.strategy || DEFAULT_STRATEGY;
    this.strategyState = { index: -1 };
    this.refreshTimers = new Map();
    this.rateLimitedUntil = new Map();

    for (const acc of this.accounts) {
      this.scheduleRefresh(acc);
    }
  }

  importFromCodex() {
    if (!existsSync(CODEX_AUTH_FILE)) {
      throw new Error('Codex auth file not found. Run "codex login" first.');
    }

    const raw = JSON.parse(readFileSync(CODEX_AUTH_FILE, 'utf-8'));
    if (!raw.tokens?.access_token) {
      throw new Error('No valid tokens in Codex auth file. Run "codex login" first.');
    }

    const tokenInfo = decodeJwt(raw.tokens.id_token || raw.tokens.access_token);
    const email = tokenInfo.email
      || tokenInfo['https://api.openai.com/profile']?.email
      || 'unknown';

    const authInfo = tokenInfo['https://api.openai.com/auth'] || {};
    const planType = authInfo.chatgpt_plan_type || 'free';

    const existing = this.accounts.find(a => a.email === email);
    if (existing) {
      existing.tokens = { ...raw.tokens };
      existing.planType = planType;
      existing.lastRefresh = new Date().toISOString();
      this.persist();
      this.scheduleRefresh(existing);
      log.ok(`Updated account: ${email}`);
      return existing;
    }

    const account = {
      id: randomUUID(),
      email,
      planType,
      enabled: true,
      tokens: { ...raw.tokens },
      addedAt: new Date().toISOString(),
      lastRefresh: new Date().toISOString(),
      stats: { requests: 0, errors: 0, lastUsed: null },
    };

    this.accounts.push(account);
    this.persist();
    this.scheduleRefresh(account);
    log.ok(`Imported account: ${email} (plan: ${planType})`);
    return account;
  }

  getAvailableAccounts() {
    return this.accounts.filter(a => a.enabled && !this.isRateLimited(a.id));
  }

  selectAccount(excludeIds = []) {
    const available = this.getAvailableAccounts().filter(a => !excludeIds.includes(a.id));
    if (available.length === 0) return null;

    if (this.strategy === 'round-robin') {
      this.strategyState.index = (this.strategyState.index + 1) % available.length;
      return available[this.strategyState.index];
    }
    if (this.strategy === 'least-used') {
      return available.reduce((min, a) => a.stats.requests < min.stats.requests ? a : min, available[0]);
    }
    return available[0];
  }

  markRateLimited(accountId, cooldownMs = 60000) {
    this.rateLimitedUntil.set(accountId, Date.now() + cooldownMs);
    const acc = this.accounts.find(a => a.id === accountId);
    log.warn(`Account "${acc?.email}" rate-limited, cooldown ${Math.round(cooldownMs / 1000)}s`);
  }

  isRateLimited(accountId) {
    const until = this.rateLimitedUntil.get(accountId);
    if (!until) return false;
    if (Date.now() >= until) {
      this.rateLimitedUntil.delete(accountId);
      return false;
    }
    return true;
  }

  getCooldownRemaining(accountId) {
    const until = this.rateLimitedUntil.get(accountId);
    if (!until) return 0;
    return Math.max(0, until - Date.now());
  }

  recordRequest(accountId) {
    const acc = this.accounts.find(a => a.id === accountId);
    if (acc) {
      acc.stats.requests++;
      acc.stats.lastUsed = new Date().toISOString();
      this.persist();
    }
  }

  recordError(accountId) {
    const acc = this.accounts.find(a => a.id === accountId);
    if (acc) {
      acc.stats.errors++;
      this.persist();
    }
  }

  toggleAccount(id) {
    const acc = this.accounts.find(a => a.id === id);
    if (!acc) throw new Error('Account not found');
    acc.enabled = !acc.enabled;
    this.persist();
    log.info(`Account "${acc.email}" ${acc.enabled ? 'enabled' : 'disabled'}`);
    return acc;
  }

  removeAccount(id) {
    const idx = this.accounts.findIndex(a => a.id === id);
    if (idx === -1) throw new Error('Account not found');
    const removed = this.accounts.splice(idx, 1)[0];
    this.persist();
    const timer = this.refreshTimers.get(id);
    if (timer) clearTimeout(timer);
    this.refreshTimers.delete(id);
    log.ok(`Removed account: ${removed.email}`);
    return removed;
  }

  async refreshToken(accountId) {
    const acc = this.accounts.find(a => a.id === accountId);
    if (!acc?.tokens?.refresh_token) return false;

    try {
      const res = await fetch('https://auth.openai.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
          refresh_token: acc.tokens.refresh_token,
        }),
      });

      if (!res.ok) {
        log.error(`Token refresh failed for ${acc.email}: ${res.status}`);
        return false;
      }

      const data = await res.json();
      acc.tokens.access_token = data.access_token;
      if (data.refresh_token) acc.tokens.refresh_token = data.refresh_token;
      if (data.id_token) acc.tokens.id_token = data.id_token;
      acc.lastRefresh = new Date().toISOString();
      this.persist();
      this.scheduleRefresh(acc);
      log.ok(`Token refreshed for ${acc.email}`);
      return true;
    } catch (err) {
      log.error(`Token refresh error for ${acc.email}: ${err.message}`);
      return false;
    }
  }

  scheduleRefresh(account) {
    const existing = this.refreshTimers.get(account.id);
    if (existing) clearTimeout(existing);

    if (!account.tokens?.access_token) return;

    const payload = decodeJwt(account.tokens.access_token);
    if (!payload.exp) return;

    const expiresIn = (payload.exp * 1000) - Date.now();
    const refreshIn = Math.max(expiresIn - 5 * 60 * 1000, 60000);

    const timer = setTimeout(() => this.refreshToken(account.id), refreshIn);
    timer.unref();
    this.refreshTimers.set(account.id, timer);
  }

  getAccessToken(accountId) {
    const acc = this.accounts.find(a => a.id === accountId);
    return acc?.tokens?.access_token || null;
  }

  setStrategy(name) {
    this.strategy = name;
    this.config.strategy = name;
    saveConfig(this.config);
    this.strategyState = { index: -1 };
    log.info(`Strategy set to "${name}"`);
  }

  getStatus() {
    return this.accounts.map(a => ({
      id: a.id,
      email: a.email,
      planType: a.planType,
      enabled: a.enabled,
      rateLimited: this.isRateLimited(a.id),
      cooldownRemaining: Math.round(this.getCooldownRemaining(a.id) / 1000),
      lastRefresh: a.lastRefresh,
      stats: a.stats,
    }));
  }

  getStats() {
    const totalRequests = this.accounts.reduce((s, a) => s + a.stats.requests, 0);
    const totalErrors = this.accounts.reduce((s, a) => s + a.stats.errors, 0);
    return {
      totalAccounts: this.accounts.length,
      enabledAccounts: this.accounts.filter(a => a.enabled).length,
      availableAccounts: this.getAvailableAccounts().length,
      rateLimitedAccounts: this.accounts.filter(a => this.isRateLimited(a.id)).length,
      totalRequests,
      totalErrors,
      strategy: this.strategy,
    };
  }

  getAllExhaustedInfo() {
    let earliest = Infinity;
    for (const [, until] of this.rateLimitedUntil) {
      if (until < earliest) earliest = until;
    }
    if (earliest === Infinity) return null;
    return { recoversAt: new Date(earliest).toISOString(), remainingMs: Math.max(0, earliest - Date.now()) };
  }

  persist() {
    saveAccounts(this.accounts);
  }
}

function decodeJwt(token) {
  if (!token) return {};
  const parts = token.split('.');
  if (parts.length < 2) return {};
  const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(payload, 'base64').toString());
}
