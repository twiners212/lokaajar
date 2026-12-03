import { sql } from "drizzle-orm";
import type { LokaAjarDb } from "./index";
import { getEnv } from "../lib/env";
import { isValidUuid } from "../lib/uuid";

const DEFAULT_DB_STATEMENT_TIMEOUT_MS = 10_000;

export type LokaAjarDbTransaction = Parameters<Parameters<LokaAjarDb["transaction"]>[0]>[0];
export type LokaAjarDbExecutor = LokaAjarDb | LokaAjarDbTransaction;

export interface WithTenantContextOptions {
  db?: LokaAjarDbExecutor;
}

/**
 * Resolves transaction-local PostgreSQL `statement_timeout` in milliseconds
 * (`DB_STATEMENT_TIMEOUT_MS`, defaulting to 10000ms).
 */
export function resolveDbStatementTimeoutMs(): number {
  try {
    const configured = getEnv().DB_STATEMENT_TIMEOUT_MS;
    if (typeof configured === "number" && Number.isFinite(configured) && configured >= 1000) {
      return Math.floor(configured);
    }
  } catch {
    // Fall through to raw env lookup when full app env is not initialized (e.g. isolated unit tests)
  }

  const raw = process.env.DB_STATEMENT_TIMEOUT_MS?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1000 && parsed <= 60_000) {
      return parsed;
    }
  }

  return DEFAULT_DB_STATEMENT_TIMEOUT_MS;
}

/**
 * Executes a tenant-scoped database operation inside a PostgreSQL transaction
 * with `SET LOCAL app.current_tenant_id` and `SET LOCAL statement_timeout`
 * (`set_config(..., true)`), enforcing fail-closed multi-tenant RLS isolation (`SEC-002`)
 * and bounded query execution even across Supavisor pooling.
 */
export async function withTenantContext<T>(
  tenantId: string,
  callback: (tx: LokaAjarDbTransaction) => Promise<T>,
  options: WithTenantContextOptions = {}
): Promise<T> {
  const normalizedTenantId = typeof tenantId === "string" ? tenantId.trim() : "";
  if (!isValidUuid(normalizedTenantId)) {
    throw new Error("Fail-closed tenant isolation error: missing or invalid tenant UUID.");
  }

  let executor = options.db;
  if (!executor) {
    const { getDb } = await import("./index");
    executor = getDb();
  }

  const statementTimeoutMs = resolveDbStatementTimeoutMs();

  return executor.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_tenant_id', ${normalizedTenantId}, true), set_config('statement_timeout', ${String(statementTimeoutMs)}, true)`
    );
    return callback(tx);
  });
}
