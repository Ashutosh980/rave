/**
 * Token-bucket rate limiter, keyed by any string (an IP, a socket ID...).
 *
 * Each key gets `capacity` tokens and earns `refillPerSecond` more, up to
 * the capacity. Each action spends one token; with none left it is refused.
 * This allows short bursts (e.g. a host scrubbing through a video) while
 * capping the sustained rate.
 */
function createRateLimiter({ capacity, refillPerSecond, now = () => Date.now() }) {
  /** @type {Map<string, { tokens: number, updatedAt: number }>} */
  const buckets = new Map();

  function refill(bucket, t) {
    const elapsedSec = (t - bucket.updatedAt) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSec * refillPerSecond);
    bucket.updatedAt = t;
  }

  /**
   * Spends a token for key.
   * @returns {{ allowed: boolean, retryAfterSeconds: number }}
   */
  function take(key) {
    const t = now();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, updatedAt: t };
      buckets.set(key, bucket);
    } else {
      refill(bucket, t);
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const retryAfterSeconds = Math.ceil((1 - bucket.tokens) / refillPerSecond);
    return { allowed: false, retryAfterSeconds };
  }

  /** Forgets a key, e.g. when its socket disconnects. */
  function remove(key) {
    buckets.delete(key);
  }

  /** Drops buckets that have refilled completely, so memory stays bounded. */
  function prune() {
    const t = now();
    for (const [key, bucket] of buckets) {
      refill(bucket, t);
      if (bucket.tokens >= capacity) buckets.delete(key);
    }
  }

  return { take, remove, prune, size: () => buckets.size };
}

module.exports = { createRateLimiter };
