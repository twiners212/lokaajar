import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const DEFAULT_E2E_PORT = 3100;
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${DEFAULT_E2E_PORT}`;

const DEFAULT_TEST_ENV: Record<string, string> = {
  NEXT_PUBLIC_APP_URL: baseURL,
  BETTER_AUTH_URL: baseURL,
  DB_SCHEMA: "lokaajar_test",
  ENABLE_DEMO_SEED: "false",
  NEXT_PUBLIC_SUPABASE_URL: "https://ci-placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "ci-placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "ci-placeholder-service-role-key",
  SUPABASE_STORAGE_BUCKET: "lokaajar-files",
  REALTIME_CHANNEL_PREFIX: "lokaajar",
  BETTER_AUTH_SECRET: "test-only-better-auth-secret-at-least-32-chars",
  EXAM_JWT_SECRET: "test-only-exam-jwt-secret-distinct-at-least-32",
  AI_PROVIDER: "google",
  AI_MODEL: "gemini-2.5-flash-lite",
  AI_API_KEY: "test-only-ai-api-key",
  AI_TIMEOUT_MS: "25000",
  DB_STATEMENT_TIMEOUT_MS: "10000",
  PAYMENT_MODE: "xendit_sandbox",
  ALLOW_PORTFOLIO_DEMO_BILLING: "false",
  PAYMENT_WEBHOOK_SECRET: "test-only-webhook-secret",
  RESEND_API_KEY: "test-only-resend-api-key",
  CRON_SECRET: "test-only-cron-secret-at-least-32-characters-long",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_RELEASE: "0.1.0",
};

function parseEnvLocal(): Record<string, string> {
  const envLocalPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envLocalPath)) {
    return {};
  }

  const parsed: Record<string, string> = {};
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
    // Never inherit DB_SCHEMA, NODE_ENV, or app URLs from .env.local for E2E isolation.
    if (
      key === "DB_SCHEMA" ||
      key === "NODE_ENV" ||
      key === "NEXT_PUBLIC_APP_URL" ||
      key === "BETTER_AUTH_URL"
    ) {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    parsed[key] = value;
  }

  return parsed;
}

function buildIsolatedE2eEnv(): Record<string, string> {
  const envFromFile = parseEnvLocal();
  const resolved: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      resolved[key] = value;
    }
  }

  for (const [key, value] of Object.entries(envFromFile)) {
    if (!resolved[key] || resolved[key].trim() === "") {
      resolved[key] = value;
    }
  }

  for (const [key, fallback] of Object.entries(DEFAULT_TEST_ENV)) {
    if (!resolved[key] || resolved[key].trim() === "") {
      resolved[key] = fallback;
    }
  }

  // Fail-closed isolation: E2E tests MUST ONLY target lokaajar_test on the local test server.
  resolved.DB_SCHEMA = "lokaajar_test";
  resolved.ENABLE_DEMO_SEED = "false";
  resolved.PAYMENT_MODE = "xendit_sandbox";
  resolved.ALLOW_PORTFOLIO_DEMO_BILLING = "false";
  resolved.NEXT_PUBLIC_APP_URL = baseURL;
  resolved.BETTER_AUTH_URL = baseURL;

  return resolved;
}

const e2eEnv = buildIsolatedE2eEnv();

for (const [key, value] of Object.entries(e2eEnv)) {
  if (
    key === "DB_SCHEMA" ||
    key === "ENABLE_DEMO_SEED" ||
    key === "NEXT_PUBLIC_APP_URL" ||
    key === "BETTER_AUTH_URL" ||
    !process.env[key]
  ) {
    process.env[key] = value;
  }
}

const webServerEnv: Record<string, string> = {
  ...e2eEnv,
  NODE_ENV: "production",
};

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: {
    // Production server avoids dev-mode eval() blocked by strict CSP (script-src 'self' 'unsafe-inline')
    command: `pnpm exec next build && pnpm exec next start --hostname 127.0.0.1 --port ${DEFAULT_E2E_PORT}`,
    url: `${baseURL}/api/health?probe=live`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: webServerEnv,
  },
  projects: [
    {
      name: "mobile",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 375, height: 812 },
      },
    },
    {
      name: "desktop",
      testIgnore: [/test-004-exam-offline-lock\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 720 },
      },
    },
  ],
});
