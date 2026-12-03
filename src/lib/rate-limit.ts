import { isIP } from "node:net";

export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
  expiresAt: number;
}

const rateLimitStore = new Map<string, BucketEntry>();

export const MAX_RATE_LIMIT_BUCKETS = 10_000;

export const STAFF_AUTH_RATE_LIMIT: RateLimitConfig = {
  maxRequests: 10,
  windowMs: 15 * 60 * 1000,
};

export const STUDENT_EXAM_JOIN_RATE_LIMIT: RateLimitConfig = {
  maxRequests: 15,
  windowMs: 5 * 60 * 1000,
};

export const STUDENT_EXAM_SYNC_RATE_LIMIT: RateLimitConfig = {
  maxRequests: 12,
  windowMs: 60 * 1000,
};

export const STUDENT_GAME_JOIN_RATE_LIMIT: RateLimitConfig = {
  maxRequests: 30,
  windowMs: 5 * 60 * 1000,
};

function pruneExpiredBuckets(now: number): void {
  if (rateLimitStore.size < 500) {
    return;
  }
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.expiresAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}

function evictOldestBucketsIfFull(): void {
  while (rateLimitStore.size >= MAX_RATE_LIMIT_BUCKETS) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    rateLimitStore.delete(oldestKey);
  }
}

function normalizeValidIp(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  return isIP(trimmed) !== 0 ? trimmed : null;
}

export function extractClientIp(request: Request): string | null {
  if (process.env.VERCEL === "1") {
    return normalizeValidIp(request.headers.get("x-vercel-forwarded-for"));
  }

  for (const headerName of ["x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip"]) {
    const valid = normalizeValidIp(request.headers.get(headerName));
    if (valid) {
      return valid;
    }
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const parts = forwardedFor.split(",");
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const valid = normalizeValidIp(parts[i]);
      if (valid) {
        return valid;
      }
    }
  }

  return null;
}

/**
 * In-memory sliding-window rate limiter (`SEC-004`).
 * Note: Per `SECURITY_PRIVACY.md` §5.3, MVP uses per-instance sliding window;
 * multi-region commercial scale transitions to distributed store (PR-203).
 */
export function consumeRateLimit(
  key: string,
  config: RateLimitConfig,
  now = Date.now()
): RateLimitResult {
  pruneExpiredBuckets(now);

  const windowStart = now - config.windowMs;
  const existing = rateLimitStore.get(key);
  const recentTimestamps = (existing?.timestamps ?? []).filter((ts) => ts > windowStart);

  // Refresh LRU insertion position on every access/update and cap store size.
  if (existing !== undefined) {
    rateLimitStore.delete(key);
  }
  evictOldestBucketsIfFull();

  if (recentTimestamps.length >= config.maxRequests) {
    const oldest = recentTimestamps[0] ?? now;
    const retryAfterMs = Math.max(oldest + config.windowMs - now, 1000);
    rateLimitStore.set(key, {
      timestamps: recentTimestamps,
      expiresAt: oldest + config.windowMs,
    });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  recentTimestamps.push(now);
  rateLimitStore.set(key, {
    timestamps: recentTimestamps,
    expiresAt: now + config.windowMs,
  });

  return {
    allowed: true,
    remaining: Math.max(config.maxRequests - recentTimestamps.length, 0),
    retryAfterSeconds: 0,
  };
}

/**
 * Enforces `SEC-004` staff auth limit (10 req / 15 min per IP + per email).
 */
export function checkStaffAuthRateLimit(request: Request, email?: string | null): RateLimitResult {
  const clientIp = extractClientIp(request);
  const keys: string[] = [];

  if (clientIp) {
    keys.push(`staff_auth:ip:${clientIp}`);
  } else {
    keys.push("staff_auth:ip:direct");
  }

  if (email && email.trim().length > 0) {
    keys.push(`staff_auth:email:${email.trim().toLowerCase()}`);
  }

  if (keys.length === 0) {
    return {
      allowed: true,
      remaining: STAFF_AUTH_RATE_LIMIT.maxRequests,
      retryAfterSeconds: 0,
    };
  }

  let minRemaining = STAFF_AUTH_RATE_LIMIT.maxRequests;
  for (const key of keys) {
    const res = consumeRateLimit(key, STAFF_AUTH_RATE_LIMIT);
    if (!res.allowed) {
      return res;
    }
    minRemaining = Math.min(minRemaining, res.remaining);
  }

  return {
    allowed: true,
    remaining: minRemaining,
    retryAfterSeconds: 0,
  };
}

/**
 * Enforces `SEC-004` student exam lookup/join limit (15 req / 5 min per IP).
 */
export function checkStudentExamJoinRateLimit(request: Request): RateLimitResult {
  const clientIp = extractClientIp(request);
  const key = clientIp ? `student_exam_join:ip:${clientIp}` : "student_exam_join:ip:direct";

  return consumeRateLimit(key, STUDENT_EXAM_JOIN_RATE_LIMIT);
}

/**
 * Enforces `SEC-004` student exam heartbeat/batch-sync limit (12 req / min per attempt_id).
 */
export function checkStudentExamSyncRateLimit(attemptId: string): RateLimitResult {
  return consumeRateLimit(`student_exam_sync:attempt:${attemptId}`, STUDENT_EXAM_SYNC_RATE_LIMIT);
}

/**
 * Enforces `SEC-004` public game lookup/join limit (30 req / 5 min per IP).
 */
export function checkStudentGameJoinRateLimit(request: Request): RateLimitResult {
  const clientIp = extractClientIp(request);
  const key = clientIp ? `student_game_join:ip:${clientIp}` : "student_game_join:ip:direct";

  return consumeRateLimit(key, STUDENT_GAME_JOIN_RATE_LIMIT);
}

export function resetRateLimitStore(): void {
  rateLimitStore.clear();
}

export function getRateLimitStoreSize(): number {
  return rateLimitStore.size;
}
