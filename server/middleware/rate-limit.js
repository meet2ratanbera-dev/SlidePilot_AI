export function createRateLimiter({ defaultWindowMs = 60_000 } = {}) {
  const buckets = new Map();
  let opsSinceSweep = 0;

  function sweep(now) {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }

  return {
    check({ bucket, key, max, windowMs = defaultWindowMs, now = Date.now() }) {
      const limit = Math.max(1, Number(max) || 30);
      const id = `${bucket}:${key}`;
      opsSinceSweep += 1;
      if (opsSinceSweep >= 200) {
        opsSinceSweep = 0;
        sweep(now);
      }

      const existing = buckets.get(id);
      if (!existing || existing.resetAt <= now) {
        const resetAt = now + windowMs;
        buckets.set(id, { count: 1, resetAt });
        return { allowed: true, remaining: limit - 1, resetAfterSec: Math.ceil(windowMs / 1000) };
      }

      if (existing.count >= limit) {
        return {
          allowed: false,
          remaining: 0,
          resetAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, limit - existing.count),
        resetAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    },
    reset() {
      buckets.clear();
    },
  };
}
