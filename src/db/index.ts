import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";
import { getDbSchemaName } from "./schema/schema-base";
import { getEnv } from "../lib/env";
import { logger } from "../lib/logger";

export type LokaAjarDb = PostgresJsDatabase<typeof schema>;

let runtimeSqlClient: Sql | null = null;
let runtimeDb: LokaAjarDb | null = null;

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

/**
 * Resolves the PostgreSQL connection pool size (`DB_POOL_MAX`, or 5 in production / 10 otherwise).
 */
export function resolveDbPoolMax(env: ReturnType<typeof getEnv>): number {
  if (
    typeof env.DB_POOL_MAX === "number" &&
    Number.isFinite(env.DB_POOL_MAX) &&
    env.DB_POOL_MAX >= 1
  ) {
    return Math.floor(env.DB_POOL_MAX);
  }
  return env.NODE_ENV === "production" ? 5 : 10;
}

/**
 * Returns a lazy singleton PostgreSQL client configured for Supavisor pooling
 * (`prepare: false`, bounded pool `max`) and Drizzle ORM scoped to `DB_SCHEMA`.
 */
export function getSqlClient(): Sql {
  if (!runtimeSqlClient) {
    const env = getEnv();
    const poolMax = resolveDbPoolMax(env);
    runtimeSqlClient = postgres(env.DATABASE_URL, {
      prepare: false,
      max: poolMax,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: resolveSslOption(env.DATABASE_URL),
    });
  }
  return runtimeSqlClient;
}

export function getDb(): LokaAjarDb {
  if (!runtimeDb) {
    runtimeDb = drizzle(getSqlClient(), { schema });
  }
  return runtimeDb;
}

export interface MigrationDbHandle {
  db: LokaAjarDb;
  client: Sql;
  close: () => Promise<void>;
}

/**
 * Creates a dedicated direct PostgreSQL connection (`DATABASE_MIGRATION_URL`)
 * for running controlled Drizzle migrations.
 */
export function createMigrationDb(connectionString?: string): MigrationDbHandle {
  const migrationUrl = connectionString ?? getEnv().DATABASE_MIGRATION_URL;
  const client = postgres(migrationUrl, {
    max: 1,
    connect_timeout: 10,
    ssl: resolveSslOption(migrationUrl),
  });

  return {
    db: drizzle(client, { schema }),
    client,
    close: async () => {
      await client.end({ timeout: 5 });
    },
  };
}

export interface DatabaseReadinessResult {
  ready: boolean;
  schema: string;
  latencyMs: number;
  reason?: string;
}

/**
 * Executes a lightweight `SELECT 1` and verifies that the isolated `DB_SCHEMA`
 * exists without exposing host, credentials, or stack traces.
 */
export async function checkDatabaseReadiness(timeoutMs = 3000): Promise<DatabaseReadinessResult> {
  const startedAt = Date.now();
  let schemaName: string;

  try {
    schemaName = getDbSchemaName();
  } catch {
    return {
      ready: false,
      schema: "invalid",
      latencyMs: Date.now() - startedAt,
      reason: "Database schema configuration is invalid",
    };
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return {
      ready: false,
      schema: schemaName,
      latencyMs: Date.now() - startedAt,
      reason: "Database connection is not configured",
    };
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sql = getSqlClient();
    const queryPromise = sql<{ alive: number; schema_exists: boolean }[]>`
      SELECT
        1 AS alive,
        EXISTS (
          SELECT 1
          FROM pg_catalog.pg_namespace
          WHERE nspname = ${schemaName}
        ) AS schema_exists
    `;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error("Readiness probe timeout"));
      }, timeoutMs);
    });

    const rows = await Promise.race([queryPromise, timeoutPromise]);
    const row = rows[0];
    const latencyMs = Date.now() - startedAt;

    if (!row || row.alive !== 1 || !row.schema_exists) {
      logger.warn({
        module: "db",
        event: "db_readiness_schema_missing",
        duration_ms: latencyMs,
        status_code: 503,
      });
      return {
        ready: false,
        schema: schemaName,
        latencyMs,
        reason: "Target database schema is unavailable",
      };
    }

    return {
      ready: true,
      schema: schemaName,
      latencyMs,
    };
  } catch {
    const latencyMs = Date.now() - startedAt;
    logger.error({
      module: "db",
      event: "db_readiness_failed",
      duration_ms: latencyMs,
      status_code: 503,
    });
    return {
      ready: false,
      schema: schemaName,
      latencyMs,
      reason: "Database readiness check failed",
    };
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

export * from "./schema";
export * from "./tenant-context";

/**
 * Closes and clears cached runtime SQL/Drizzle instances (used by test suites when switching schemas).
 */
export async function closeDbClients(): Promise<void> {
  if (runtimeSqlClient) {
    const client = runtimeSqlClient;
    runtimeSqlClient = null;
    runtimeDb = null;
    await client.end({ timeout: 5 });
  }
}
