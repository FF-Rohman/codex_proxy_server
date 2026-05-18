export function roundRobin(keys, state) {
  if (keys.length === 0) return null;
  state.index = (state.index + 1) % keys.length;
  return keys[state.index];
}

export function leastUsed(keys) {
  if (keys.length === 0) return null;
  return keys.reduce((min, k) => k.stats.requests < min.stats.requests ? k : min, keys[0]);
}

export function failoverPriority(keys) {
  if (keys.length === 0) return null;
  return keys[0];
}

export const strategies = {
  'round-robin': roundRobin,
  'least-used': leastUsed,
  'failover-priority': failoverPriority,
};
