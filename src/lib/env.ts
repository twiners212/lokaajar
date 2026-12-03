import { z } from "zod";

const FORBIDDEN_DB_SCHEMAS = new Set(["public", "auth"]);

const booleanFromEnv = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((val) => (typeof val === "boolean" ? val : val === "true"));

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, "Database URL is required")
  .refine(
    (val) => val.startsWith("postgresql://") || val.startsWith("postgres://"),
    "Must be a valid PostgreSQL connection string (postgresql:// or postgres://)"
  );

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    NEXT_PUBLIC_APP_URL: z.string().trim().url("NEXT_PUBLIC_APP_URL must be a valid URL"),
    DB_SCHEMA: z
      .string()
      .trim()
      .min(1, "DB_SCHEMA cannot be empty")
      .regex(/^[a-z_][a-z0-9_]*$/, "DB_SCHEMA must be a valid lowercase snake_case identifier")
      .default("lokaajar_dev")
      .refine(
        (val) => !FORBIDDEN_DB_SCHEMAS.has(val.toLowerCase()),
        'DB_SCHEMA must NOT be "public" or "auth" (shared Supabase isolation rule)'
      ),
    ENABLE_DEMO_SEED: booleanFromEnv.default(false),

    DATABASE_URL: postgresUrlSchema,
    DATABASE_MIGRATION_URL: postgresUrlSchema,
    DB_POOL_MAX: z.preprocess(
      (val) => (val === "" ? undefined : val),
      z.coerce
        .number()
        .int("DB_POOL_MAX must be an integer")
        .min(1, "DB_POOL_MAX must be at least 1")
        .max(20, "DB_POOL_MAX must not exceed 20")
        .optional()
    ),
    DB_STATEMENT_TIMEOUT_MS: z.preprocess(
      (val) => (val === "" ? undefined : val),
      z.coerce
        .number()
        .int("DB_STATEMENT_TIMEOUT_MS must be an integer")
        .min(1000, "DB_STATEMENT_TIMEOUT_MS must be at least 1000ms")
        .max(60_000, "DB_STATEMENT_TIMEOUT_MS must not exceed 60000ms")
        .default(10_000)
    ),

    NEXT_PUBLIC_SUPABASE_URL: z.string().trim().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z
      .string()
      .trim()
      .min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
    SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
    SUPABASE_STORAGE_BUCKET: z
      .string()
      .trim()
      .min(1, "SUPABASE_STORAGE_BUCKET is required")
      .default("lokaajar-files"),
    REALTIME_CHANNEL_PREFIX: z
      .string()
      .trim()
      .min(1, "REALTIME_CHANNEL_PREFIX is required")
      .default("lokaajar"),

    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.string().trim().url("BETTER_AUTH_URL must be a valid URL"),
    EXAM_JWT_SECRET: z.string().min(32, "EXAM_JWT_SECRET must be at least 32 characters"),

    AI_PROVIDER: z.enum(["google", "anthropic"]).default("google"),
    AI_MODEL: z.string().trim().min(1, "AI_MODEL is required").default("gemini-2.5-flash-lite"),
    AI_API_KEY: z.string().trim().min(1, "AI_API_KEY is required"),
    AI_TIMEOUT_MS: z.coerce
      .number()
      .int("AI_TIMEOUT_MS must be an integer")
      .positive("AI_TIMEOUT_MS must be positive")
      .max(120_000, "AI_TIMEOUT_MS must not exceed 120000ms")
      .default(25_000),

    PAYMENT_MODE: z
      .enum(["demo_simulation", "xendit_sandbox", "midtrans_sandbox"])
      .default("demo_simulation"),
    ALLOW_PORTFOLIO_DEMO_BILLING: booleanFromEnv.default(false),
    PAYMENT_WEBHOOK_SECRET: z.string().trim().min(1, "PAYMENT_WEBHOOK_SECRET is required"),
    RESEND_API_KEY: z.string().trim().min(1, "RESEND_API_KEY is required"),
    CRON_SECRET: z.string().trim().default(""),
    SENTRY_DSN: z.string().trim().optional().default(""),
    NEXT_PUBLIC_SENTRY_DSN: z.string().trim().optional().default(""),
    SENTRY_RELEASE: z.string().trim().min(1).default("0.1.0"),
  })
  .superRefine((data, ctx) => {
    if (data.BETTER_AUTH_SECRET === data.EXAM_JWT_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["EXAM_JWT_SECRET"],
        message: "EXAM_JWT_SECRET must be distinct from BETTER_AUTH_SECRET",
      });
    }

    if (data.NODE_ENV === "production" && data.ENABLE_DEMO_SEED) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ENABLE_DEMO_SEED"],
        message: "ENABLE_DEMO_SEED must be false in production",
      });
    }

    if (data.NODE_ENV === "production" && data.CRON_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CRON_SECRET"],
        message: "CRON_SECRET must be at least 32 characters in production",
      });
    }

    if (
      data.NODE_ENV === "production" &&
      data.PAYMENT_MODE === "demo_simulation" &&
      !data.ALLOW_PORTFOLIO_DEMO_BILLING
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ALLOW_PORTFOLIO_DEMO_BILLING"],
        message:
          "PAYMENT_MODE=demo_simulation in production requires explicit ALLOW_PORTFOLIO_DEMO_BILLING=true",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, unknown>): Env {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    const formattedIssues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Environment validation failed: ${formattedIssues}`);
  }
  return result.data;
}

const BUILD_SAFE_DEFAULTS: Record<string, string> = {
  NODE_ENV: "production",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  DB_SCHEMA: "lokaajar_dev",
  ENABLE_DEMO_SEED: "false",
  DATABASE_URL: "postgresql://build_placeholder:placeholder@localhost:5432/postgres",
  DATABASE_MIGRATION_URL: "postgresql://build_placeholder:placeholder@localhost:5432/postgres",
  DB_STATEMENT_TIMEOUT_MS: "10000",
  NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "build-placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "build-placeholder-service-role-key",
  SUPABASE_STORAGE_BUCKET: "lokaajar-files",
  REALTIME_CHANNEL_PREFIX: "lokaajar",
  BETTER_AUTH_SECRET: "build-only-placeholder-better-auth-secret-32chars",
  BETTER_AUTH_URL: "http://localhost:3000",
  EXAM_JWT_SECRET: "build-only-placeholder-exam-jwt-secret-distinct32",
  AI_PROVIDER: "google",
  AI_MODEL: "gemini-2.5-flash-lite",
  AI_API_KEY: "build-placeholder-ai-key",
  AI_TIMEOUT_MS: "25000",
  PAYMENT_MODE: "xendit_sandbox",
  ALLOW_PORTFOLIO_DEMO_BILLING: "false",
  PAYMENT_WEBHOOK_SECRET: "build-placeholder-webhook-secret",
  RESEND_API_KEY: "build-placeholder-resend-key",
  CRON_SECRET: "build-only-placeholder-cron-secret-at-least-32chars",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_RELEASE: "0.1.0",
};

let cachedEnv: Env | null = null;

function isBuildOrSkipValidation(): boolean {
  return (
    process.env.NEXT_PHASE === "phase-production-build" ||
    (process.env.SKIP_ENV_VALIDATION === "true" && process.env.NODE_ENV !== "production")
  );
}

export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  if (isBuildOrSkipValidation()) {
    const merged: Record<string, unknown> = { ...BUILD_SAFE_DEFAULTS };
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && value !== "") {
        merged[key] = value;
      }
    }
    cachedEnv = parseEnv(merged);
    return cachedEnv;
  }

  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
