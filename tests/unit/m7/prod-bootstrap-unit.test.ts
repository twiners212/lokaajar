import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertBootstrapTargetSchema,
  assertProductionBootstrapChecks,
  parseBootstrapCliArgs,
  resolveBootstrapPlan,
} from "../../../scripts/run-supabase-bootstrap";
import {
  inspectSqlSafety,
  runMigrationSafetyGuard,
  stripSqlComments,
} from "../../../scripts/migration-safety-guard";
import { resolveDbPoolMax } from "@/db";
import { resolveDbStatementTimeoutMs } from "@/db/tenant-context";
import { parseEnv } from "@/lib/env";

const PROD_BOOTSTRAP_SQL_PATH = path.resolve(process.cwd(), "scripts/supabase-bootstrap-prod.sql");

function buildBaseEnvInput(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: "development",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    DB_SCHEMA: "lokaajar_dev",
    ENABLE_DEMO_SEED: "false",
    DATABASE_URL: "postgresql://lokaajar_app:test@localhost:5432/postgres",
    DATABASE_MIGRATION_URL: "postgresql://postgres:test@localhost:5432/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    SUPABASE_STORAGE_BUCKET: "lokaajar-files",
    REALTIME_CHANNEL_PREFIX: "lokaajar",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:3000",
    EXAM_JWT_SECRET: "b".repeat(32),
    AI_PROVIDER: "google",
    AI_MODEL: "gemini-2.5-flash-lite",
    AI_API_KEY: "ai-key",
    AI_TIMEOUT_MS: "25000",
    PAYMENT_MODE: "demo_simulation",
    PAYMENT_WEBHOOK_SECRET: "webhook-secret",
    RESEND_API_KEY: "resend-key",
    SENTRY_DSN: "",
    SENTRY_RELEASE: "0.1.0",
    ...overrides,
  };
}

