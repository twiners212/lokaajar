import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { inspectSqlSafety } from "./migration-safety-guard";

const FORBIDDEN_SHARED_SCHEMAS = new Set([
  "public",
  "auth",
  "pg_catalog",
  "information_schema",
  "pg_toast",
]);
const RESERVED_APP_SCHEMAS = new Set([
  "lokaajar",
  "lokaajar_dev",
  "lokaajar_test",
  "lokaajar_staging",
]);
const VALID_SCHEMA_PATTERN = /^[a-z_][a-z0-9_]*$/;
const DRILL_SCHEMA_PATTERN = /^lokaajar_restore_drill_[a-z0-9_]{4,38}$/;

export type CommandExecFn = (
  file: string,
  args: readonly string[],
  options?: ExecFileSyncOptions
) => Buffer | string;

export interface ToolProbeResult {
  available: boolean;
  version: string | null;
}

export interface PostgresClientToolsStatus {
  pgDump: ToolProbeResult;
  pgRestore: ToolProbeResult;
  psql: ToolProbeResult;
  allAvailable: boolean;
  missing: string[];
}

export interface SchemaVerificationSummary {
  sourceSchema: string;
  drillSchema: string;
  tableCount: number;
  rowCountMismatches: Array<{ table: string; sourceCount: number; drillCount: number }>;
  rlsTablesChecked: number;
  rlsParityPassed: boolean;
  rlsParityMismatches: string[];
  policyParityPassed: boolean;
  policyParityMismatches: string[];
  seedCountsVerified: boolean;
  failClosedRlsProbePassed: boolean;
  test003Executed: boolean;
}

export interface DrillOptions {
  sourceSchema: string;
  tempSchema?: string;
  connectionString?: string;
  dryRun?: boolean;
  backupOnly?: boolean;
  allowProductionBackup?: boolean;
  outputFile?: string;
  suffix?: string;
  withTest003?: boolean;
}

export interface DrillPlanCommand {
  binary: "pg_dump" | "pg_restore" | "psql";
  args: string[];
}

export interface DrillReport {
  mode: "dry-run" | "backup-only" | "live-drill";
  sourceSchema: string;
  tempSchema: string | null;
  databaseUrlConfigured: boolean;
  redactedDatabaseTarget: string | null;
  tools: PostgresClientToolsStatus;
  plannedCommands: DrillPlanCommand[];
  verification: SchemaVerificationSummary | null;
  cleanupVerified: boolean;
  remainingDrillSchemas: string[];
}

export interface DrillDependencies {
  execFile: CommandExecFn;
  fs: typeof fs;
  verifyRestoredSchema: (params: {
    connectionString: string;
    sourceSchema: string;
    drillSchema: string;
  }) => Promise<SchemaVerificationSummary>;
  dropDrillSchema: (connectionString: string, drillSchema: string) => Promise<string[]>;
  runTest003Suites: () => void;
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

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function resolveSslOption(connectionString: string): "require" | undefined {
  try {
    const parsed = new URL(connectionString);
    return isLocalHostname(parsed.hostname) ? undefined : "require";
  } catch {
    return undefined;
  }
}

/**
 * Redacts credentials from PostgreSQL connection strings before logging or error reporting.
 */
export function redactConnectionString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const dbName = parsed.pathname.replace(/^\//, "") || "postgres";
    const port = parsed.port || "5432";
    return `${parsed.protocol}//[REDACTED]@${parsed.hostname}:${port}/${dbName}`;
  } catch {
    return "[REDACTED_DATABASE_URL]";
  }
}

/**
 * Validates the source schema for backup/drill.
 * Unconditionally blocks Supabase shared/system schemas (`public`, `auth`, `pg_*`)
 * and blocks production `lokaajar` unless `allowProductionBackup` is explicitly granted.
 */
