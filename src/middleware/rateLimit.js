const buckets = new Map();

export function rateLimit({ windowMs = 60_000, max = 60, prefix = "generic" } = {}) {
  return (req, res, next) => {
    const key = `${prefix}:${req.ip || req.socket?.remoteAddress || "unknown"}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now - entry.start > windowMs) {
      buckets.set(key, { start: now, count: 1 });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please try again shortly.",
        code: "RATE_LIMITED",
      });
    }
    return next();
  };
}

// Periodically prune stale buckets
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of buckets) {
    if (now - value.start > 120_000) buckets.delete(key);
  }
}, 120_000).unref?.();
