import fs from "node:fs";
import path from "node:path";
import { resetEnvCache } from "../../../src/lib/env";

function loadEnvLocalWithoutOverwriting(): void {
  const envLocalPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envLocalPath)) {
    return;
  }

  const content = fs.readFileSync(envLocalPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    // Never load DB_SCHEMA from .env.local in integration tests (must stay lokaajar_test).
    if (key === "DB_SCHEMA" || key === "NODE_ENV") {
      continue;
    }
    if (process.env[key] !== undefined && process.env[key] !== "") {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

loadEnvLocalWithoutOverwriting();

// Fail-closed test environment isolation: integration tests MUST ONLY target lokaajar_test.
const writableEnv = process.env as Record<string, string | undefined>;
writableEnv.NODE_ENV = "test";
writableEnv.DB_SCHEMA = "lokaajar_test";
writableEnv.ENABLE_DEMO_SEED = "false";

const TEST_DEFAULT_ENV: Record<string, string> = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "https://ci-placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "ci-placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "ci-placeholder-service-role-key",
  SUPABASE_STORAGE_BUCKET: "lokaajar-files",
  REALTIME_CHANNEL_PREFIX: "lokaajar",
  BETTER_AUTH_SECRET: "test-only-better-auth-secret-at-least-32-chars",
  BETTER_AUTH_URL: "http://localhost:3000",
  EXAM_JWT_SECRET: "test-only-exam-jwt-secret-distinct-at-least-32",
  AI_PROVIDER: "google",
  AI_MODEL: "gemini-2.5-flash-lite",
  AI_API_KEY: "test-only-ai-api-key",
  AI_TIMEOUT_MS: "25000",
  PAYMENT_MODE: "demo_simulation",
  ALLOW_PORTFOLIO_DEMO_BILLING: "false",
  PAYMENT_WEBHOOK_SECRET: "test-only-webhook-secret",
  RESEND_API_KEY: "test-only-resend-api-key",
  CRON_SECRET: "test-only-cron-secret-at-least-32-characters-long",
  DB_STATEMENT_TIMEOUT_MS: "10000",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_RELEASE: "0.1.0",
};

for (const [key, fallbackValue] of Object.entries(TEST_DEFAULT_ENV)) {
  if (!process.env[key] || process.env[key]?.trim() === "") {
    process.env[key] = fallbackValue;
  }
}

// Keep BETTER_AUTH_URL on http://localhost:3000 during integration test requests
if (process.env.BETTER_AUTH_URL?.startsWith("https://")) {
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
}
if (process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")) {
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
}

resetEnvCache();

if (process.env.DB_SCHEMA !== "lokaajar_test") {
  throw new Error(
    `Safety abort: integration tests must use DB_SCHEMA=lokaajar_test, got "${process.env.DB_SCHEMA}".`
  );
}
