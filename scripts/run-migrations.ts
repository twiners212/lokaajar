import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { inspectSqlSafety } from "./migration-safety-guard";

const FORBIDDEN_SCHEMAS = new Set(["public", "auth"]);
const VALID_SCHEMA_PATTERN = /^[a-z_][a-z0-9_]*$/;

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface JournalFile {
  entries: JournalEntry[];
}

export interface ApplyMigrationsOptions {
  targetSchema: string;
  connectionString: string;
  migrationsDir?: string;
  allowProduction?: boolean;
}

export interface ApplyMigrationsResult {
  schema: string;
  appliedTags: string[];
  skippedTags: string[];
}

function loadEnvLocalIfPresent(): void {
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

function resolveSslOption(connectionString: string): "require" | undefined {
  try {
    const parsed = new URL(connectionString);
    if (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    ) {
      return undefined;
    }
    return "require";
  } catch {
    return undefined;
  }
}

function assertValidTargetSchema(targetSchema: string, allowProduction: boolean): string {
  const normalized = targetSchema.trim();
  if (FORBIDDEN_SCHEMAS.has(normalized.toLowerCase())) {
    throw new Error(
      `Forbidden DB_SCHEMA "${normalized}". LokaAjar migrations must never touch "public" or "auth".`
    );
  }
  if (!VALID_SCHEMA_PATTERN.test(normalized)) {
    throw new Error(`Invalid DB_SCHEMA "${normalized}". Expected snake_case identifier.`);
  }
  if (normalized === "lokaajar" && !allowProduction) {
    throw new Error(
      'Refusing to migrate production schema "lokaajar" without explicit allowProduction authorization.'
    );
  }
  return normalized;
}

function rewriteMigrationSqlForSchema(sqlContent: string, targetSchema: string): string {
  if (targetSchema === "lokaajar_dev") {
    return sqlContent;
  }
  return sqlContent.replace(/"lokaajar_dev"/g, `"${targetSchema}"`);
}

function splitMigrationStatements(sqlContent: string): string[] {
  return sqlContent
    .split("--> statement-breakpoint")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

/**
 * Applies versioned Drizzle SQL migrations to an isolated PostgreSQL schema (`DB_SCHEMA`),
 * tracking migration history strictly inside `"<DB_SCHEMA>"."__drizzle_migrations"`.
 */
export async function applyVersionedMigrations(
  options: ApplyMigrationsOptions
): Promise<ApplyMigrationsResult> {
  const schema = assertValidTargetSchema(options.targetSchema, options.allowProduction ?? false);
  const migrationsDir =
    options.migrationsDir ?? path.resolve(process.cwd(), "src", "db", "migrations");
  const journalPath = path.join(migrationsDir, "meta", "_journal.json");

  if (!fs.existsSync(journalPath)) {
    throw new Error(`Migration journal not found at ${journalPath}`);
  }

  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as JournalFile;
  const appliedTags: string[] = [];
  const skippedTags: string[] = [];

  const sql = postgres(options.connectionString, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    ssl: resolveSslOption(options.connectionString),
  });

  try {
    await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await sql.unsafe(`
      CREATE TABLE IF NOT EXISTS "${schema}"."__drizzle_migrations" (
        id serial PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);

    const existingRows = await sql<{ hash: string }[]>`
      SELECT hash FROM ${sql(`${schema}.__drizzle_migrations`)}
    `;
    const appliedHashes = new Set(existingRows.map((row) => row.hash));

    for (const entry of journal.entries) {
      const migrationPath = path.join(migrationsDir, `${entry.tag}.sql`);
      if (!fs.existsSync(migrationPath)) {
        throw new Error(`Missing migration SQL file: ${migrationPath}`);
      }

      const rawSql = fs.readFileSync(migrationPath, "utf8");
      const safety = inspectSqlSafety(rawSql, `${entry.tag}.sql`);
      if (!safety.safe) {
        const firstViolation = safety.violations[0];
        throw new Error(
          `Migration safety guard rejected ${entry.tag}.sql: ${firstViolation?.rule ?? "UNSAFE_SQL"}`
        );
      }

      const rawHash = crypto.createHash("sha256").update(rawSql).digest("hex");
      const normalizedLfHash = crypto
        .createHash("sha256")
        .update(rawSql.replace(/\r\n/g, "\n"))
        .digest("hex");
      if (appliedHashes.has(rawHash) || appliedHashes.has(normalizedLfHash)) {
        skippedTags.push(entry.tag);
        continue;
      }

      const rewrittenSql = rewriteMigrationSqlForSchema(rawSql, schema);
      const rewrittenSafety = inspectSqlSafety(rewrittenSql, `${entry.tag}.sql`);
      if (!rewrittenSafety.safe) {
        throw new Error(`Rewritten SQL for ${entry.tag}.sql failed safety check.`);
      }

      const statements = splitMigrationStatements(rewrittenSql);
      await sql.begin(async (tx) => {
        for (const statement of statements) {
          await tx.unsafe(statement);
        }
        await tx.unsafe(
          `INSERT INTO "${schema}"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
          [normalizedLfHash, entry.when]
        );
      });

      appliedTags.push(entry.tag);
    }

    return { schema, appliedTags, skippedTags };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function isExecutedAsCli(): boolean {
  const argvPath = process.argv[1];
  if (!argvPath) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(argvPath)).href;
}

if (isExecutedAsCli()) {
  loadEnvLocalIfPresent();
  const targetSchema = (process.env.DB_SCHEMA || "lokaajar_dev").trim();
  const connectionString = process.env.DATABASE_MIGRATION_URL?.trim();
  const allowProduction =
    process.argv.includes("--allow-production") || process.env.ALLOW_PROD_MIGRATION === "true";

  if (!connectionString) {
    console.error("[db:migrate] ERROR: DATABASE_MIGRATION_URL is required.");
    process.exit(1);
  }

  applyVersionedMigrations({
    targetSchema,
    connectionString,
    allowProduction,
  })
    .then((result) => {
      console.log(
        `[db:migrate] PASS (${result.schema}): applied=${result.appliedTags.length} [${result.appliedTags.join(", ")}], skipped=${result.skippedTags.length}`
      );
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : "Migration failed";
      console.error(`[db:migrate] ERROR: ${message}`);
      process.exit(1);
    });
}
