import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getEnv, parseEnv, resetEnvCache } from "@/lib/env";

function createValidEnvInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    NODE_ENV: "test",
    NEXT_PUBLIC_APP_URL: "https://test.lokaajar.example",
    DB_SCHEMA: "lokaajar_test",
    ENABLE_DEMO_SEED: "false",
    DATABASE_URL: "postgresql://test_app:test_pass@localhost:6543/postgres?pgbouncer=true",
    DATABASE_MIGRATION_URL: "postgresql://test_migrator:test_pass@localhost:5432/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://example-project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-supabase-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "test-supabase-service-role-key",
    SUPABASE_STORAGE_BUCKET: "lokaajar-files",
    REALTIME_CHANNEL_PREFIX: "lokaajar",
    BETTER_AUTH_SECRET: "test-better-auth-secret-at-least-32-chars-long",
    BETTER_AUTH_URL: "https://test.lokaajar.example",
    EXAM_JWT_SECRET: "test-exam-jwt-secret-distinct-at-least-32-chars",
    AI_PROVIDER: "google",
    AI_MODEL: "gemini-2.5-flash-lite",
    AI_API_KEY: "test-ai-api-key",
    AI_TIMEOUT_MS: "25000",
    PAYMENT_MODE: "demo_simulation",
    PAYMENT_WEBHOOK_SECRET: "test-payment-webhook-secret",
    RESEND_API_KEY: "test-resend-api-key",
    SENTRY_DSN: "",
    SENTRY_RELEASE: "0.1.0",
    ...overrides,
  };
}

describe("M0 env validation (src/lib/env.ts)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    resetEnvCache();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  it("parses a complete valid environment configuration", () => {
    const parsed = parseEnv(createValidEnvInput());

    expect(parsed.NODE_ENV).toBe("test");
    expect(parsed.DB_SCHEMA).toBe("lokaajar_test");
    expect(parsed.ENABLE_DEMO_SEED).toBe(false);
    expect(parsed.AI_TIMEOUT_MS).toBe(25_000);
    expect(parsed.PAYMENT_MODE).toBe("demo_simulation");
  });

  it("applies safe defaults for optional/defaulted fields", () => {
    const input = createValidEnvInput();
    delete input.DB_SCHEMA;
    delete input.ENABLE_DEMO_SEED;
    delete input.AI_TIMEOUT_MS;

    const parsed = parseEnv(input);

    expect(parsed.DB_SCHEMA).toBe("lokaajar_dev");
    expect(parsed.ENABLE_DEMO_SEED).toBe(false);
    expect(parsed.AI_TIMEOUT_MS).toBe(25_000);
  });

  it("fails fast when required environment variables are missing", () => {
    const input = createValidEnvInput();
    delete input.DATABASE_URL;
    delete input.AI_API_KEY;

    expect(() => parseEnv(input)).toThrow(/Environment validation failed/i);
    expect(() => parseEnv(input)).toThrow(/DATABASE_URL/);
    expect(() => parseEnv(input)).toThrow(/AI_API_KEY/);
  });

  it('rejects forbidden shared Supabase schemas ("public" and "auth")', () => {
    expect(() => parseEnv(createValidEnvInput({ DB_SCHEMA: "public" }))).toThrow(
      /must NOT be "public" or "auth"/
    );
    expect(() => parseEnv(createValidEnvInput({ DB_SCHEMA: "auth" }))).toThrow(
      /must NOT be "public" or "auth"/
    );
    expect(() => parseEnv(createValidEnvInput({ DB_SCHEMA: "PUBLIC" }))).toThrow(
      /Environment validation failed/
    );
  });

  it("rejects identical BETTER_AUTH_SECRET and EXAM_JWT_SECRET", () => {
    const sharedSecret = "identical-secret-string-that-is-over-32-characters";

    expect(() =>
      parseEnv(
        createValidEnvInput({
          BETTER_AUTH_SECRET: sharedSecret,
          EXAM_JWT_SECRET: sharedSecret,
        })
      )
    ).toThrow(/EXAM_JWT_SECRET must be distinct from BETTER_AUTH_SECRET/);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() => parseEnv(createValidEnvInput({ BETTER_AUTH_SECRET: "too-short" }))).toThrow(
      /BETTER_AUTH_SECRET must be at least 32 characters/
    );

    expect(() => parseEnv(createValidEnvInput({ EXAM_JWT_SECRET: "too-short" }))).toThrow(
      /EXAM_JWT_SECRET must be at least 32 characters/
    );
  });

  it("rejects ENABLE_DEMO_SEED=true when NODE_ENV=production", () => {
    expect(() =>
      parseEnv(createValidEnvInput({ NODE_ENV: "production", ENABLE_DEMO_SEED: "true" }))
    ).toThrow(/ENABLE_DEMO_SEED must be false in production/);
  });

  it("uses build-safe defaults when SKIP_ENV_VALIDATION=true and caches getEnv()", () => {
    process.env = {
      NODE_ENV: "test",
      SKIP_ENV_VALIDATION: "true",
      DB_SCHEMA: "lokaajar_test",
    };

    const first = getEnv();
    const second = getEnv();

    expect(first).toBe(second);
    expect(first.DB_SCHEMA).toBe("lokaajar_test");

    resetEnvCache();
    process.env.DB_SCHEMA = "lokaajar_dev";
    const third = getEnv();
    expect(third.DB_SCHEMA).toBe("lokaajar_dev");
  });

  it("fails fast when SKIP_ENV_VALIDATION=true with NODE_ENV=production and without NEXT_PHASE=phase-production-build", () => {
    process.env = {
      NODE_ENV: "production",
      SKIP_ENV_VALIDATION: "true",
      DB_SCHEMA: "lokaajar",
    };

    expect(() => getEnv()).toThrow(/Environment validation failed/i);
  });

  it("still uses build-safe defaults when NEXT_PHASE=phase-production-build in production", () => {
    process.env = {
      NODE_ENV: "production",
      NEXT_PHASE: "phase-production-build",
      DB_SCHEMA: "lokaajar",
    };

    const env = getEnv();
    expect(env.NODE_ENV).toBe("production");
    expect(env.DB_SCHEMA).toBe("lokaajar");
    expect(env.DATABASE_URL).toContain("postgresql://");
  });
});
