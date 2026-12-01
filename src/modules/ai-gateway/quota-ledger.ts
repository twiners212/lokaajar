import { and, eq, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbExecutor } from "../../db";
import { aiQuotaLedger, tenantSubscriptions } from "../../db/schema";
import type { AiQuotaReason } from "../../db/schema/types";
import { generateUuidV7 } from "../../lib/uuid";
import { AiGatewayError } from "./schemas";

export type AiConsumptionReason = Extract<AiQuotaReason, "DOC_GEN" | "QUESTION_GEN" | "GAME_GEN">;

export interface ReserveAiQuotaParams {
  tenantId: string;
  userId: string;
  reason: AiConsumptionReason;
  referenceId?: string | null;
  idempotencyKey?: string | null;
  db?: LokaAjarDbExecutor;
}

export interface ReserveAiQuotaResult {
  deduplicated: boolean;
  ledgerId: string;
  balanceAfter: number;
}

export interface RefundAiQuotaParams {
  tenantId: string;
  userId: string | null;
  reservationLedgerId: string;
  db?: LokaAjarDbExecutor;
}

export interface RefundAiQuotaResult {
  alreadyRefunded: boolean;
  refundLedgerId: string;
  balanceAfter: number;
}

function normalizeIdempotencyKey(raw?: string | null): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 128) {
    throw new AiGatewayError(
      "VALIDATION_ERROR",
      "Header Idempotency-Key maksimal 128 karakter.",
      400
    );
  }
  return trimmed;
}

/**
 * Atomically reserves 1 AI unit for a tenant inside `withTenantContext` using a row-level
 * lock (`FOR UPDATE`) on the active `tenant_subscriptions` row and `Idempotency-Key`
 * deduplication on `ai_quota_ledger`.
 */
export async function reserveAiQuota(params: ReserveAiQuotaParams): Promise<ReserveAiQuotaResult> {
  const normalizedIdempotencyKey = normalizeIdempotencyKey(params.idempotencyKey);

  return withTenantContext(
    params.tenantId,
    async (tx) => {
      const subscriptionRows = await tx
        .select({
          id: tenantSubscriptions.id,
          ai_units_balance: tenantSubscriptions.ai_units_balance,
        })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.tenant_id, params.tenantId),
            eq(tenantSubscriptions.status, "ACTIVE")
          )
        )
        .limit(1)
        .for("update");

      const subscription = subscriptionRows[0];
      if (!subscription) {
        throw new AiGatewayError(
          "TENANT_QUOTA_EXCEEDED",
          "Langganan aktif sekolah tidak ditemukan atau kuota AI tidak tersedia.",
          422
        );
      }

      if (normalizedIdempotencyKey) {
        const existingRows = await tx
          .select({
            id: aiQuotaLedger.id,
          })
          .from(aiQuotaLedger)
          .where(
            and(
              eq(aiQuotaLedger.tenant_id, params.tenantId),
              eq(aiQuotaLedger.idempotency_key, normalizedIdempotencyKey)
            )
          )
          .limit(1);

        const existing = existingRows[0];
        if (existing) {
          return {
            deduplicated: true,
            ledgerId: existing.id,
            balanceAfter: subscription.ai_units_balance,
          };
        }
      }

      if (subscription.ai_units_balance < 1) {
        throw new AiGatewayError(
          "TENANT_QUOTA_EXCEEDED",
          "Kuota unit AI sekolah telah habis. Gunakan Impor Word/Excel (0 unit AI) atau tambah kuota.",
          422
        );
      }

      const nextBalance = subscription.ai_units_balance - 1;
      await tx
        .update(tenantSubscriptions)
        .set({
          ai_units_balance: nextBalance,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(tenantSubscriptions.id, subscription.id),
            eq(tenantSubscriptions.tenant_id, params.tenantId)
          )
        );

      const ledgerId = generateUuidV7();
      await tx.insert(aiQuotaLedger).values({
        id: ledgerId,
        tenant_id: params.tenantId,
        user_id: params.userId,
        delta_units: -1,
        reason: params.reason,
        reference_id: params.referenceId ?? null,
        idempotency_key: normalizedIdempotencyKey,
      });

      return {
        deduplicated: false,
        ledgerId,
        balanceAfter: nextBalance,
      };
    },
    { db: params.db }
  );
}

/**
 * Compensating `+1` refund (`ROLLBACK_FAILURE`) when an AI provider call fails, times out,
 * or downstream persistence of the AI draft fails before completion.
 * Idempotent per `reservationLedgerId`.
 */
export async function refundAiQuota(params: RefundAiQuotaParams): Promise<RefundAiQuotaResult> {
  return withTenantContext(
    params.tenantId,
    async (tx) => {
      const subscriptionRows = await tx
        .select({
          id: tenantSubscriptions.id,
          ai_units_balance: tenantSubscriptions.ai_units_balance,
        })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.tenant_id, params.tenantId),
            eq(tenantSubscriptions.status, "ACTIVE")
          )
        )
        .limit(1)
        .for("update");

      const subscription = subscriptionRows[0];
      if (!subscription) {
        throw new AiGatewayError(
          "NOT_FOUND",
          "Langganan aktif sekolah tidak ditemukan saat pengembalian kuota AI.",
          404
        );
      }

      const existingRefundRows = await tx
        .select({
          id: aiQuotaLedger.id,
        })
        .from(aiQuotaLedger)
        .where(
          and(
            eq(aiQuotaLedger.tenant_id, params.tenantId),
            eq(aiQuotaLedger.reason, "ROLLBACK_FAILURE"),
            eq(aiQuotaLedger.reference_id, params.reservationLedgerId)
          )
        )
        .limit(1);

      const existingRefund = existingRefundRows[0];
      if (existingRefund) {
        return {
          alreadyRefunded: true,
          refundLedgerId: existingRefund.id,
          balanceAfter: subscription.ai_units_balance,
        };
      }

      const nextBalance = subscription.ai_units_balance + 1;
      await tx
        .update(tenantSubscriptions)
        .set({
          ai_units_balance: sql`${tenantSubscriptions.ai_units_balance} + 1`,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(tenantSubscriptions.id, subscription.id),
            eq(tenantSubscriptions.tenant_id, params.tenantId)
          )
        );

      const refundLedgerId = generateUuidV7();
      await tx.insert(aiQuotaLedger).values({
        id: refundLedgerId,
        tenant_id: params.tenantId,
        user_id: params.userId,
        delta_units: 1,
        reason: "ROLLBACK_FAILURE",
        reference_id: params.reservationLedgerId,
        idempotency_key: null,
      });

      return {
        alreadyRefunded: false,
        refundLedgerId,
        balanceAfter: nextBalance,
      };
    },
    { db: params.db }
  );
}
