const { createRateLimiter } = require('../utils/rateLimiter');

const limiters = new Set();

/**
 * Express middleware limiting requests per client IP. Over the limit it
 * replies 429 with Retry-After.
 *
 * req.ip is the real client address only if `trust proxy` is set correctly
 * (see TRUST_PROXY in config); otherwise every user behind Railway's proxy
 * would share one limit.
 */
function rateLimitByIp({ capacity, refillPerSecond, message }) {
  const limiter = createRateLimiter({ capacity, refillPerSecond });
  limiters.add(limiter);

  return (req, res, next) => {
    const { allowed, retryAfterSeconds } = limiter.take(req.ip || 'unknown');
    if (allowed) return next();
    res.set('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({ error: 'RATE_LIMITED', message, retryAfterSeconds });
  };
}

/** Periodically drops idle buckets from every HTTP limiter. */
function startPruning(intervalMs = 60_000) {
  const timer = setInterval(() => limiters.forEach((l) => l.prune()), intervalMs);
  timer.unref();
  return timer;
}

module.exports = { rateLimitByIp, startPruning };
