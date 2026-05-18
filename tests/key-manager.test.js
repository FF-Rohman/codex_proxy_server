import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { RateTracker } from '../src/key-manager/rate-tracker.js';
import { roundRobin, leastUsed, failoverPriority } from '../src/key-manager/strategies.js';

describe('RateTracker', () => {
  let tracker;

  beforeEach(() => {
    tracker = new RateTracker();
  });

  it('should not be rate limited by default', () => {
    assert.equal(tracker.isRateLimited('key1'), false);
  });

  it('should mark a key as rate limited', () => {
    tracker.markRateLimited('key1', 5000);
    assert.equal(tracker.isRateLimited('key1'), true);
  });

  it('should report cooldown remaining', () => {
    tracker.markRateLimited('key1', 10000);
    const remaining = tracker.getCooldownRemaining('key1');
    assert.ok(remaining > 9000 && remaining <= 10000);
  });

  it('should clear after cooldown expires', () => {
    tracker.markRateLimited('key1', 1);
    setTimeout(() => {
      assert.equal(tracker.isRateLimited('key1'), false);
    }, 10);
  });

  it('should parse retry-after header', () => {
    const ms = tracker.parseRetryAfter({ 'retry-after': '30' });
    assert.equal(ms, 30000);
  });

  it('should parse x-ratelimit-reset-requests duration', () => {
    const ms = tracker.parseRetryAfter({ 'x-ratelimit-reset-requests': '2m30s' });
    assert.equal(ms, 150000);
  });

  it('should return null for missing headers', () => {
    const ms = tracker.parseRetryAfter({});
    assert.equal(ms, null);
  });

  it('should track earliest recovery', () => {
    tracker.markRateLimited('a', 5000);
    tracker.markRateLimited('b', 10000);
    const earliest = tracker.getEarliestRecovery();
    assert.ok(earliest <= Date.now() + 5100);
  });
});

describe('Strategies', () => {
  const makeKeys = () => [
    { id: '1', stats: { requests: 10 } },
    { id: '2', stats: { requests: 5 } },
    { id: '3', stats: { requests: 20 } },
  ];

  it('round-robin cycles through keys', () => {
    const keys = makeKeys();
    const state = { index: -1 };
    assert.equal(roundRobin(keys, state).id, '1');
    assert.equal(roundRobin(keys, state).id, '2');
    assert.equal(roundRobin(keys, state).id, '3');
    assert.equal(roundRobin(keys, state).id, '1');
  });

  it('round-robin returns null for empty array', () => {
    assert.equal(roundRobin([], { index: 0 }), null);
  });

  it('least-used picks the key with fewest requests', () => {
    const keys = makeKeys();
    assert.equal(leastUsed(keys).id, '2');
  });

  it('failover-priority always picks first key', () => {
    const keys = makeKeys();
    assert.equal(failoverPriority(keys).id, '1');
    assert.equal(failoverPriority(keys).id, '1');
  });
});
