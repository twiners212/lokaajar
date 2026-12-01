import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { GET as healthGet } from "../src/app/api/health/route";
import { getSqlClient } from "../src/db";
import { resetEnvCache } from "../src/lib/env";
import { runMigrationSafetyGuard } from "./migration-safety-guard";

const PLACEHOLDER_MARKER_REGEX = /<[^>]+>|\[YOUR-DATABASE-PASSWORD\]|CHANGE_ME/i;
const FORBIDDEN_SCHEMAS = new Set(["public", "auth"]);

interface EnvFileEntry {
  rawLine: string;
  key?: string;
  value?: string;
}

function parseEnvFile(content: string): {
  entries: EnvFileEntry[];
  values: Record<string, string>;
} {
  const lines = content.split(/\r?\n/);
  const entries: EnvFileEntry[] = [];
  const values: Record<string, string> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      entries.push({ rawLine: line });
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      entries.push({ rawLine: line });
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    values[key] = value;
    entries.push({ rawLine: line, key, value });
  }

  return { entries, values };
}

function serializeEnvWithUpdates(
  entries: EnvFileEntry[],
  updates: Record<string, string>,
  lineEnding: string
): string {
  const updatedKeys = new Set<string>();
  const outputLines = entries.map((entry) => {
    if (entry.key && Object.prototype.hasOwnProperty.call(updates, entry.key)) {
      updatedKeys.add(entry.key);
      return `${entry.key}=${updates[entry.key]}`;
    }
    return entry.rawLine;
  });

  for (const [key, value] of Object.entries(updates)) {
    if (!updatedKeys.has(key)) {
      outputLines.push(`${key}=${value}`);
    }
  }

  return outputLines.join(lineEnding);
}

function isUnsetOrPlaceholder(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || PLACEHOLDER_MARKER_REGEX.test(trimmed);
}

function extractProjectRef(supabaseUrl: string, migrationUrl: URL): string | null {
  try {
    const parsedSupabase = new URL(supabaseUrl);
    const hostParts = parsedSupabase.hostname.split(".");
    if (hostParts.length >= 3 && hostParts[1] === "supabase" && hostParts[0]) {
      return hostParts[0];
    }
  } catch {
    // Fall through to migration URL heuristics
  }

  const userParts = decodeURIComponent(migrationUrl.username).split(".");
  if (userParts.length === 2 && userParts[1]) {
    return userParts[1];
  }

  if (migrationUrl.hostname.startsWith("db.")) {
    const parts = migrationUrl.hostname.split(".");
    if (parts.length >= 3 && parts[1]) {
      return parts[1];
    }
  }

  return null;
}

function extractExistingRuntimePassword(existingDatabaseUrl: string | undefined): string | null {
  if (isUnsetOrPlaceholder(existingDatabaseUrl)) {
    return null;
  }
  try {
    const parsed = new URL(existingDatabaseUrl as string);
    const pass = decodeURIComponent(parsed.password);
    if (pass && !PLACEHOLDER_MARKER_REGEX.test(pass) && pass.length >= 24) {
      return pass;
    }
  } catch {
    return null;
  }
  return null;
}

function buildRuntimeDatabaseUrl(params: {
  migrationUrl: URL;
  existingDatabaseUrl: string | undefined;
  projectRef: string | null;
  runtimePassword: string;
}): { url: string; mode: "supavisor_pooler" | "direct" } {
  const { migrationUrl, existingDatabaseUrl, projectRef, runtimePassword } = params;
  const dbPath =
    migrationUrl.pathname && migrationUrl.pathname !== "/" ? migrationUrl.pathname : "/postgres";

  let poolerHost: string | null = null;
  if (migrationUrl.hostname.includes("pooler.supabase.com")) {
    poolerHost = migrationUrl.hostname;
  } else if (!isUnsetOrPlaceholder(existingDatabaseUrl)) {
    try {
      const existingParsed = new URL(existingDatabaseUrl as string);
      if (existingParsed.hostname.includes("pooler.supabase.com")) {
        poolerHost = existingParsed.hostname;
      }
    } catch {
      // Ignore unparseable existing URL
    }
  }

  if (poolerHost) {
    const username = projectRef ? `lokaajar_app.${projectRef}` : "lokaajar_app";
    return {
      url: `postgresql://${username}:${runtimePassword}@${poolerHost}:6543${dbPath}?pgbouncer=true&sslmode=require`,
      mode: "supavisor_pooler",
    };
  }

  const port = migrationUrl.port || "5432";
  const sslMode =
    migrationUrl.searchParams.get("sslmode") ??
    (migrationUrl.hostname.endsWith(".supabase.co") ? "require" : null);
  const query = sslMode ? `?sslmode=${encodeURIComponent(sslMode)}` : "";

  return {
    url: `postgresql://lokaajar_app:${runtimePassword}@${migrationUrl.hostname}:${port}${dbPath}${query}`,
    mode: "direct",
  };
}

