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
    DB_STATEMENT_TIMEOUT_MS: "10000",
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
    ALLOW_PORTFOLIO_DEMO_BILLING: "false",
    PAYMENT_WEBHOOK_SECRET: "test-payment-webhook-secret",
    RESEND_API_KEY: "test-resend-api-key",
    CRON_SECRET: "test-cron-secret-at-least-32-characters-long",
    SENTRY_DSN: "",
    NEXT_PUBLIC_SENTRY_DSN: "",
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
    expect(parsed.DB_POOL_MAX).toBeUndefined();
    expect(parsed.DB_STATEMENT_TIMEOUT_MS).toBe(10_000);
    expect(parsed.AI_TIMEOUT_MS).toBe(25_000);
    expect(parsed.PAYMENT_MODE).toBe("demo_simulation");
    expect(parsed.ALLOW_PORTFOLIO_DEMO_BILLING).toBe(false);
    expect(parsed.CRON_SECRET).toBe("test-cron-secret-at-least-32-characters-long");
    expect(parsed.NEXT_PUBLIC_SENTRY_DSN).toBe("");
  });

  it("applies safe defaults for optional/defaulted fields", () => {
    const input = createValidEnvInput();
    delete input.DB_SCHEMA;
    delete input.ENABLE_DEMO_SEED;
    delete input.AI_TIMEOUT_MS;
    delete input.DB_STATEMENT_TIMEOUT_MS;
    delete input.CRON_SECRET;
    delete input.NEXT_PUBLIC_SENTRY_DSN;
    delete input.ALLOW_PORTFOLIO_DEMO_BILLING;

    const parsed = parseEnv(input);

    expect(parsed.DB_SCHEMA).toBe("lokaajar_dev");
    expect(parsed.ENABLE_DEMO_SEED).toBe(false);
    expect(parsed.DB_POOL_MAX).toBeUndefined();
    expect(parsed.DB_STATEMENT_TIMEOUT_MS).toBe(10_000);
    expect(parsed.AI_TIMEOUT_MS).toBe(25_000);
    expect(parsed.CRON_SECRET).toBe("");
    expect(parsed.NEXT_PUBLIC_SENTRY_DSN).toBe("");
    expect(parsed.ALLOW_PORTFOLIO_DEMO_BILLING).toBe(false);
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
      parseEnv(
        createValidEnvInput({
          NODE_ENV: "production",
          PAYMENT_MODE: "xendit_sandbox",
          ENABLE_DEMO_SEED: "true",
        })
      )
    ).toThrow(/ENABLE_DEMO_SEED must be false in production/);
  });

  it("validates DB_POOL_MAX (optional int 1..20) and DB_STATEMENT_TIMEOUT_MS (int 1000..60000)", () => {
    expect(parseEnv(createValidEnvInput({ DB_POOL_MAX: "" })).DB_POOL_MAX).toBeUndefined();
    expect(parseEnv(createValidEnvInput({ DB_POOL_MAX: "1" })).DB_POOL_MAX).toBe(1);
    expect(parseEnv(createValidEnvInput({ DB_POOL_MAX: "20" })).DB_POOL_MAX).toBe(20);
    expect(() => parseEnv(createValidEnvInput({ DB_POOL_MAX: "0" }))).toThrow(/DB_POOL_MAX/);
    expect(() => parseEnv(createValidEnvInput({ DB_POOL_MAX: "21" }))).toThrow(/DB_POOL_MAX/);
    expect(() => parseEnv(createValidEnvInput({ DB_POOL_MAX: "2.5" }))).toThrow(/DB_POOL_MAX/);

    expect(
      parseEnv(createValidEnvInput({ DB_STATEMENT_TIMEOUT_MS: "" })).DB_STATEMENT_TIMEOUT_MS
    ).toBe(10_000);
    expect(
      parseEnv(createValidEnvInput({ DB_STATEMENT_TIMEOUT_MS: "1000" })).DB_STATEMENT_TIMEOUT_MS
    ).toBe(1000);
    expect(
      parseEnv(createValidEnvInput({ DB_STATEMENT_TIMEOUT_MS: "60000" })).DB_STATEMENT_TIMEOUT_MS
    ).toBe(60_000);
    expect(() => parseEnv(createValidEnvInput({ DB_STATEMENT_TIMEOUT_MS: "999" }))).toThrow(
      /DB_STATEMENT_TIMEOUT_MS/
    );
    expect(() => parseEnv(createValidEnvInput({ DB_STATEMENT_TIMEOUT_MS: "60001" }))).toThrow(
      /DB_STATEMENT_TIMEOUT_MS/
    );
  });

  it("requires CRON_SECRET >= 32 chars in production only", () => {
    expect(
      parseEnv(createValidEnvInput({ NODE_ENV: "development", CRON_SECRET: "" })).CRON_SECRET
    ).toBe("");

    expect(() =>
      parseEnv(
        createValidEnvInput({
          NODE_ENV: "production",
          PAYMENT_MODE: "xendit_sandbox",
          CRON_SECRET: "",
        })
      )
    ).toThrow(/CRON_SECRET must be at least 32 characters in production/);

    expect(() =>
      parseEnv(
        createValidEnvInput({
          NODE_ENV: "production",
          PAYMENT_MODE: "xendit_sandbox",
          CRON_SECRET: "short-secret-under-32-chars",
        })
      )
    ).toThrow(/CRON_SECRET must be at least 32 characters in production/);

    const validProd = parseEnv(
      createValidEnvInput({
        NODE_ENV: "production",
        PAYMENT_MODE: "xendit_sandbox",
        CRON_SECRET: "a".repeat(32),
      })
    );
    expect(validProd.CRON_SECRET).toBe("a".repeat(32));
  });

  it("requires explicit ALLOW_PORTFOLIO_DEMO_BILLING=true when PAYMENT_MODE=demo_simulation in production", () => {
    expect(() =>
      parseEnv(
        createValidEnvInput({
          NODE_ENV: "production",
          PAYMENT_MODE: "demo_simulation",
          ALLOW_PORTFOLIO_DEMO_BILLING: "false",
        })
      )
    ).toThrow(/ALLOW_PORTFOLIO_DEMO_BILLING=true/);

    const allowedDemoProd = parseEnv(
      createValidEnvInput({
        NODE_ENV: "production",
        PAYMENT_MODE: "demo_simulation",
        ALLOW_PORTFOLIO_DEMO_BILLING: "true",
      })
    );
    expect(allowedDemoProd.ALLOW_PORTFOLIO_DEMO_BILLING).toBe(true);

    const sandboxProd = parseEnv(
      createValidEnvInput({
        NODE_ENV: "production",
        PAYMENT_MODE: "xendit_sandbox",
        ALLOW_PORTFOLIO_DEMO_BILLING: "false",
      })
    );
    expect(sandboxProd.PAYMENT_MODE).toBe("xendit_sandbox");
    expect(sandboxProd.ALLOW_PORTFOLIO_DEMO_BILLING).toBe(false);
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
    expect(env.PAYMENT_MODE).toBe("xendit_sandbox");
    expect(env.ALLOW_PORTFOLIO_DEMO_BILLING).toBe(false);
    expect(env.CRON_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.DB_STATEMENT_TIMEOUT_MS).toBe(10_000);
    expect(env.NEXT_PUBLIC_SENTRY_DSN).toBe("");
  });
});
