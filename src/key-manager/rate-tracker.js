import { DEFAULT_COOLDOWN_MS } from '../constants.js';

export class RateTracker {
  constructor() {
    this.limits = new Map();
  }

  markRateLimited(keyId, retryAfterMs) {
    const cooldown = retryAfterMs || DEFAULT_COOLDOWN_MS;
    this.limits.set(keyId, Date.now() + cooldown);
  }

  isRateLimited(keyId) {
    const until = this.limits.get(keyId);
    if (!until) return false;
    if (Date.now() >= until) {
      this.limits.delete(keyId);
      return false;
    }
    return true;
  }

  getCooldownRemaining(keyId) {
    const until = this.limits.get(keyId);
    if (!until) return 0;
    const remaining = until - Date.now();
    return remaining > 0 ? remaining : 0;
  }

  getEarliestRecovery() {
    let earliest = Infinity;
    for (const until of this.limits.values()) {
      if (until < earliest) earliest = until;
    }
    return earliest === Infinity ? null : earliest;
  }

  clearAll() {
    this.limits.clear();
  }

  parseRetryAfter(headers) {
    const retryAfter = headers['retry-after'];
    if (retryAfter) {
      const seconds = parseFloat(retryAfter);
      if (!isNaN(seconds)) return seconds * 1000;
    }
    const resetRequests = headers['x-ratelimit-reset-requests'];
    if (resetRequests) {
      return parseDuration(resetRequests);
    }
    const resetTokens = headers['x-ratelimit-reset-tokens'];
    if (resetTokens) {
      return parseDuration(resetTokens);
    }
    return null;
  }
}

function parseDuration(str) {
  let ms = 0;
  const hours = str.match(/(\d+)h/);
  const mins = str.match(/(\d+)m(?!s)/);
  const secs = str.match(/([\d.]+)s/);
  const millis = str.match(/(\d+)ms/);
  if (hours) ms += parseInt(hours[1]) * 3600000;
  if (mins) ms += parseInt(mins[1]) * 60000;
  if (secs) ms += parseFloat(secs[1]) * 1000;
  if (millis) ms += parseInt(millis[1]);
  return ms || null;
}