async function ensurePrivateBucket(
  supabaseUrl: string,
  serviceRoleKey: string,
  bucketName: string
): Promise<"created" | "already_private" | "updated_to_private"> {
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: existingBucket, error: getError } = await supabase.storage.getBucket(bucketName);

  if (existingBucket && !getError) {
    if (existingBucket.public) {
      const { error: updateError } = await supabase.storage.updateBucket(bucketName, {
        public: false,
      });
      if (updateError) {
        throw new Error(`Failed to enforce private visibility on bucket "${bucketName}"`);
      }
      return "updated_to_private";
    }
    return "already_private";
  }

  const { error: createError } = await supabase.storage.createBucket(bucketName, {
    public: false,
  });

  if (createError) {
    throw new Error(
      `Failed to create private Storage bucket "${bucketName}": ${createError.message}`
    );
  }

  return "created";
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const envLocalPath = path.join(cwd, ".env.local");
  const bootstrapSqlPath = path.join(cwd, "scripts", "supabase-bootstrap.sql");

  if (!fs.existsSync(envLocalPath)) {
    throw new Error(".env.local not found. Copy .env.example to .env.local first.");
  }
  if (!fs.existsSync(bootstrapSqlPath)) {
    throw new Error("scripts/supabase-bootstrap.sql not found.");
  }

  const rawEnvContent = fs.readFileSync(envLocalPath, "utf8");
  const lineEnding = rawEnvContent.includes("\r\n") ? "\r\n" : "\n";
  const { entries, values } = parseEnvFile(rawEnvContent);

  const requiredKeys = [
    "DATABASE_MIGRATION_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ] as const;

  const missingKeys = requiredKeys.filter((key) => isUnsetOrPlaceholder(values[key]));
  if (missingKeys.length > 0) {
    console.error(
      `[db:bootstrap] Missing or placeholder Supabase values in .env.local: ${missingKeys.join(", ")}`
    );
    process.exit(1);
  }

  const targetSchema = (values.DB_SCHEMA || "lokaajar_dev").trim();
  if (FORBIDDEN_SCHEMAS.has(targetSchema.toLowerCase())) {
    throw new Error(`DB_SCHEMA "${targetSchema}" is forbidden.`);
  }

  const guardResult = runMigrationSafetyGuard(["scripts/supabase-bootstrap.sql"]);
  if (!guardResult.allSafe) {
    console.error(
      "[db:bootstrap] Migration safety guard failed for scripts/supabase-bootstrap.sql."
    );
    process.exit(1);
  }
  console.log("[db:bootstrap] 1/5 Migration safety guard passed (0 public./auth. violations).");

  const migrationUrlString = values.DATABASE_MIGRATION_URL as string;
  const migrationUrl = new URL(migrationUrlString);
  const supabaseUrl = values.NEXT_PUBLIC_SUPABASE_URL as string;
  const serviceRoleKey = values.SUPABASE_SERVICE_ROLE_KEY as string;
  const bucketName = (values.SUPABASE_STORAGE_BUCKET || "lokaajar-files").trim();

  const shouldRotatePassword = process.argv.includes("--rotate-password");
  const existingPassword = shouldRotatePassword
    ? null
    : extractExistingRuntimePassword(values.DATABASE_URL);
  const runtimePassword = existingPassword ?? crypto.randomBytes(24).toString("hex");

  const projectRef = extractProjectRef(supabaseUrl, migrationUrl);
  const { url: runtimeDatabaseUrl, mode: connectionMode } = buildRuntimeDatabaseUrl({
    migrationUrl,
    existingDatabaseUrl: values.DATABASE_URL,
    projectRef,
    runtimePassword,
  });

  const bootstrapTemplate = fs.readFileSync(bootstrapSqlPath, "utf8");
  const executableSql = bootstrapTemplate.replaceAll(
    "CHANGE_ME_STRONG_RUNTIME_PASSWORD",
    runtimePassword
  );

  const isLocalMigrationHost =
    migrationUrl.hostname === "localhost" ||
    migrationUrl.hostname === "127.0.0.1" ||
    migrationUrl.hostname === "::1";

  const migrationSql = postgres(migrationUrlString, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    ssl: isLocalMigrationHost ? undefined : "require",
  });

  try {
    await migrationSql.unsafe(executableSql);

    const roleRows = await migrationSql<{ rolname: string; rolbypassrls: boolean }[]>`
      SELECT rolname, rolbypassrls
      FROM pg_catalog.pg_roles
      WHERE rolname = 'lokaajar_app'
    `;
    const appRole = roleRows[0];
    if (!appRole || appRole.rolbypassrls) {
      throw new Error("Role lokaajar_app verification failed: expected NOBYPASSRLS.");
    }

    const schemaRows = await migrationSql<{ nspname: string }[]>`
      SELECT nspname
      FROM pg_catalog.pg_namespace
      WHERE nspname IN ('lokaajar_dev', 'lokaajar_test')
      ORDER BY nspname
    `;
    if (schemaRows.length !== 2) {
      throw new Error("Expected schemas lokaajar_dev and lokaajar_test were not both created.");
    }
  } finally {
    await migrationSql.end({ timeout: 5 });
  }
  console.log(
    "[db:bootstrap] 2/5 Schemas lokaajar_dev & lokaajar_test and NOBYPASSRLS role lokaajar_app verified."
  );

  const envUpdates: Record<string, string> = {
    DATABASE_URL: runtimeDatabaseUrl,
  };

  if (
    isUnsetOrPlaceholder(values.BETTER_AUTH_SECRET) ||
    (values.BETTER_AUTH_SECRET?.length ?? 0) < 32
  ) {
    envUpdates.BETTER_AUTH_SECRET = crypto.randomBytes(32).toString("hex");
  }
  if (
    isUnsetOrPlaceholder(values.EXAM_JWT_SECRET) ||
    (values.EXAM_JWT_SECRET?.length ?? 0) < 32 ||
    values.EXAM_JWT_SECRET === (envUpdates.BETTER_AUTH_SECRET ?? values.BETTER_AUTH_SECRET)
  ) {
    envUpdates.EXAM_JWT_SECRET = crypto.randomBytes(32).toString("hex");
  }

  const updatedEnvContent = serializeEnvWithUpdates(entries, envUpdates, lineEnding);
  fs.writeFileSync(envLocalPath, updatedEnvContent, { encoding: "utf8", mode: 0o600 });
  console.log(
    `[db:bootstrap] 3/5 Updated DATABASE_URL in .env.local (${connectionMode} mode, credentials redacted).`
  );

  const bucketStatus = await ensurePrivateBucket(supabaseUrl, serviceRoleKey, bucketName);
  console.log(`[db:bootstrap] 4/5 Private Storage bucket "${bucketName}" ready (${bucketStatus}).`);

  const mergedValues = { ...values, ...envUpdates };
  for (const [key, val] of Object.entries(mergedValues)) {
    process.env[key] = val;
  }
  resetEnvCache();

  const healthRes = await healthGet(new Request("http://localhost:3000/api/health?probe=ready"));
  const healthBody = (await healthRes.json()) as {
    ok?: boolean;
    data?: { status?: string; schema?: string };
    error?: { code?: string; message?: string };
  };

  try {
    await getSqlClient().end({ timeout: 5 });
  } catch {
    // Ignore pool shutdown errors during CLI exit
  }

  if (healthRes.status !== 200 || !healthBody.ok || healthBody.data?.schema !== targetSchema) {
    console.error(
      `[db:bootstrap] Readiness probe failed: HTTP ${healthRes.status} (${healthBody.error?.code ?? "UNKNOWN"})`
    );
    process.exit(1);
  }

  console.log(
    `[db:bootstrap] 5/5 GET /api/health?probe=ready -> HTTP ${healthRes.status} (schema: ${healthBody.data.schema}).`
  );
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "Bootstrap failed";
  console.error(`[db:bootstrap] ERROR: ${message}`);
  process.exit(1);
});