describe("M7 Production Supabase Bootstrap, Coexistence & DB Pool/Timeout Guards", () => {
  const originalTimeoutEnv = process.env.DB_STATEMENT_TIMEOUT_MS;

  afterEach(() => {
    if (originalTimeoutEnv === undefined) {
      delete process.env.DB_STATEMENT_TIMEOUT_MS;
    } else {
      process.env.DB_STATEMENT_TIMEOUT_MS = originalTimeoutEnv;
    }
  });

  it("passes inspectSqlSafety and runMigrationSafetyGuard on scripts/supabase-bootstrap-prod.sql with 0 public/auth violations", () => {
    const sqlContent = fs.readFileSync(PROD_BOOTSTRAP_SQL_PATH, "utf8");

    const safety = inspectSqlSafety(sqlContent, "scripts/supabase-bootstrap-prod.sql");
    expect(safety.safe).toBe(true);
    expect(safety.violations).toEqual([]);

    const guardSummary = runMigrationSafetyGuard(["scripts/supabase-bootstrap-prod.sql"]);
    expect(guardSummary.filesChecked).toBe(1);
    expect(guardSummary.allSafe).toBe(true);
  });

  it("enforces NOBYPASSRLS, isolated lokaajar privileges, and coexistence (no ALTER ROLE search_path) in supabase-bootstrap-prod.sql", () => {
    const rawSqlContent = fs.readFileSync(PROD_BOOTSTRAP_SQL_PATH, "utf8");
    const sqlContent = stripSqlComments(rawSqlContent);

    expect(sqlContent).toContain("CREATE SCHEMA IF NOT EXISTS lokaajar;");
    expect(sqlContent).toContain("NOSUPERUSER");
    expect(sqlContent).toContain("NOCREATEDB");
    expect(sqlContent).toContain("NOCREATEROLE");
    expect(sqlContent).toContain("NOINHERIT");
    expect(sqlContent).toContain("NOBYPASSRLS");
    expect(sqlContent).toContain("REVOKE ALL ON SCHEMA lokaajar FROM PUBLIC;");
    expect(sqlContent).toContain("GRANT USAGE ON SCHEMA lokaajar TO lokaajar_app;");
    expect(sqlContent).toContain(
      "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA lokaajar TO lokaajar_app;"
    );
    expect(sqlContent).toContain(
      "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA lokaajar TO lokaajar_app;"
    );
    expect(sqlContent).toContain("ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar");

    expect(sqlContent).not.toMatch(/ALTER\s+ROLE\s+lokaajar_app\s+SET\s+search_path/i);
    expect(sqlContent).not.toMatch(/\blokaajar_dev\b/i);
    expect(sqlContent).not.toMatch(/\blokaajar_test\b/i);
    expect(sqlContent).not.toMatch(/\bpublic\s*\./i);
    expect(sqlContent).not.toMatch(/\bauth\s*\./i);
  });

  it("enforces fail-closed --allow-production guard in scripts/run-supabase-bootstrap.ts", () => {
    expect(() => assertBootstrapTargetSchema("public", false)).toThrow(/forbidden/i);
    expect(() => assertBootstrapTargetSchema("auth", true)).toThrow(/forbidden/i);
    expect(() => assertBootstrapTargetSchema("lokaajar", false)).toThrow(/--allow-production/i);
    expect(() => assertBootstrapTargetSchema("lokaajar_dev", true)).toThrow(
      /can only be used with DB_SCHEMA=lokaajar/i
    );

    const devPlan = resolveBootstrapPlan({ targetSchema: "lokaajar_dev", allowProduction: false });
    expect(devPlan).toEqual({
      mode: "development",
      targetSchema: "lokaajar_dev",
      sqlRelativePath: "scripts/supabase-bootstrap.sql",
    });

    const prodPlan = resolveBootstrapPlan({ targetSchema: "lokaajar", allowProduction: true });
    expect(prodPlan).toEqual({
      mode: "production",
      targetSchema: "lokaajar",
      sqlRelativePath: "scripts/supabase-bootstrap-prod.sql",
    });

    expect(parseBootstrapCliArgs(["--allow-production", "--rotate-password"])).toEqual({
      allowProduction: true,
      rotatePassword: true,
    });
    expect(() => parseBootstrapCliArgs(["--unknown-flag"])).toThrow(/Unknown CLI argument/i);
  });

  it("verifies NOBYPASSRLS, schema existence, and shared-schema privilege isolation checks", () => {
    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: false },
        schemaExists: true,
        lokaajarUsage: true,
        publicCreate: false,
        authUsage: false,
      })
    ).not.toThrow();

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: undefined,
        schemaExists: true,
        lokaajarUsage: true,
        publicCreate: false,
        authUsage: false,
      })
    ).toThrow(/NOBYPASSRLS/i);

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: true },
        schemaExists: true,
        lokaajarUsage: true,
        publicCreate: false,
        authUsage: false,
      })
    ).toThrow(/NOBYPASSRLS/i);

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: false },
        schemaExists: false,
        lokaajarUsage: true,
        publicCreate: false,
        authUsage: false,
      })
    ).toThrow(/lokaajar/i);

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: false },
        schemaExists: true,
        lokaajarUsage: false,
        publicCreate: false,
        authUsage: false,
      })
    ).toThrow(/lacks USAGE/i);

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: false },
        schemaExists: true,
        lokaajarUsage: true,
        publicCreate: true,
        authUsage: false,
      })
    ).toThrow(/Coexistence failure/i);

    expect(() =>
      assertProductionBootstrapChecks({
        appRole: { rolname: "lokaajar_app", rolbypassrls: false },
        schemaExists: true,
        lokaajarUsage: true,
        publicCreate: false,
        authUsage: true,
      })
    ).toThrow(/Coexistence failure/i);
  });

  it("resolves DB pool max (5 in prod, 10 otherwise) and statement timeout defaults safely", () => {
    const devEnv = parseEnv(buildBaseEnvInput({ NODE_ENV: "development" }));
    const prodEnv = parseEnv(
      buildBaseEnvInput({
        NODE_ENV: "production",
        PAYMENT_MODE: "xendit_sandbox",
        CRON_SECRET: "c".repeat(32),
      })
    );
    const customPoolProdEnv = parseEnv(
      buildBaseEnvInput({
        NODE_ENV: "production",
        PAYMENT_MODE: "xendit_sandbox",
        CRON_SECRET: "c".repeat(32),
        DB_POOL_MAX: "3",
      })
    );

    expect(resolveDbPoolMax(devEnv)).toBe(10);
    expect(resolveDbPoolMax(prodEnv)).toBe(5);
    expect(resolveDbPoolMax(customPoolProdEnv)).toBe(3);

    delete process.env.DB_STATEMENT_TIMEOUT_MS;
    expect(resolveDbStatementTimeoutMs()).toBe(10_000);

    process.env.DB_STATEMENT_TIMEOUT_MS = "15000";
    expect(resolveDbStatementTimeoutMs()).toBe(15_000);
  });
});
