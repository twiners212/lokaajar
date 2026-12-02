import { inArray } from "drizzle-orm";
import postgres from "postgres";
import { applyVersionedMigrations } from "../../../scripts/run-migrations";
import { closeDbClients, createMigrationDb } from "../../../src/db";
import { authUsers, tenants } from "../../../src/db/schema";
import { getDbSchemaName } from "../../../src/db/schema/schema-base";
import { seedSystemData } from "../../../src/db/seeds/system-seed";
import { resetAuthInstanceForTests } from "../../../src/lib/auth";
import { resetEnvCache } from "../../../src/lib/env";

const TEST_SCHEMA = "lokaajar_test";
const ADVISORY_LOCK_KEY = 924011325;

function resolveSsl(urlString: string): "require" | undefined {
  try {
    const parsed = new URL(urlString);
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

export function shouldSwitchToAppRuntimeRole(runtimeUrl: string, migrationUrl: string): boolean {
  const migrationParsed = new URL(migrationUrl);
  const runtimeParsed = new URL(runtimeUrl);
  const migrationUsername = decodeURIComponent(migrationParsed.username);
  const runtimeUsername = decodeURIComponent(runtimeParsed.username);
  return (
    runtimeUsername === migrationUsername &&
    runtimeUsername !== "lokaajar_app" &&
    !runtimeUsername.startsWith("lokaajar_app.")
  );
}

function buildRuntimeUrlWithRole(baseUrl: string, username: string, password: string): string {
  const parsed = new URL(baseUrl);
  parsed.username = username;
  parsed.password = password;
  return parsed.toString();
}

/**
 * Ensures `lokaajar_test` has latest versioned migrations, `lokaajar_app` NOBYPASSRLS role
 * (bootstrapping ephemeral CI Postgres containers if needed), and System Seed data.
 */
export async function ensureTestDatabaseReady(): Promise<void> {
  const activeSchema = getDbSchemaName();
  if (activeSchema !== TEST_SCHEMA) {
    throw new Error(
      `Refusing integration DB setup on schema "${activeSchema}". Expected "${TEST_SCHEMA}".`
    );
  }

  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  const runtimeUrl = process.env.DATABASE_URL?.trim();

  if (!migrationUrl || !runtimeUrl) {
    throw new Error("DATABASE_MIGRATION_URL and DATABASE_URL are required for integration tests.");
  }

  const lockSql = postgres(migrationUrl, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    ssl: resolveSsl(migrationUrl),
  });

  try {
    await lockSql`SELECT pg_advisory_lock(${ADVISORY_LOCK_KEY})`;
    try {
      const usesSharedAdminRuntimeUrl = shouldSwitchToAppRuntimeRole(runtimeUrl, migrationUrl);

      // Ephemeral CI container / local Docker bootstrap: ensure NOBYPASSRLS lokaajar_app role exists
      const roleRows = await lockSql<{ rolname: string }[]>`
        SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app'
      `;

      const ciRuntimePassword = "ci_ephemeral_runtime_pass_only";
      if (roleRows.length === 0) {
        await lockSql.unsafe(`
          CREATE ROLE lokaajar_app
            WITH LOGIN
            PASSWORD '${ciRuntimePassword}'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOBYPASSRLS
        `);
      } else if (usesSharedAdminRuntimeUrl) {
        await lockSql.unsafe(`
          ALTER ROLE lokaajar_app
            WITH LOGIN
            PASSWORD '${ciRuntimePassword}'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOBYPASSRLS
        `);
      }

      await applyVersionedMigrations({
        targetSchema: TEST_SCHEMA,
        connectionString: migrationUrl,
      });

      if (usesSharedAdminRuntimeUrl) {
        process.env.DATABASE_URL = buildRuntimeUrlWithRole(
          runtimeUrl,
          "lokaajar_app",
          ciRuntimePassword
        );
        resetEnvCache();
        await closeDbClients();
        resetAuthInstanceForTests();
      }

      const handle = createMigrationDb(migrationUrl);
      try {
        await seedSystemData(handle.db);
      } finally {
        await handle.close();
      }
    } finally {
      await lockSql`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`;
    }
  } finally {
    await lockSql.end({ timeout: 5 });
  }
}

export async function cleanupTestFixtures(params: {
  tenantIds?: string[];
  userEmails?: string[];
}): Promise<void> {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    return;
  }

  const handle = createMigrationDb(migrationUrl);
  try {
    if (params.tenantIds && params.tenantIds.length > 0) {
      await handle.db.delete(tenants).where(inArray(tenants.id, params.tenantIds));
    }
    if (params.userEmails && params.userEmails.length > 0) {
      await handle.db.delete(authUsers).where(inArray(authUsers.email, params.userEmails));
    }
  } finally {
    await handle.close();
  }
}

export function extractSessionCookieHeader(setCookies: string[]): string {
  const pairs: string[] = [];
  for (const header of setCookies) {
    const firstSegment = header.split(";")[0]?.trim();
    if (firstSegment && firstSegment.includes("=")) {
      pairs.push(firstSegment);
    }
  }
  return pairs.join("; ");
}

export function createJsonRequest(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !requestHeaders.has("content-type")) {
    requestHeaders.set("content-type", "application/json");
  }
  return new Request(url, {
    method,
    headers: requestHeaders,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function extractCombinedErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 5) {
    return "";
  }
  if (typeof error === "string") {
    return error;
  }
  if (typeof error !== "object") {
    return String(error);
  }
  const msg =
    "message" in error && typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message
      : "";
  const causeText =
    "cause" in error
      ? extractCombinedErrorText((error as { cause?: unknown }).cause, depth + 1)
      : "";
  return [msg, causeText].filter(Boolean).join("\n");
}

/**
 * Asserts a promise rejects with an error whose message or nested `cause` matches `pattern`.
 */
export async function expectPgRejection(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const combined = extractCombinedErrorText(err);
    if (!pattern.test(combined)) {
      throw new Error(`Expected error matching ${pattern.toString()}, got:\n${combined}`);
    }
    return;
  }
  throw new Error(`Expected promise to reject matching ${pattern.toString()}, but it resolved.`);
}
