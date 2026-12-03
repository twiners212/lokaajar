import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RATE_LIMIT_BUCKETS,
  STAFF_AUTH_RATE_LIMIT,
  STUDENT_EXAM_JOIN_RATE_LIMIT,
  STUDENT_GAME_JOIN_RATE_LIMIT,
  checkStaffAuthRateLimit,
  checkStudentExamJoinRateLimit,
  checkStudentGameJoinRateLimit,
  consumeRateLimit,
  extractClientIp,
  getRateLimitStoreSize,
  resetRateLimitStore,
} from "@/lib/rate-limit";

function makeRequest(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost:3000/api/v1/test", {
    method: "POST",
    headers,
  });
}

describe("M0 rate-limit hardening (src/lib/rate-limit.ts)", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetRateLimitStore();
  });

  describe("extractClientIp", () => {
    it("prefers trusted single-source proxy headers in precedence order", () => {
      const reqVercel = makeRequest({
        "x-vercel-forwarded-for": "198.51.100.10",
        "cf-connecting-ip": "198.51.100.20",
        "x-real-ip": "198.51.100.30",
        "x-forwarded-for": "203.0.113.1, 198.51.100.40",
      });
      expect(extractClientIp(reqVercel)).toBe("198.51.100.10");

      const reqCf = makeRequest({
        "cf-connecting-ip": "198.51.100.20",
        "x-real-ip": "198.51.100.30",
        "x-forwarded-for": "203.0.113.1, 198.51.100.40",
      });
      expect(extractClientIp(reqCf)).toBe("198.51.100.20");

      const reqReal = makeRequest({
        "x-real-ip": "2001:db8::1",
        "x-forwarded-for": "203.0.113.1, 198.51.100.40",
      });
      expect(extractClientIp(reqReal)).toBe("2001:db8::1");
    });

    it("picks the rightmost valid IP from spoofed x-forwarded-for chains", () => {
      const spoofedReq = makeRequest({
        "x-forwarded-for": "10.0.0.1, 192.0.2.55, 198.51.100.77",
      });
      expect(extractClientIp(spoofedReq)).toBe("198.51.100.77");

      const trailingGarbageReq = makeRequest({
        "x-forwarded-for": "192.0.2.55, 203.0.113.99, not-an-ip, 999.999.999.999",
      });
      expect(extractClientIp(trailingGarbageReq)).toBe("203.0.113.99");
    });

    it("rejects invalid IP strings across all headers and returns null", () => {
      const invalidSingleHeaders = makeRequest({
        "x-vercel-forwarded-for": "spoofed-value",
        "cf-connecting-ip": "256.1.1.1",
        "x-real-ip": "1.2.3.4:8080",
        "x-forwarded-for": "bad-ip, also-invalid",
      });
      expect(extractClientIp(invalidSingleHeaders)).toBeNull();

      const emptyReq = makeRequest({});
      expect(extractClientIp(emptyReq)).toBeNull();
    });

    it("falls through to valid x-forwarded-for if single-source headers contain invalid values", () => {
      const req = makeRequest({
        "x-vercel-forwarded-for": "invalid-ip",
        "cf-connecting-ip": "not-valid",
        "x-real-ip": "",
        "x-forwarded-for": "10.1.1.1, 203.0.113.42",
      });
      expect(extractClientIp(req)).toBe("203.0.113.42");
    });

    it("trusts ONLY x-vercel-forwarded-for when VERCEL=1 to prevent header spoofing", () => {
      vi.stubEnv("VERCEL", "1");

      const validVercelReq = makeRequest({
        "x-vercel-forwarded-for": "198.51.100.10",
        "cf-connecting-ip": "198.51.100.20",
        "x-real-ip": "198.51.100.30",
        "x-forwarded-for": "203.0.113.42",
      });
      expect(extractClientIp(validVercelReq)).toBe("198.51.100.10");

      const spoofedWithoutVercelHeader = makeRequest({
        "cf-connecting-ip": "198.51.100.20",
        "x-real-ip": "198.51.100.30",
        "x-forwarded-for": "203.0.113.42",
      });
      expect(extractClientIp(spoofedWithoutVercelHeader)).toBeNull();

      const spoofedInvalidVercelHeader = makeRequest({
        "x-vercel-forwarded-for": "not-an-ip",
        "x-real-ip": "198.51.100.30",
        "x-forwarded-for": "203.0.113.42",
      });
      expect(extractClientIp(spoofedInvalidVercelHeader)).toBeNull();
    });
  });

  describe("bucket pruning and MAX_RATE_LIMIT_BUCKETS LRU cap", () => {
    it("prunes expired buckets when size >= 500", () => {
      const cfg = { maxRequests: 5, windowMs: 5_000 };
      const start = 10_000;

      for (let i = 0; i < 600; i += 1) {
        consumeRateLimit(`expired:${i}`, cfg, start);
      }
      expect(getRateLimitStoreSize()).toBe(600);

      // Advance past windowMs so all 600 buckets are expired
      consumeRateLimit("fresh:1", cfg, start + 6_000);
      expect(getRateLimitStoreSize()).toBe(1);
    });

    it("caps rateLimitStore at MAX_RATE_LIMIT_BUCKETS and evicts least-recently-used buckets", () => {
      expect(MAX_RATE_LIMIT_BUCKETS).toBe(10_000);
      const cfg = { maxRequests: 5, windowMs: 60_000 };
      const now = 100_000;

      for (let i = 0; i < MAX_RATE_LIMIT_BUCKETS; i += 1) {
        consumeRateLimit(`k:${i}`, cfg, now);
      }
      expect(getRateLimitStoreSize()).toBe(MAX_RATE_LIMIT_BUCKETS);

      // Touch k:0 so it moves to MRU; k:1 becomes the oldest/LRU entry.
      const refreshZero = consumeRateLimit("k:0", cfg, now + 10);
      expect(refreshZero.remaining).toBe(3);

      // Inserting a new key must evict k:1 while keeping size <= MAX_RATE_LIMIT_BUCKETS.
      consumeRateLimit("k:new", cfg, now + 20);
      expect(getRateLimitStoreSize()).toBe(MAX_RATE_LIMIT_BUCKETS);

      // k:0 should still have its prior state (3 -> 2 remaining on next hit).
      const checkZero = consumeRateLimit("k:0", cfg, now + 30);
      expect(checkZero.remaining).toBe(2);

      // k:1 was evicted, so re-consuming starts fresh (remaining = maxRequests - 1 = 4)
      // and evicts the next oldest key (k:2).
      const checkOne = consumeRateLimit("k:1", cfg, now + 40);
      expect(checkOne.remaining).toBe(4);
      expect(getRateLimitStoreSize()).toBe(MAX_RATE_LIMIT_BUCKETS);
    });
  });

  describe("direct fallback throttling (*:ip:direct) outside production", () => {
    it("throttles checkStaffAuthRateLimit via staff_auth:ip:direct when IP is null in test/development", () => {
      for (const envName of ["test", "development"] as const) {
        resetRateLimitStore();
        vi.stubEnv("NODE_ENV", envName);

        for (let i = 0; i < STAFF_AUTH_RATE_LIMIT.maxRequests; i += 1) {
          const res = checkStaffAuthRateLimit(makeRequest(), `user-${i}@school.id`);
          expect(res.allowed).toBe(true);
        }

        const throttled = checkStaffAuthRateLimit(makeRequest(), "another-user@school.id");
        expect(throttled.allowed).toBe(false);
        expect(throttled.remaining).toBe(0);
        expect(throttled.retryAfterSeconds).toBeGreaterThan(0);
      }
    });

    it("throttles checkStudentExamJoinRateLimit via student_exam_join:ip:direct when IP is null outside production", () => {
      for (const envName of ["test", "development"] as const) {
        resetRateLimitStore();
        vi.stubEnv("NODE_ENV", envName);

        for (let i = 0; i < STUDENT_EXAM_JOIN_RATE_LIMIT.maxRequests; i += 1) {
          const res = checkStudentExamJoinRateLimit(makeRequest());
          expect(res.allowed).toBe(true);
        }

        const throttled = checkStudentExamJoinRateLimit(makeRequest());
        expect(throttled.allowed).toBe(false);
        expect(throttled.remaining).toBe(0);
        expect(throttled.retryAfterSeconds).toBeGreaterThan(0);
      }
    });

    it("throttles checkStudentGameJoinRateLimit via student_game_join:ip:direct when IP is null outside production", () => {
      for (const envName of ["test", "development"] as const) {
        resetRateLimitStore();
        vi.stubEnv("NODE_ENV", envName);

        for (let i = 0; i < STUDENT_GAME_JOIN_RATE_LIMIT.maxRequests; i += 1) {
          const res = checkStudentGameJoinRateLimit(makeRequest());
          expect(res.allowed).toBe(true);
        }

        const throttled = checkStudentGameJoinRateLimit(makeRequest());
        expect(throttled.allowed).toBe(false);
        expect(throttled.remaining).toBe(0);
        expect(throttled.retryAfterSeconds).toBeGreaterThan(0);
      }
    });
  });
});