export function assertValidSourceSchema(
  sourceSchema: string,
  options: { allowProductionBackup?: boolean } = {}
): string {
  const normalized = sourceSchema.trim();
  const lower = normalized.toLowerCase();

  if (!normalized) {
    throw new Error("Source schema cannot be empty.");
  }
  if (FORBIDDEN_SHARED_SCHEMAS.has(lower) || lower.startsWith("pg_")) {
    throw new Error(
      `Forbidden source schema "${normalized}". Shared Supabase and system schemas ("public", "auth", "pg_*") must never be targeted.`
    );
  }
  if (!VALID_SCHEMA_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid source schema "${normalized}". Must match lowercase snake_case PostgreSQL identifier.`
    );
  }
  if (lower === "lokaajar" && !options.allowProductionBackup) {
    throw new Error(
      'Refusing to target production schema "lokaajar" without explicit --allow-production-backup authorization.'
    );
  }

  return normalized;
}

/**
 * Validates that any restore/drop target is strictly an ephemeral `lokaajar_restore_drill_*` schema.
 * Guarantees `DROP SCHEMA` / `psql` restore can NEVER target `public`, `auth`, `lokaajar`, `lokaajar_dev`, or `lokaajar_test`.
 */
export function assertValidRestoreDrillSchema(targetSchema: string): string {
  const normalized = targetSchema.trim();
  const lower = normalized.toLowerCase();

  if (FORBIDDEN_SHARED_SCHEMAS.has(lower) || lower.startsWith("pg_")) {
    throw new Error(
      `Forbidden restore/drop schema "${normalized}". Never touch shared "public", "auth", or system schemas.`
    );
  }
  if (RESERVED_APP_SCHEMAS.has(lower)) {
    throw new Error(
      `Forbidden restore/drop schema "${normalized}". Never restore into or drop live/test application schemas.`
    );
  }
  if (!DRILL_SCHEMA_PATTERN.test(normalized) || normalized.length > 63) {
    throw new Error(
      `Invalid ephemeral drill schema "${normalized}". Expected pattern "lokaajar_restore_drill_<suffix>" (<= 63 chars).`
    );
  }

  return normalized;
}

/**
 * Builds a unique PostgreSQL-safe ephemeral schema name `lokaajar_restore_drill_<timestamp>_<rand>`.
 */
export function buildTempDrillSchemaName(now = new Date(), customSuffix?: string): string {
  if (customSuffix !== undefined) {
    const cleaned = customSuffix
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    return assertValidRestoreDrillSchema(`lokaajar_restore_drill_${cleaned}`);
  }

  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join("");
  const rand = crypto.randomBytes(3).toString("hex");
  return assertValidRestoreDrillSchema(`lokaajar_restore_drill_${stamp}_${rand}`);
}

/**
 * Builds strict array arguments for `pg_dump` (no shell interpolation, no credentials in argv).
 */
export function buildPgDumpArgs(params: {
  sourceSchema: string;
  dumpFilePath: string;
  allowProductionBackup?: boolean;
}): string[] {
  const validatedSource = assertValidSourceSchema(params.sourceSchema, {
    allowProductionBackup: params.allowProductionBackup,
  });
  return [
    "--schema",
    validatedSource,
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--file",
    params.dumpFilePath,
  ];
}

/**
 * Builds strict array arguments for `pg_restore` converting a custom archive into plain SQL for schema remapping.
 */
export function buildPgRestoreToSqlArgs(params: {
  dumpFilePath: string;
  outputSqlPath: string;
}): string[] {
  return ["--no-owner", "--no-privileges", "--file", params.outputSqlPath, params.dumpFilePath];
}

/**
 * Builds strict array arguments for `psql` executing the rewritten SQL inside a single transaction.
 */
export function buildPsqlExecuteArgs(params: { sqlFilePath: string }): string[] {
  return ["--set", "ON_ERROR_STOP=1", "--single-transaction", "--file", params.sqlFilePath];
}

/**
 * Extracts libpq environment variables (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGSSLMODE`)
 * from `DATABASE_MIGRATION_URL` so credentials never appear in `execFileSync` argv or process lists.
 */
export function buildLibpqEnv(
  connectionString: string,
  baseEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("Invalid DATABASE_MIGRATION_URL format.");
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("DATABASE_MIGRATION_URL must use postgresql:// or postgres:// protocol.");
  }
  if (!parsed.hostname) {
    throw new Error("DATABASE_MIGRATION_URL is missing hostname.");
  }

  const sslMode =
    parsed.searchParams.get("sslmode") || (isLocalHostname(parsed.hostname) ? "prefer" : "require");

  return {
    ...baseEnv,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || "5432",
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: parsed.pathname.replace(/^\//, "") || "postgres",
    PGSSLMODE: sslMode,
  };
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rewriteSearchPathClause(line: string, sourceSchema: string, targetSchema: string): string {
  const escaped = escapeRegExp(sourceSchema);
  const tokenRegex = new RegExp(`(?<![a-zA-Z0-9_])("?)${escaped}\\1(?![a-zA-Z0-9_])`, "g");
  return line.replace(tokenRegex, (_match, quote: string) =>
    quote ? `"${targetSchema}"` : targetSchema
  );
}

/**
 * Rewrites `pg_restore` plain SQL statements from `sourceSchema` into `targetDrillSchema`
 * while preserving `COPY ... FROM stdin;` data rows and non-schema literals (e.g. `'lokaajar:game:'` or `lokaajar_app`).
 */
export function rewriteDumpSqlForDrillSchema(
  sqlContent: string,
  sourceSchema: string,
  targetDrillSchema: string
): string {
  const safeSource = assertValidSourceSchema(sourceSchema, { allowProductionBackup: true });
  const safeTarget = assertValidRestoreDrillSchema(targetDrillSchema);
  const escapedSource = escapeRegExp(safeSource);

  const createSchemaRegex = new RegExp(
    `^(\\s*CREATE\\s+SCHEMA\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?)("?)${escapedSource}\\2(\\s*;?\\s*)$`,
    "i"
  );
  const alterOrCommentSchemaRegex = new RegExp(
    `^(\\s*(?:ALTER|COMMENT\\s+ON)\\s+SCHEMA\\s+)("?)${escapedSource}\\2\\b`,
    "i"
  );
  const onSchemaRegex = new RegExp(`(\\bON\\s+SCHEMA\\s+)("?)${escapedSource}\\2\\b`, "gi");
  const topLevelSearchPathRegex = /^\s*SET\s+search_path\s*(=|TO)\s+/i;
  const functionSearchPathRegex = /\bSET\s+search_path\s*(=|TO)\s+[^\n;]+/gi;
  const qualifiedIdentifierRegex = new RegExp(
    `(?<![a-zA-Z0-9_])("?)${escapedSource}\\1(\\s*\\.)`,
    "g"
  );
  const copyStartRegex = /^\s*COPY\s+.+\s+FROM\s+stdin\s*;\s*$/i;

  const lineEnding = sqlContent.includes("\r\n") ? "\r\n" : "\n";
  const lines = sqlContent.split(/\r?\n/);
  const output: string[] = [];
  let inCopyData = false;

  for (const line of lines) {
    if (inCopyData) {
      output.push(line);
      if (line === "\\.") {
        inCopyData = false;
      }
      continue;
    }

    if (line.trimStart().startsWith("--")) {
      output.push(line);
      continue;
    }

    let rewritten = line;

    if (createSchemaRegex.test(rewritten)) {
      rewritten = `CREATE SCHEMA IF NOT EXISTS "${safeTarget}";`;
    } else {
      if (alterOrCommentSchemaRegex.test(rewritten)) {
        rewritten = rewritten.replace(alterOrCommentSchemaRegex, `$1"${safeTarget}"`);
      }
      rewritten = rewritten.replace(onSchemaRegex, `$1"${safeTarget}"`);

      if (topLevelSearchPathRegex.test(rewritten)) {
        rewritten = rewriteSearchPathClause(rewritten, safeSource, safeTarget);
      } else {
        rewritten = rewritten.replace(functionSearchPathRegex, (clause) =>
          rewriteSearchPathClause(clause, safeSource, safeTarget)
        );
      }

      rewritten = rewritten.replace(
        qualifiedIdentifierRegex,
        (_match, quote: string, dot: string) =>
          quote ? `"${safeTarget}"${dot}` : `${safeTarget}${dot}`
      );
    }

    output.push(rewritten);

    if (copyStartRegex.test(rewritten)) {
      inCopyData = true;
    }
  }

  return output.join(lineEnding);
}

/**
 * Strips `COPY ... FROM stdin; ... \.` payloads and psql meta-commands, then runs the repo's
 * `inspectSqlSafety` check to confirm the dumped schema has zero references to `public.`/`auth.`.
 */
export function inspectRewrittenSqlForCoexistence(sqlContent: string): void {
  const lines = sqlContent.split(/\r?\n/);
  const ddlLines: string[] = [];
  let inCopyData = false;

  for (const line of lines) {
    if (inCopyData) {
      if (line === "\\.") {
        inCopyData = false;
      }
      continue;
    }

    if (line.trimStart().startsWith("\\")) {
      continue;
    }

    ddlLines.push(line);
    if (/^\s*COPY\s+.+\s+FROM\s+stdin\s*;\s*$/i.test(line)) {
      inCopyData = true;
    }
  }

  const safety = inspectSqlSafety(ddlLines.join("\n"), "restored-drill.sql");
  if (!safety.safe) {
    const summary = safety.violations
      .slice(0, 5)
      .map((v) => `${v.rule}@L${v.line}:${v.match}`)
      .join(", ");
    throw new Error(`Rewritten drill SQL failed shared-Supabase safety guard: ${summary}`);
  }
}

function probeSingleTool(binary: string, runner: CommandExecFn): ToolProbeResult {
  try {
    const out = runner(binary, ["--version"], { stdio: "pipe", encoding: "utf8" });
    const version = String(out).trim().split(/\r?\n/)[0] ?? null;
    return { available: true, version };
  } catch {
    return { available: false, version: null };
  }
}

/**
 * Checks PATH availability of `pg_dump`, `pg_restore`, and `psql` cleanly using `execFileSync` array args.
 */
export function checkPostgresClientTools(
  runner: CommandExecFn = execFileSync
): PostgresClientToolsStatus {
  const pgDump = probeSingleTool("pg_dump", runner);
  const pgRestore = probeSingleTool("pg_restore", runner);
  const psql = probeSingleTool("psql", runner);

  const missing: string[] = [];
  if (!pgDump.available) missing.push("pg_dump");
  if (!pgRestore.available) missing.push("pg_restore");
  if (!psql.available) missing.push("psql");

  return {
    pgDump,
    pgRestore,
    psql,
    allAvailable: missing.length === 0,
    missing,
  };
}

function sanitizeExecError(err: unknown, connectionString?: string): Error {
  const rawMessage = err instanceof Error ? err.message : String(err);
  let cleaned = rawMessage.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]");
  if (connectionString) {
    cleaned = cleaned.replaceAll(connectionString, redactConnectionString(connectionString));
  }
  return new Error(cleaned);
}

interface TableInfoRow {
  tablename: string;
  relrowsecurity: boolean;
  relforcerowsecurity: boolean;
}

interface PolicyCountRow {
  tablename: string;
  policy_count: number;
}

async function fetchSchemaTables(sql: postgres.Sql, schemaName: string): Promise<TableInfoRow[]> {
  return sql<TableInfoRow[]>`
    SELECT
      c.relname AS tablename,
      c.relrowsecurity,
      c.relforcerowsecurity
    FROM pg_catalog.pg_class c
    INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schemaName}
      AND c.relkind = 'r'
    ORDER BY c.relname ASC
  `;
}

async function fetchPolicyCounts(
  sql: postgres.Sql,
  schemaName: string
): Promise<Map<string, number>> {
  const rows = await sql<PolicyCountRow[]>`
    SELECT
      tablename,
      count(*)::int AS policy_count
    FROM pg_catalog.pg_policies
    WHERE schemaname = ${schemaName}
    GROUP BY tablename
    ORDER BY tablename ASC
  `;
  return new Map(rows.map((r) => [r.tablename, r.policy_count]));
}

async function countTableRows(
  sql: postgres.Sql,
  schemaName: string,
  tableName: string
): Promise<number> {
  const rows = await sql<{ cnt: number }[]>`
    SELECT count(*)::int AS cnt
    FROM ${sql(schemaName)}.${sql(tableName)}
  `;
  return rows[0]?.cnt ?? 0;
}

/**
 * Verifies table parity, row count parity, `FORCE ROW LEVEL SECURITY` parity, policy parity,
 * system seed presence, and fail-closed `TEST-003` RLS isolation inside the restored drill schema.
 */
export async function verifyRestoredDrillSchema(params: {
  connectionString: string;
  sourceSchema: string;
  drillSchema: string;
}): Promise<SchemaVerificationSummary> {
  const sourceSchema = assertValidSourceSchema(params.sourceSchema, {
    allowProductionBackup: true,
  });
  const drillSchema = assertValidRestoreDrillSchema(params.drillSchema);

  const sql = postgres(params.connectionString, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    ssl: resolveSslOption(params.connectionString),
  });

  try {
    const sourceTables = await fetchSchemaTables(sql, sourceSchema);
    const drillTables = await fetchSchemaTables(sql, drillSchema);

    const sourceNames = sourceTables.map((t) => t.tablename);
    const drillNames = drillTables.map((t) => t.tablename);

    if (
      sourceNames.length === 0 ||
      sourceNames.length !== drillNames.length ||
      sourceNames.some((name, idx) => name !== drillNames[idx])
    ) {
      throw new Error(
        `Table parity mismatch between "${sourceSchema}" (${sourceNames.length} tables) and "${drillSchema}" (${drillNames.length} tables).`
      );
    }

    const rowCountMismatches: Array<{ table: string; sourceCount: number; drillCount: number }> =
      [];
    for (const table of sourceTables) {
      const sourceCount = await countTableRows(sql, sourceSchema, table.tablename);
      const drillCount = await countTableRows(sql, drillSchema, table.tablename);
      if (sourceCount !== drillCount) {
        rowCountMismatches.push({
          table: table.tablename,
          sourceCount,
          drillCount,
        });
      }
    }
    if (rowCountMismatches.length > 0) {
      throw new Error(
        `Row count parity failed for ${rowCountMismatches.map((m) => `${m.table}(${m.sourceCount}!=${m.drillCount})`).join(", ")}`
      );
    }

    const rlsParityMismatches: string[] = [];
    let rlsTablesChecked = 0;
    const drillMap = new Map(drillTables.map((t) => [t.tablename, t]));

    for (const src of sourceTables) {
      const dst = drillMap.get(src.tablename);
      if (!dst) continue;
      if (src.relrowsecurity || src.relforcerowsecurity) {
        rlsTablesChecked += 1;
      }
      if (
        src.relrowsecurity !== dst.relrowsecurity ||
        src.relforcerowsecurity !== dst.relforcerowsecurity
      ) {
        rlsParityMismatches.push(src.tablename);
      }
    }
    if (rlsParityMismatches.length > 0) {
      throw new Error(
        `ENABLE/FORCE ROW LEVEL SECURITY parity mismatch on tables: ${rlsParityMismatches.join(", ")}`
      );
    }

    const sourcePolicies = await fetchPolicyCounts(sql, sourceSchema);
    const drillPolicies = await fetchPolicyCounts(sql, drillSchema);
    const policyParityMismatches: string[] = [];
    for (const [tableName, srcPolicyCount] of sourcePolicies.entries()) {
      const dstPolicyCount = drillPolicies.get(tableName) ?? 0;
      if (srcPolicyCount !== dstPolicyCount) {
        policyParityMismatches.push(`${tableName}(${srcPolicyCount}!=${dstPolicyCount})`);
      }
    }
    if (policyParityMismatches.length > 0) {
      throw new Error(`RLS policy count parity mismatch: ${policyParityMismatches.join(", ")}`);
    }

    let seedCountsVerified = true;
    if (sourceNames.includes("subscription_plans")) {
      const plansCount = await countTableRows(sql, drillSchema, "subscription_plans");
      if (plansCount < 4) {
        seedCountsVerified = false;
      }
    }
    if (sourceNames.includes("curriculum_cp_references")) {
      const cpCount = await countTableRows(sql, drillSchema, "curriculum_cp_references");
      if (cpCount < 20) {
        seedCountsVerified = false;
      }
    }

    // Fail-closed TEST-003 RLS probe inside a rolled-back transaction against the restored schema
    let failClosedRlsProbePassed = false;
    const roleRows = await sql<{ rolname: string; rolbypassrls: boolean }[]>`
      SELECT rolname, rolbypassrls
      FROM pg_catalog.pg_roles
      WHERE rolname = 'lokaajar_app'
    `;
    const appRole = roleRows[0];

    if (appRole) {
      if (appRole.rolbypassrls) {
        throw new Error('Security failure: role "lokaajar_app" must have NOBYPASSRLS.');
      }

      const privRows = await sql<{ public_create: boolean; auth_usage: boolean }[]>`
        SELECT
          has_schema_privilege('lokaajar_app', 'public', 'CREATE') AS public_create,
          CASE
            WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth')
              THEN has_schema_privilege('lokaajar_app', 'auth', 'USAGE')
            ELSE false
          END AS auth_usage
      `;
      if (privRows[0]?.public_create || privRows[0]?.auth_usage) {
        throw new Error(
          'Coexistence failure: "lokaajar_app" has unexpected privileges on public/auth.'
        );
      }

      if (sourceNames.includes("tenants")) {
        const probeTenantId = crypto.randomUUID();
        const wrongTenantId = crypto.randomUUID();
        const rollbackSentinel = "__ROLLBACK_DRILL_PROBE__";

        try {
          await sql.begin(async (tx) => {
            await tx.unsafe(
              `INSERT INTO "${drillSchema}"."tenants" ("id", "name", "institution_type", "levels") VALUES ($1, $2, 'SEKOLAH', ARRAY['SMP'])`,
              [probeTenantId, "Drill Probe School"]
            );
            await tx.unsafe(`GRANT USAGE ON SCHEMA "${drillSchema}" TO lokaajar_app`);
            await tx.unsafe(`GRANT SELECT ON "${drillSchema}"."tenants" TO lokaajar_app`);
            await tx.unsafe(`SET LOCAL ROLE lokaajar_app`);

            const withoutContext = await tx.unsafe<{ cnt: number }[]>(
              `SELECT count(*)::int AS cnt FROM "${drillSchema}"."tenants" WHERE "id" = $1`,
              [probeTenantId]
            );
            if ((withoutContext[0]?.cnt ?? -1) !== 0) {
              throw new Error(
                "Fail-closed RLS check failed: row visible without app.current_tenant_id."
              );
            }

            await tx.unsafe(`SELECT set_config('app.current_tenant_id', $1, true)`, [
              wrongTenantId,
            ]);
            const wrongContext = await tx.unsafe<{ cnt: number }[]>(
              `SELECT count(*)::int AS cnt FROM "${drillSchema}"."tenants" WHERE "id" = $1`,
              [probeTenantId]
            );
            if ((wrongContext[0]?.cnt ?? -1) !== 0) {
              throw new Error("Cross-tenant RLS check failed: wrong tenant saw probe row.");
            }

            await tx.unsafe(`SELECT set_config('app.current_tenant_id', $1, true)`, [
              probeTenantId,
            ]);
            const ownContext = await tx.unsafe<{ cnt: number }[]>(
              `SELECT count(*)::int AS cnt FROM "${drillSchema}"."tenants" WHERE "id" = $1`,
              [probeTenantId]
            );
            if ((ownContext[0]?.cnt ?? 0) !== 1) {
              throw new Error("Tenant RLS check failed: owning tenant could not read probe row.");
            }

            throw new Error(rollbackSentinel);
          });
        } catch (err: unknown) {
          if (!(err instanceof Error) || err.message !== rollbackSentinel) {
            throw err;
          }
        }
        failClosedRlsProbePassed = true;
      }
    }

    return {
      sourceSchema,
      drillSchema,
      tableCount: drillTables.length,
      rowCountMismatches,
      rlsTablesChecked,
      rlsParityPassed: true,
      rlsParityMismatches,
      policyParityPassed: true,
      policyParityMismatches,
      seedCountsVerified,
      failClosedRlsProbePassed,
      test003Executed: false,
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Drops ONLY a validated ephemeral `lokaajar_restore_drill_*` schema and confirms zero drill schemas remain.
 */
export async function dropTempDrillSchema(
  connectionString: string,
  drillSchema: string
): Promise<string[]> {
  const safeDrillSchema = assertValidRestoreDrillSchema(drillSchema);
  const sql = postgres(connectionString, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    ssl: resolveSslOption(connectionString),
  });

  try {
    await sql.unsafe(`DROP SCHEMA IF EXISTS "${safeDrillSchema}" CASCADE`);
    const remaining = await sql<{ nspname: string }[]>`
      SELECT nspname
      FROM pg_catalog.pg_namespace
      WHERE nspname LIKE 'lokaajar_restore_drill_%'
      ORDER BY nspname ASC
    `;
    return remaining.map((r) => r.nspname);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function defaultRunTest003Suites(): void {
  const vitestEntry = path.resolve(process.cwd(), "node_modules", "vitest", "vitest.mjs");
  execFileSync(
    process.execPath,
    [
      vitestEntry,
      "run",
      "tests/integration/test-003-rls-isolation.test.ts",
      "tests/integration/test-003-m3-curriculum-shared-library.test.ts",
      "tests/integration/test-003-m4-exam-rls-isolation.test.ts",
      "tests/integration/test-003-m6-erasure-rls.test.ts",
    ],
    { stdio: "inherit" }
  );
}

/**
 * Executes a safe logical backup and ephemeral restore drill (or `--dry-run` / `--backup-only`).
 */
export async function runBackupRestoreDrill(
  options: DrillOptions,
  partialDeps: Partial<DrillDependencies> = {}
): Promise<DrillReport> {
  const deps: DrillDependencies = {
    execFile: partialDeps.execFile ?? execFileSync,
    fs: partialDeps.fs ?? fs,
    verifyRestoredSchema: partialDeps.verifyRestoredSchema ?? verifyRestoredDrillSchema,
    dropDrillSchema: partialDeps.dropDrillSchema ?? dropTempDrillSchema,
    runTest003Suites: partialDeps.runTest003Suites ?? defaultRunTest003Suites,
  };

  const sourceSchema = assertValidSourceSchema(options.sourceSchema, {
    allowProductionBackup: options.allowProductionBackup ?? false,
  });
  const backupOnly = options.backupOnly ?? false;
  const dryRun = options.dryRun ?? false;
  const tempSchema = backupOnly
    ? null
    : options.tempSchema
      ? assertValidRestoreDrillSchema(options.tempSchema)
      : buildTempDrillSchemaName(new Date(), options.suffix);

  const connectionString = options.connectionString?.trim() || "";
  const databaseUrlConfigured = connectionString.length > 0;
  const redactedDatabaseTarget = databaseUrlConfigured
    ? redactConnectionString(connectionString)
    : null;

  const tools = checkPostgresClientTools(deps.execFile);

  const previewDumpPath =
    options.outputFile ?? path.join(os.tmpdir(), `${sourceSchema}-logical-backup.dump`);
  const previewRawSqlPath = path.join(os.tmpdir(), `${sourceSchema}-raw.sql`);
  const previewRewrittenSqlPath = path.join(os.tmpdir(), `${sourceSchema}-rewritten.sql`);

  const plannedCommands: DrillPlanCommand[] = [
    {
      binary: "pg_dump",
      args: buildPgDumpArgs({
        sourceSchema,
        dumpFilePath: previewDumpPath,
        allowProductionBackup: options.allowProductionBackup,
      }),
    },
  ];

  if (!backupOnly) {
    plannedCommands.push(
      {
        binary: "pg_restore",
        args: buildPgRestoreToSqlArgs({
          dumpFilePath: previewDumpPath,
          outputSqlPath: previewRawSqlPath,
        }),
      },
      {
        binary: "psql",
        args: buildPsqlExecuteArgs({ sqlFilePath: previewRewrittenSqlPath }),
      }
    );
  }

  if (dryRun) {
    if (databaseUrlConfigured) {
      buildLibpqEnv(connectionString);
    }
    return {
      mode: "dry-run",
      sourceSchema,
      tempSchema,
      databaseUrlConfigured,
      redactedDatabaseTarget,
      tools,
      plannedCommands,
      verification: null,
      cleanupVerified: true,
      remainingDrillSchemas: [],
    };
  }

  if (!databaseUrlConfigured) {
    throw new Error("DATABASE_MIGRATION_URL is required for live backup/restore drill execution.");
  }

  const libpqEnv = buildLibpqEnv(connectionString);
  const requiredMissing = backupOnly ? (tools.pgDump.available ? [] : ["pg_dump"]) : tools.missing;

  if (requiredMissing.length > 0) {
    throw new Error(
      `Missing PostgreSQL client tool(s) on PATH: ${requiredMissing.join(", ")}. Run with --dry-run locally or execute in CI/staging with postgresql-client installed.`
    );
  }

  const workDir = deps.fs.mkdtempSync(path.join(os.tmpdir(), "lokaajar-drill-"));
  const dumpFilePath = options.outputFile
    ? path.resolve(options.outputFile)
    : path.join(workDir, `${sourceSchema}.dump`);
  const rawSqlPath = path.join(workDir, "raw.sql");
  const rewrittenSqlPath = path.join(workDir, "rewritten.sql");

  let verification: SchemaVerificationSummary | null = null;
  let remainingDrillSchemas: string[] = [];
  let cleanupVerified = false;

  try {
    try {
      deps.execFile(
        "pg_dump",
        buildPgDumpArgs({
          sourceSchema,
          dumpFilePath,
          allowProductionBackup: options.allowProductionBackup,
        }),
        { env: libpqEnv, stdio: "pipe" }
      );
    } catch (err) {
      throw sanitizeExecError(err, connectionString);
    }

    if (backupOnly) {
      return {
        mode: "backup-only",
        sourceSchema,
        tempSchema: null,
        databaseUrlConfigured,
        redactedDatabaseTarget,
        tools,
        plannedCommands: [
          {
            binary: "pg_dump",
            args: buildPgDumpArgs({
              sourceSchema,
              dumpFilePath,
              allowProductionBackup: options.allowProductionBackup,
            }),
          },
        ],
        verification: null,
        cleanupVerified: true,
        remainingDrillSchemas: [],
      };
    }

    const activeTempSchema = assertValidRestoreDrillSchema(tempSchema as string);

    try {
      deps.execFile(
        "pg_restore",
        buildPgRestoreToSqlArgs({ dumpFilePath, outputSqlPath: rawSqlPath }),
        { stdio: "pipe" }
      );
    } catch (err) {
      throw sanitizeExecError(err, connectionString);
    }

    const rawSql = deps.fs.readFileSync(rawSqlPath, "utf8");
    const rewrittenSql = rewriteDumpSqlForDrillSchema(rawSql, sourceSchema, activeTempSchema);
    inspectRewrittenSqlForCoexistence(rewrittenSql);
    deps.fs.writeFileSync(rewrittenSqlPath, rewrittenSql, "utf8");

    try {
      deps.execFile("psql", buildPsqlExecuteArgs({ sqlFilePath: rewrittenSqlPath }), {
        env: libpqEnv,
        stdio: "pipe",
      });
    } catch (err) {
      throw sanitizeExecError(err, connectionString);
    }

    verification = await deps.verifyRestoredSchema({
      connectionString,
      sourceSchema,
      drillSchema: activeTempSchema,
    });
  } finally {
    if (!backupOnly && tempSchema) {
      const safeTempSchema = assertValidRestoreDrillSchema(tempSchema);
      remainingDrillSchemas = await deps.dropDrillSchema(connectionString, safeTempSchema);
      cleanupVerified = !remainingDrillSchemas.includes(safeTempSchema);
    } else {
      cleanupVerified = true;
    }

    try {
      deps.fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore temp directory removal failures on exit
    }
  }

  if (options.withTest003 && verification) {
    deps.runTest003Suites();
    verification = { ...verification, test003Executed: true };
  }

  return {
    mode: "live-drill",
    sourceSchema,
    tempSchema,
    databaseUrlConfigured,
    redactedDatabaseTarget,
    tools,
    plannedCommands,
    verification,
    cleanupVerified,
    remainingDrillSchemas,
  };
}

export function parseCliArgs(argv: string[], defaultSchema = "lokaajar_test"): DrillOptions {
  let sourceSchema = defaultSchema;
  let dryRun = false;
  let backupOnly = false;
  let allowProductionBackup = false;
  let outputFile: string | undefined;
  let suffix: string | undefined;
  let withTest003 = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--backup-only") {
      backupOnly = true;
    } else if (arg === "--allow-production-backup") {
      allowProductionBackup = true;
    } else if (arg === "--with-test-003") {
      withTest003 = true;
    } else if (arg === "--source-schema" || arg === "--schema") {
      const nextVal = argv[i + 1];
      if (!nextVal) {
        throw new Error(`${arg} requires a schema name.`);
      }
      sourceSchema = nextVal;
      i += 1;
    } else if (arg.startsWith("--source-schema=")) {
      sourceSchema = arg.slice("--source-schema=".length);
    } else if (arg.startsWith("--schema=")) {
      sourceSchema = arg.slice("--schema=".length);
    } else if (arg === "--output-file") {
      const nextVal = argv[i + 1];
      if (!nextVal) {
        throw new Error("--output-file requires a path.");
      }
      outputFile = nextVal;
      i += 1;
    } else if (arg.startsWith("--output-file=")) {
      outputFile = arg.slice("--output-file=".length);
    } else if (arg === "--suffix") {
      const nextVal = argv[i + 1];
      if (!nextVal) {
        throw new Error("--suffix requires an alphanumeric suffix.");
      }
      suffix = nextVal;
      i += 1;
    } else if (arg.startsWith("--suffix=")) {
      suffix = arg.slice("--suffix=".length);
    } else if (arg === "--json") {
      // Handled by CLI entrypoint
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return {
    sourceSchema,
    dryRun,
    backupOnly,
    allowProductionBackup,
    outputFile,
    suffix,
    withTest003,
  };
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
  const argv = process.argv.slice(2);
  const jsonOutput = argv.includes("--json");
  const defaultSchema = process.env.DB_SCHEMA?.trim() || "lokaajar_test";

  let parsedOptions: DrillOptions;
  try {
    parsedOptions = parseCliArgs(argv, defaultSchema);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Invalid CLI arguments";
    console.error(`[db:backup-drill] ERROR: ${message}`);
    process.exit(1);
  }

  runBackupRestoreDrill({
    ...parsedOptions,
    connectionString: process.env.DATABASE_MIGRATION_URL?.trim(),
  })
    .then((report) => {
      if (jsonOutput) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }

      console.log(
        `[db:backup-drill] PASS mode=${report.mode} source=${report.sourceSchema} temp=${report.tempSchema ?? "none"} toolsAvailable=${report.tools.allAvailable}`
      );
      if (!report.tools.allAvailable) {
        console.log(
          `[db:backup-drill] INFO: Missing on PATH: ${report.tools.missing.join(", ")} (requires postgresql-client in CI/staging for live pg_dump/pg_restore).`
        );
      }
      for (const cmd of report.plannedCommands) {
        console.log(`[db:backup-drill] PLAN: ${cmd.binary} ${cmd.args.join(" ")}`);
      }
      if (report.verification) {
        console.log(
          `[db:backup-drill] VERIFIED: tables=${report.verification.tableCount}, rlsTables=${report.verification.rlsTablesChecked}, rowMismatches=${report.verification.rowCountMismatches.length}, failClosedRlsProbe=${report.verification.failClosedRlsProbePassed}, cleanupVerified=${report.cleanupVerified}`
        );
      }
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : "Backup/restore drill failed";
      console.error(`[db:backup-drill] ERROR: ${message}`);
      process.exit(1);
    });
}
