const buckets = new Map();

export function resetRateLimit() {
  buckets.clear();
}

/**
 * Soft per-IP limit for the Grok path. Serverless instances do not share
 * this memory, so it only slows a burst against one process.
 */
export function allowRequest(ip, { limit = 20, windowMs = 60_000, now = Date.now() } = {}) {
  const key = String(ip || 'unknown').slice(0, 80);
  const fresh = (buckets.get(key) || []).filter((stamp) => now - stamp < windowMs);
  if (fresh.length >= limit) {
    buckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  buckets.set(key, fresh);
  if (buckets.size > 2000) {
    const oldest = buckets.keys().next().value;
    buckets.delete(oldest);
  }
  return true;
}
