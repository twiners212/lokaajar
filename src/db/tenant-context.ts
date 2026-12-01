import { sql } from "drizzle-orm";
import type { LokaAjarDb } from "./index";
import { isValidUuid } from "../lib/uuid";

export type LokaAjarDbTransaction = Parameters<Parameters<LokaAjarDb["transaction"]>[0]>[0];
export type LokaAjarDbExecutor = LokaAjarDb | LokaAjarDbTransaction;

export interface WithTenantContextOptions {
  db?: LokaAjarDbExecutor;
}

/**
 * Executes a tenant-scoped database operation inside a PostgreSQL transaction
 * with `SET LOCAL app.current_tenant_id` (`set_config(..., true)`), enforcing
 * fail-closed multi-tenant RLS isolation (`SEC-002`) even across Supavisor pooling.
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

  return executor.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${normalizedTenantId}, true)`);
    return callback(tx);
  });
}
