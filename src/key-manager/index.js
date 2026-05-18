import { randomUUID } from 'node:crypto';
import { loadKeys, saveKeys, loadConfig, saveConfig } from '../config.js';
import { RateTracker } from './rate-tracker.js';
import { strategies } from './strategies.js';
import { DEFAULT_STRATEGY } from '../constants.js';
import { log } from '../utils/logger.js';

export class KeyManager {
  constructor() {
    this.keys = loadKeys();
    this.config = loadConfig();
    this.rateTracker = new RateTracker();
    this.strategyState = { index: -1 };
    this.strategy = this.config.strategy || DEFAULT_STRATEGY;
  }

  getAvailableKeys() {
    return this.keys.filter(k => k.enabled && !this.rateTracker.isRateLimited(k.id));
  }

  selectKey(excludeIds = []) {
    const available = this.getAvailableKeys().filter(k => !excludeIds.includes(k.id));
    if (available.length === 0) return null;

    const strategyFn = strategies[this.strategy];
    if (!strategyFn) {
      log.warn(`Unknown strategy "${this.strategy}", falling back to round-robin`);
      return strategies['round-robin'](available, this.strategyState);
    }
    return strategyFn(available, this.strategyState);
  }

  markRateLimited(keyId, headers) {
    const cooldownMs = this.rateTracker.parseRetryAfter(headers);
    this.rateTracker.markRateLimited(keyId, cooldownMs);
    const key = this.keys.find(k => k.id === keyId);
    const name = key ? key.name || maskKey(key.key) : keyId;
    const seconds = Math.round((cooldownMs || 60000) / 1000);
    log.warn(`Key "${name}" rate-limited, cooldown ${seconds}s`);
  }

  recordRequest(keyId) {
    const key = this.keys.find(k => k.id === keyId);
    if (key) {
      key.stats.requests++;
      key.stats.lastUsed = new Date().toISOString();
      this.persist();
    }
  }

  recordError(keyId) {
    const key = this.keys.find(k => k.id === keyId);
    if (key) {
      key.stats.errors++;
      this.persist();
    }
  }

  addKey(apiKey, name = '') {
    if (this.keys.some(k => k.key === apiKey)) {
      throw new Error('Key already exists');
    }
    const entry = {
      id: randomUUID(),
      key: apiKey,
      name: name || `key-${this.keys.length + 1}`,
      enabled: true,
      addedAt: new Date().toISOString(),
      stats: { requests: 0, errors: 0, lastUsed: null },
    };
    this.keys.push(entry);
    this.persist();
    log.ok(`Added key "${entry.name}" (${maskKey(apiKey)})`);
    return entry;
  }

  removeKey(id) {
    const idx = this.keys.findIndex(k => k.id === id);
    if (idx === -1) throw new Error('Key not found');
    const removed = this.keys.splice(idx, 1)[0];
    this.persist();
    log.ok(`Removed key "${removed.name}"`);
    return removed;
  }

  updateKeyName(id, name) {
    const key = this.keys.find(k => k.id === id);
    if (!key) throw new Error('Key not found');
    key.name = name || key.name;
    this.persist();
    return key;
  }

  toggleKey(id) {
    const key = this.keys.find(k => k.id === id);
    if (!key) throw new Error('Key not found');
    key.enabled = !key.enabled;
    this.persist();
    log.info(`Key "${key.name}" ${key.enabled ? 'enabled' : 'disabled'}`);
    return key;
  }

  setStrategy(name) {
    if (!strategies[name]) throw new Error(`Unknown strategy: ${name}`);
    this.strategy = name;
    this.config.strategy = name;
    saveConfig(this.config);
    this.strategyState = { index: -1 };
    log.info(`Strategy set to "${name}"`);
  }

  getStatus() {
    return this.keys.map(k => ({
      id: k.id,
      name: k.name,
      keyPreview: maskKey(k.key),
      enabled: k.enabled,
      rateLimited: this.rateTracker.isRateLimited(k.id),
      cooldownRemaining: Math.round(this.rateTracker.getCooldownRemaining(k.id) / 1000),
      stats: k.stats,
    }));
  }

  getStats() {
    const totalRequests = this.keys.reduce((sum, k) => sum + k.stats.requests, 0);
    const totalErrors = this.keys.reduce((sum, k) => sum + k.stats.errors, 0);
    return {
      totalKeys: this.keys.length,
      enabledKeys: this.keys.filter(k => k.enabled).length,
      availableKeys: this.getAvailableKeys().length,
      rateLimitedKeys: this.keys.filter(k => this.rateTracker.isRateLimited(k.id)).length,
      totalRequests,
      totalErrors,
      strategy: this.strategy,
    };
  }

  persist() {
    saveKeys(this.keys);
  }

  getAllKeysExhaustedInfo() {
    const earliest = this.rateTracker.getEarliestRecovery();
    if (!earliest) return null;
    const remainingMs = earliest - Date.now();
    return { recoversAt: new Date(earliest).toISOString(), remainingMs: Math.max(0, remainingMs) };
  }
}

function maskKey(key) {
  if (!key || key.length < 8) return '***';
  return key.slice(0, 5) + '...' + key.slice(-4);
}
