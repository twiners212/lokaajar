import { and, asc, desc, eq, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbExecutor, type LokaAjarDbTransaction } from "../../db";
import {
  aiQuotaLedger,
  paymentTransactions,
  subscriptionPlans,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "../../db/schema";
import type { PaymentChannel, PlanCode } from "../../db/schema/types";
import type { Env } from "../../lib/env";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { loadTenantLetterheadLogoBytes } from "../document-export";
import {
  buildBillingSpjFilename,
  generateBillingSpjPdf,
  type BillingSpjPdfType,
} from "../document-export/billing-spj-pdf";
import type { VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  assertDemoConfirmationAllowed,
  createPaymentAdapter,
  resolveDefaultPaymentChannel,
} from "./payment-adapter";
import {
  AI_TOPUP_PACK_PRICE_IDR,
  AI_TOPUP_PACK_UNITS,
  BillingQuotaError,
  calculateAiTopupTotals,
  calculatePlanPriceIdr,
  PAID_BILLING_CYCLES,
  UPGRADEABLE_PLAN_CODES,
  type BillingCheckoutInput,
  type BillingCheckoutResultDto,
  type BillingDemoConfirmResultDto,
  type BillingLedgerEntryDto,
  type BillingSubscriptionDto,
  type BillingSubscriptionPlanDto,
  type BillingSummaryDto,
  type BillingTopupAiInput,
  type BillingTopupAiResultDto,
  type BillingTransactionDto,
  type PaidBillingCycle,
  type PaymentInstructionDto,
  type UpgradeablePlanCode,
} from "./schemas";

const PAYMENT_EXPIRY_HOURS = 24;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface BillingServiceOptions {
  db?: LokaAjarDbExecutor;
  env?: Pick<Env, "NODE_ENV" | "PAYMENT_MODE" | "ALLOW_PORTFOLIO_DEMO_BILLING">;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function generateInvoiceNumber(txId: string, now: Date): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const suffix = txId.replace(/-/g, "").slice(-8).toUpperCase();
  return `INV/LA/${yyyy}${mm}/${suffix}`;
}

function serializeTransaction(row: typeof paymentTransactions.$inferSelect): BillingTransactionDto {
  return {
    id: row.id,
    subscription_id: row.subscription_id ?? null,
    actor_user_id: row.actor_user_id ?? null,
    invoice_number: row.invoice_number,
    tx_type: row.tx_type,
    amount_idr: row.amount_idr,
    payment_channel: row.payment_channel,
    status: row.status,
    idempotency_key: row.idempotency_key ?? null,
    paid_at: toIsoStringOrNull(row.paid_at),
    expires_at: toIsoStringOrNull(row.expires_at),
    metadata: row.metadata ?? {},
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

function serializeLedgerEntry(row: typeof aiQuotaLedger.$inferSelect): BillingLedgerEntryDto {
  return {
    id: row.id,
    user_id: row.user_id ?? null,
    delta_units: row.delta_units,
    reason: row.reason,
    reference_id: row.reference_id ?? null,
    idempotency_key: row.idempotency_key ?? null,
    created_at: toIsoString(row.created_at),
  };
}

async function fetchTenantSubscriptionDto(
  tx: LokaAjarDbTransaction,
  tenantId: string
): Promise<BillingSubscriptionDto | null> {
  const [subRow] = await tx
    .select({
      id: tenantSubscriptions.id,
      plan_id: tenantSubscriptions.plan_id,
      plan_code: subscriptionPlans.code,
      plan_name: subscriptionPlans.name,
      billing_cycle: tenantSubscriptions.billing_cycle,
      status: tenantSubscriptions.status,
      current_period_start: tenantSubscriptions.current_period_start,
      current_period_end: tenantSubscriptions.current_period_end,
      ai_units_balance: tenantSubscriptions.ai_units_balance,
      auto_renew: tenantSubscriptions.auto_renew,
      max_teachers: subscriptionPlans.max_teachers,
      monthly_ai_units: subscriptionPlans.monthly_ai_units,
      max_concurrent_exam: subscriptionPlans.max_concurrent_exam,
    })
    .from(tenantSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
    .where(eq(tenantSubscriptions.tenant_id, tenantId))
    .orderBy(
      desc(sql`CASE WHEN ${tenantSubscriptions.status} = 'ACTIVE' THEN 1 ELSE 0 END`),
      desc(tenantSubscriptions.created_at)
    )
    .limit(1);

  if (!subRow) {
    return null;
  }

  const [teacherCountRow] = await tx
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(tenantMemberships)
    .where(and(eq(tenantMemberships.tenant_id, tenantId), eq(tenantMemberships.is_active, true)));

  return {
    id: subRow.id,
    plan_id: subRow.plan_id,
    plan_code: subRow.plan_code,
    plan_name: subRow.plan_name,
    billing_cycle: subRow.billing_cycle,
    status: subRow.status,
    current_period_start: toIsoString(subRow.current_period_start),
    current_period_end: toIsoString(subRow.current_period_end),
    ai_units_balance: subRow.ai_units_balance,
    auto_renew: subRow.auto_renew,
    max_teachers: subRow.max_teachers,
    monthly_ai_units: subRow.monthly_ai_units,
    max_concurrent_exam: subRow.max_concurrent_exam,
    active_teachers_count: teacherCountRow?.total ?? 0,
  };
}

async function lockTenantAnchorForBilling(
  tx: LokaAjarDbTransaction,
  tenantId: string
): Promise<{ activeSubscriptionId: string | null }> {
  const [lockedTenant] = await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
    .for("update");

  if (!lockedTenant) {
    throw new BillingQuotaError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
  }

  const [activeSub] = await tx
    .select({ id: tenantSubscriptions.id })
    .from(tenantSubscriptions)
    .where(
      and(eq(tenantSubscriptions.tenant_id, tenantId), eq(tenantSubscriptions.status, "ACTIVE"))
    )
    .limit(1)
    .for("update");

  return {
    activeSubscriptionId: activeSub?.id ?? null,
  };
}

function extractPaymentInstructionsFromMetadata(
  row: typeof paymentTransactions.$inferSelect,
  env?: Pick<Env, "NODE_ENV" | "PAYMENT_MODE" | "ALLOW_PORTFOLIO_DEMO_BILLING">
): PaymentInstructionDto {
  const raw = row.metadata?.payment_instructions;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const candidate = raw as Partial<PaymentInstructionDto>;
    if (typeof candidate.reference_code === "string" && Array.isArray(candidate.instructions)) {
      return candidate as PaymentInstructionDto;
    }
  }

  const adapter = createPaymentAdapter(env);
  const expiresAt = row.expires_at ?? new Date(Date.now() + PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000);
  const description =
    row.tx_type === "AI_TOPUP" ? "Top-Up Kuota AI LokaAjar" : "Langganan Paket Sekolah LokaAjar";

  return adapter.createPaymentInstruction({
    transactionId: row.id,
    invoiceNumber: row.invoice_number,
    amountIdr: row.amount_idr,
    channel: row.payment_channel,
    expiresAt,
    description,
  });
}

function isUpgradeablePlanCode(value: unknown): value is UpgradeablePlanCode {
  return typeof value === "string" && (UPGRADEABLE_PLAN_CODES as readonly string[]).includes(value);
}

function isPaidBillingCycle(value: unknown): value is PaidBillingCycle {
  return typeof value === "string" && (PAID_BILLING_CYCLES as readonly string[]).includes(value);
}

function resolveAiTopupUnitsFromTransaction(row: typeof paymentTransactions.$inferSelect): number {
  const rawPacks = row.metadata?.quantity_packs;
  if (typeof rawPacks === "number" && Number.isInteger(rawPacks) && rawPacks >= 1) {
    return calculateAiTopupTotals(rawPacks).units_to_credit;
  }

  const computedPacks = Math.floor(row.amount_idr / AI_TOPUP_PACK_PRICE_IDR);
  if (computedPacks < 1 || computedPacks * AI_TOPUP_PACK_PRICE_IDR !== row.amount_idr) {
    throw new BillingQuotaError(
      "VALIDATION_ERROR",
      "Metadata nominal top-up unit AI tidak valid.",
      400
    );
  }
  return computedPacks * AI_TOPUP_PACK_UNITS;
}

/**
 * Returns active tenant subscription, all active plans, recent payment transactions,
 * and recent `ai_quota_ledger` entries (`FR-005`).
 */
export async function getBillingSummary(
  staff: VerifiedStaffContext,
  opts: BillingServiceOptions = {}
): Promise<BillingSummaryDto> {
  return withTenantContext(
    staff.tenantId,
    async (tx) => {
      const [subscription, planRows, txRows, ledgerRows] = await Promise.all([
        fetchTenantSubscriptionDto(tx, staff.tenantId),
        tx
          .select({
            id: subscriptionPlans.id,
            code: subscriptionPlans.code,
            name: subscriptionPlans.name,
            price_monthly_idr: subscriptionPlans.price_monthly_idr,
            price_yearly_idr: subscriptionPlans.price_yearly_idr,
            max_teachers: subscriptionPlans.max_teachers,
            monthly_ai_units: subscriptionPlans.monthly_ai_units,
            max_concurrent_exam: subscriptionPlans.max_concurrent_exam,
            is_active: subscriptionPlans.is_active,
          })
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.is_active, true))
          .orderBy(asc(subscriptionPlans.price_monthly_idr)),
        tx
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.tenant_id, staff.tenantId))
          .orderBy(desc(paymentTransactions.created_at))
          .limit(50),
        tx
          .select()
          .from(aiQuotaLedger)
          .where(eq(aiQuotaLedger.tenant_id, staff.tenantId))
          .orderBy(desc(aiQuotaLedger.created_at))
          .limit(50),
      ]);

      const plans: BillingSubscriptionPlanDto[] = planRows.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        price_monthly_idr: p.price_monthly_idr,
        price_yearly_idr: p.price_yearly_idr,
        max_teachers: p.max_teachers,
        monthly_ai_units: p.monthly_ai_units,
        max_concurrent_exam: p.max_concurrent_exam,
        is_active: p.is_active,
      }));

      return {
        subscription,
        plans,
        transactions: txRows.map(serializeTransaction),
        ledger_entries: ledgerRows.map(serializeLedgerEntry),
      };
    },
    { db: opts.db }
  );
}

/**
 * Creates a pending subscription upgrade transaction (`HEMAT` / `STANDAR` / `BESAR`)
 * with server-authoritative pricing, `FOR UPDATE` tenant locking, and `Idempotency-Key` deduplication.
 */
export async function createPlanCheckout(
  staff: VerifiedStaffContext,
  input: BillingCheckoutInput,
  idempotencyKey?: string | null,
  opts: BillingServiceOptions = {}
): Promise<BillingCheckoutResultDto & { deduplicated: boolean }> {
  const normalizedKey = idempotencyKey?.trim() || null;

  return withTenantContext(
    staff.tenantId,
    async (tx) => {
      const { activeSubscriptionId } = await lockTenantAnchorForBilling(tx, staff.tenantId);

      if (normalizedKey) {
        const [existing] = await tx
          .select()
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.tenant_id, staff.tenantId),
              eq(paymentTransactions.idempotency_key, normalizedKey)
            )
          )
          .limit(1);

        if (existing) {
          if (existing.tx_type !== "SUBSCRIPTION") {
            throw new BillingQuotaError(
              "DUPLICATE_CONFLICT",
              "Idempotency-Key telah digunakan untuk transaksi jenis lain.",
              409
            );
          }

          return {
            transaction: serializeTransaction(existing),
            payment_instructions: extractPaymentInstructionsFromMetadata(existing, opts.env),
            deduplicated: true,
          };
        }
      }

      const [plan] = await tx
        .select()
        .from(subscriptionPlans)
        .where(
          and(eq(subscriptionPlans.code, input.plan_code), eq(subscriptionPlans.is_active, true))
        )
        .limit(1);

      if (!plan) {
        throw new BillingQuotaError(
          "NOT_FOUND",
          `Paket langganan ${input.plan_code} tidak ditemukan atau tidak aktif.`,
          404
        );
      }

      const amountIdr = calculatePlanPriceIdr(plan, input.billing_cycle);
      const channel: PaymentChannel = resolveDefaultPaymentChannel(input.payment_channel, opts.env);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000);
      const txId = generateUuidV7();
      const invoiceNumber = generateInvoiceNumber(txId, now);
      const cycleLabel = input.billing_cycle === "YEARLY" ? "Tahunan (12 Bulan)" : "Bulanan";

      const adapter = createPaymentAdapter(opts.env);
      const paymentInstructions = adapter.createPaymentInstruction({
        transactionId: txId,
        invoiceNumber,
        amountIdr,
        channel,
        expiresAt,
        description: `Paket ${plan.name} (${cycleLabel})`,
      });

      const [inserted] = await tx
        .insert(paymentTransactions)
        .values({
          id: txId,
          tenant_id: staff.tenantId,
          subscription_id: activeSubscriptionId,
          actor_user_id: staff.userId,
          invoice_number: invoiceNumber,
          tx_type: "SUBSCRIPTION",
          amount_idr: amountIdr,
          payment_channel: channel,
          status: "PENDING",
          idempotency_key: normalizedKey,
          paid_at: null,
          expires_at: expiresAt,
          metadata: {
            plan_id: plan.id,
            plan_code: plan.code,
            plan_name: plan.name,
            billing_cycle: input.billing_cycle,
            monthly_ai_units: plan.monthly_ai_units,
            max_teachers: plan.max_teachers,
            max_concurrent_exam: plan.max_concurrent_exam,
            payment_instructions: paymentInstructions,
          },
          created_at: now,
          updated_at: now,
        })
        .returning();

      if (!inserted) {
        throw new BillingQuotaError("INTERNAL_ERROR", "Gagal mencatat transaksi checkout.", 500);
      }

      return {
        transaction: serializeTransaction(inserted),
        payment_instructions: paymentInstructions,
        deduplicated: false,
      };
    },
    { db: opts.db }
  );
}

/**
 * Creates a pending `+100 unit AI` (`Rp25.000` per pack) top-up transaction
 * with `FOR UPDATE` tenant locking and `Idempotency-Key` deduplication.
 */
export async function createAiTopupCheckout(
  staff: VerifiedStaffContext,
  input: BillingTopupAiInput,
  idempotencyKey?: string | null,
  opts: BillingServiceOptions = {}
): Promise<BillingTopupAiResultDto & { deduplicated: boolean }> {
  const normalizedKey = idempotencyKey?.trim() || null;

  return withTenantContext(
    staff.tenantId,
    async (tx) => {
      const { activeSubscriptionId } = await lockTenantAnchorForBilling(tx, staff.tenantId);

      if (normalizedKey) {
        const [existing] = await tx
          .select()
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.tenant_id, staff.tenantId),
              eq(paymentTransactions.idempotency_key, normalizedKey)
            )
          )
          .limit(1);

        if (existing) {
          if (existing.tx_type !== "AI_TOPUP") {
            throw new BillingQuotaError(
              "DUPLICATE_CONFLICT",
              "Idempotency-Key telah digunakan untuk transaksi jenis lain.",
              409
            );
          }

          return {
            transaction: serializeTransaction(existing),
            units_to_credit: resolveAiTopupUnitsFromTransaction(existing),
            payment_instructions: extractPaymentInstructionsFromMetadata(existing, opts.env),
            deduplicated: true,
          };
        }
      }

      const totals = calculateAiTopupTotals(input.quantity_packs ?? 1);
      const channel: PaymentChannel = resolveDefaultPaymentChannel(input.payment_channel, opts.env);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000);
      const txId = generateUuidV7();
      const invoiceNumber = generateInvoiceNumber(txId, now);

      const adapter = createPaymentAdapter(opts.env);
      const paymentInstructions = adapter.createPaymentInstruction({
        transactionId: txId,
        invoiceNumber,
        amountIdr: totals.amount_idr,
        channel,
        expiresAt,
        description: `Top-Up +${totals.units_to_credit} unit AI (${totals.quantity_packs} paket)`,
      });

      const [inserted] = await tx
        .insert(paymentTransactions)
        .values({
          id: txId,
          tenant_id: staff.tenantId,
          subscription_id: activeSubscriptionId,
          actor_user_id: staff.userId,
          invoice_number: invoiceNumber,
          tx_type: "AI_TOPUP",
          amount_idr: totals.amount_idr,
          payment_channel: channel,
          status: "PENDING",
          idempotency_key: normalizedKey,
          paid_at: null,
          expires_at: expiresAt,
          metadata: {
            quantity_packs: totals.quantity_packs,
            units_to_credit: totals.units_to_credit,
            unit_pack_size: AI_TOPUP_PACK_UNITS,
            pack_price_idr: AI_TOPUP_PACK_PRICE_IDR,
            payment_instructions: paymentInstructions,
          },
          created_at: now,
          updated_at: now,
        })
        .returning();

      if (!inserted) {
        throw new BillingQuotaError("INTERNAL_ERROR", "Gagal mencatat transaksi top-up AI.", 500);
      }

      return {
        transaction: serializeTransaction(inserted),
        units_to_credit: totals.units_to_credit,
        payment_instructions: paymentInstructions,
        deduplicated: false,
      };
    },
    { db: opts.db }
  );
}

/**
 * Confirms a pending transaction in demo/sandbox mode (`PAYMENT_MODE=demo_simulation` or non-production),
 * locking rows with `FOR UPDATE` inside `withTenantContext` and atomically updating
 * `payment_transactions`, `tenant_subscriptions`, `ai_quota_ledger`, and `tenant_audit_logs`.
 * Replay-safe: confirming an already-PAID transaction never double-credits.
 */
export async function confirmDemoPayment(
  staff: VerifiedStaffContext,
  transactionId: string,
  opts: BillingServiceOptions = {}
): Promise<BillingDemoConfirmResultDto> {
  assertDemoConfirmationAllowed(opts.env);

  if (!isValidUuid(transactionId)) {
    throw new BillingQuotaError("VALIDATION_ERROR", "ID transaksi tidak valid.", 400);
  }

  return withTenantContext(
    staff.tenantId,
    async (tx) => {
      const [txRow] = await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.id, transactionId),
            eq(paymentTransactions.tenant_id, staff.tenantId)
          )
        )
        .limit(1)
        .for("update");

      if (!txRow) {
        throw new BillingQuotaError("NOT_FOUND", "Transaksi pembayaran tidak ditemukan.", 404);
      }

      const subRows = await tx
        .select()
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, staff.tenantId))
        .orderBy(
          desc(sql`CASE WHEN ${tenantSubscriptions.status} = 'ACTIVE' THEN 1 ELSE 0 END`),
          desc(tenantSubscriptions.created_at)
        )
        .for("update");

      const activeSub = subRows.find((row) => row.status === "ACTIVE") ?? null;
      const latestSub = activeSub ?? subRows[0] ?? null;

      if (txRow.status === "PAID") {
        const subscription = await fetchTenantSubscriptionDto(tx, staff.tenantId);
        if (!subscription) {
          throw new BillingQuotaError("NOT_FOUND", "Langganan sekolah tidak ditemukan.", 404);
        }
        return {
          transaction: serializeTransaction(txRow),
          subscription,
          ai_units_credited: 0,
        };
      }

      if (txRow.status !== "PENDING") {
        throw new BillingQuotaError(
          "DUPLICATE_CONFLICT",
          `Transaksi dengan status ${txRow.status} tidak dapat dikonfirmasi.`,
          409
        );
      }

      const now = new Date();
      let aiUnitsCredited = 0;

      if (txRow.tx_type === "AI_TOPUP") {
        if (!activeSub) {
          throw new BillingQuotaError(
            "TENANT_QUOTA_EXCEEDED",
            "Langganan aktif sekolah tidak ditemukan untuk penambahan unit AI.",
            422
          );
        }

        const unitsToCredit = resolveAiTopupUnitsFromTransaction(txRow);
        const ledgerIdempotencyKey = `billing-topup:${txRow.id}`;

        const [existingLedger] = await tx
          .select({ id: aiQuotaLedger.id })
          .from(aiQuotaLedger)
          .where(
            and(
              eq(aiQuotaLedger.tenant_id, staff.tenantId),
              eq(aiQuotaLedger.idempotency_key, ledgerIdempotencyKey)
            )
          )
          .limit(1);

        if (!existingLedger) {
          await tx
            .update(tenantSubscriptions)
            .set({
              ai_units_balance: sql`${tenantSubscriptions.ai_units_balance} + ${unitsToCredit}`,
              updated_at: now,
            })
            .where(
              and(
                eq(tenantSubscriptions.id, activeSub.id),
                eq(tenantSubscriptions.tenant_id, staff.tenantId)
              )
            );

          await tx.insert(aiQuotaLedger).values({
            id: generateUuidV7(),
            tenant_id: staff.tenantId,
            user_id: staff.userId,
            delta_units: unitsToCredit,
            reason: "TOPUP",
            reference_id: txRow.id,
            idempotency_key: ledgerIdempotencyKey,
            created_at: now,
          });

          aiUnitsCredited = unitsToCredit;
        }

        await tx.insert(tenantAuditLogs).values({
          id: generateUuidV7(),
          tenant_id: staff.tenantId,
          actor_user_id: staff.userId,
          action: "SUBSCRIPTION_CHANGED",
          target_entity: "payment_transactions",
          target_id: txRow.id,
          metadata: {
            event: "AI_TOPUP_PAID",
            units_credited: aiUnitsCredited,
            amount_idr: txRow.amount_idr,
            invoice_number: txRow.invoice_number,
          },
        });
      } else {
        const metaPlanCode = txRow.metadata?.plan_code;
        const metaCycle = txRow.metadata?.billing_cycle;
        if (!isUpgradeablePlanCode(metaPlanCode) || !isPaidBillingCycle(metaCycle)) {
          throw new BillingQuotaError(
            "VALIDATION_ERROR",
            "Metadata paket langganan pada transaksi tidak valid.",
            400
          );
        }

        const [plan] = await tx
          .select()
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.code, metaPlanCode))
          .limit(1);

        if (!plan) {
          throw new BillingQuotaError("NOT_FOUND", "Paket langganan tidak ditemukan.", 404);
        }

        const periodDays = metaCycle === "YEARLY" ? 365 : 30;
        const periodEnd = new Date(now.getTime() + periodDays * MS_PER_DAY);
        const ledgerIdempotencyKey = `billing-sub:${txRow.id}`;
        const unitsToCredit = plan.monthly_ai_units;

        let targetSubId: string;
        if (latestSub) {
          targetSubId = latestSub.id;
          await tx
            .update(tenantSubscriptions)
            .set({
              plan_id: plan.id,
              billing_cycle: metaCycle,
              status: "ACTIVE",
              current_period_start: now,
              current_period_end: periodEnd,
              ai_units_balance: sql`${tenantSubscriptions.ai_units_balance} + ${unitsToCredit}`,
              auto_renew: false,
              updated_at: now,
            })
            .where(
              and(
                eq(tenantSubscriptions.id, latestSub.id),
                eq(tenantSubscriptions.tenant_id, staff.tenantId)
              )
            );
        } else {
          targetSubId = generateUuidV7();
          await tx.insert(tenantSubscriptions).values({
            id: targetSubId,
            tenant_id: staff.tenantId,
            plan_id: plan.id,
            billing_cycle: metaCycle,
            status: "ACTIVE",
            current_period_start: now,
            current_period_end: periodEnd,
            ai_units_balance: unitsToCredit,
            auto_renew: false,
            created_at: now,
            updated_at: now,
          });
        }

        const [existingLedger] = await tx
          .select({ id: aiQuotaLedger.id })
          .from(aiQuotaLedger)
          .where(
            and(
              eq(aiQuotaLedger.tenant_id, staff.tenantId),
              eq(aiQuotaLedger.idempotency_key, ledgerIdempotencyKey)
            )
          )
          .limit(1);

        if (!existingLedger && unitsToCredit > 0) {
          await tx.insert(aiQuotaLedger).values({
            id: generateUuidV7(),
            tenant_id: staff.tenantId,
            user_id: staff.userId,
            delta_units: unitsToCredit,
            reason: "CYCLE_RESET",
            reference_id: txRow.id,
            idempotency_key: ledgerIdempotencyKey,
            created_at: now,
          });
          aiUnitsCredited = unitsToCredit;
        }

        await tx.insert(tenantAuditLogs).values({
          id: generateUuidV7(),
          tenant_id: staff.tenantId,
          actor_user_id: staff.userId,
          action: "SUBSCRIPTION_CHANGED",
          target_entity: "tenant_subscriptions",
          target_id: targetSubId,
          metadata: {
            event: "SUBSCRIPTION_UPGRADED",
            plan_code: plan.code,
            billing_cycle: metaCycle,
            amount_idr: txRow.amount_idr,
            invoice_number: txRow.invoice_number,
            transaction_id: txRow.id,
          },
        });
      }

      const [updatedTx] = await tx
        .update(paymentTransactions)
        .set({
          status: "PAID",
          paid_at: now,
          updated_at: now,
        })
        .where(
          and(
            eq(paymentTransactions.id, txRow.id),
            eq(paymentTransactions.tenant_id, staff.tenantId)
          )
        )
        .returning();

      const updatedSubscription = await fetchTenantSubscriptionDto(tx, staff.tenantId);
      if (!updatedTx || !updatedSubscription) {
        throw new BillingQuotaError(
          "INTERNAL_ERROR",
          "Gagal memperbarui status transaksi dan langganan.",
          500
        );
      }

      return {
        transaction: serializeTransaction(updatedTx),
        subscription: updatedSubscription,
        ai_units_credited: aiUnitsCredited,
      };
    },
    { db: opts.db }
  );
}

function resolveTransactionLineItem(row: typeof paymentTransactions.$inferSelect): {
  item_title: string;
  item_description: string;
  quantity_label: string;
  unit_price_idr: number;
} {
  if (row.tx_type === "AI_TOPUP") {
    const packsRaw = row.metadata?.quantity_packs;
    const quantityPacks =
      typeof packsRaw === "number" && Number.isInteger(packsRaw) && packsRaw >= 1
        ? packsRaw
        : Math.max(1, Math.floor(row.amount_idr / AI_TOPUP_PACK_PRICE_IDR));
    const units = quantityPacks * AI_TOPUP_PACK_UNITS;
    return {
      item_title: `Top-Up Kuota AI LokaAjar (+${units} unit AI)`,
      item_description:
        "Tambahan unit AI untuk pembuatan dokumen kurikulum Kurikulum Merdeka & draf bank soal.",
      quantity_label: `${quantityPacks} paket`,
      unit_price_idr: AI_TOPUP_PACK_PRICE_IDR,
    };
  }

  const planName =
    typeof row.metadata?.plan_name === "string"
      ? row.metadata.plan_name
      : String(row.metadata?.plan_code ?? "Berbayar");
  const billingCycle = row.metadata?.billing_cycle === "YEARLY" ? "Tahunan (12 Bulan)" : "Bulanan";
  const maxTeachers =
    typeof row.metadata?.max_teachers === "number" ? row.metadata.max_teachers : null;
  const monthlyAiUnits =
    typeof row.metadata?.monthly_ai_units === "number" ? row.metadata.monthly_ai_units : null;
  const maxConcurrentExam =
    typeof row.metadata?.max_concurrent_exam === "number" ? row.metadata.max_concurrent_exam : null;

  const specParts = [
    maxTeachers ? `<= ${maxTeachers} guru` : null,
    monthlyAiUnits ? `${monthlyAiUnits} unit AI/bulan` : null,
    maxConcurrentExam ? `maks ${maxConcurrentExam} peserta ujian serentak` : null,
  ].filter(Boolean);

  return {
    item_title: `Langganan LokaAjar Paket ${planName} (${billingCycle})`,
    item_description:
      specParts.length > 0
        ? `Akses seluruh ruang kerja sekolah: ${specParts.join(", ")}.`
        : "Langganan platform administrasi guru, CBT & permainan kelas LokaAjar.",
    quantity_label: billingCycle === "Tahunan (12 Bulan)" ? "1 tahun" : "1 bulan",
    unit_price_idr: row.amount_idr,
  };
}

/**
 * Generates an A4 letterhead PDF (`quotation`, `invoice`, or `receipt`) for a tenant transaction.
 * Rejects `receipt` with HTTP `409` if the transaction is not `PAID`.
 */
export async function exportTransactionSpjPdf(
  staff: VerifiedStaffContext,
  transactionId: string,
  docType: BillingSpjPdfType,
  opts: BillingServiceOptions = {}
): Promise<{ buffer: Buffer; filename: string; mimeType: "application/pdf" }> {
  if (!isValidUuid(transactionId)) {
    throw new BillingQuotaError("VALIDATION_ERROR", "ID transaksi tidak valid.", 400);
  }

  const { txRow, schoolRow } = await withTenantContext(
    staff.tenantId,
    async (tx) => {
      const [foundTx] = await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.id, transactionId),
            eq(paymentTransactions.tenant_id, staff.tenantId)
          )
        )
        .limit(1);

      if (!foundTx) {
        throw new BillingQuotaError("NOT_FOUND", "Transaksi pembayaran tidak ditemukan.", 404);
      }

      if (docType === "receipt" && foundTx.status !== "PAID") {
        throw new BillingQuotaError(
          "DUPLICATE_CONFLICT",
          "Kwitansi SPJ hanya dapat diunduh setelah transaksi berstatus PAID (Lunas).",
          409
        );
      }

      const [school] = await tx
        .select({
          name: tenants.name,
          institution_type: tenants.institution_type,
          npsn: tenants.npsn,
          address: tenants.address,
          principal_name: tenants.principal_name,
          principal_nip: tenants.principal_nip,
          letterhead_logo_path: tenants.letterhead_logo_path,
        })
        .from(tenants)
        .where(eq(tenants.id, staff.tenantId))
        .limit(1);

      if (!school) {
        throw new BillingQuotaError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
      }

      return { txRow: foundTx, schoolRow: school };
    },
    { db: opts.db }
  );

  const logoBytes = await loadTenantLetterheadLogoBytes(
    staff.tenantId,
    schoolRow.letterhead_logo_path
  );
  const lineItem = resolveTransactionLineItem(txRow);

  const buffer = await generateBillingSpjPdf({
    docType,
    school: {
      name: schoolRow.name,
      institution_type: schoolRow.institution_type,
      npsn: schoolRow.npsn,
      address: schoolRow.address,
      principal_name: schoolRow.principal_name,
      principal_nip: schoolRow.principal_nip,
      logoBytes,
    },
    transaction: {
      id: txRow.id,
      invoice_number: txRow.invoice_number,
      tx_type: txRow.tx_type,
      amount_idr: txRow.amount_idr,
      payment_channel: txRow.payment_channel,
      status: txRow.status,
      paid_at: toIsoStringOrNull(txRow.paid_at),
      expires_at: toIsoStringOrNull(txRow.expires_at),
      created_at: toIsoString(txRow.created_at),
      ...lineItem,
    },
    generatedAtIso: new Date().toISOString(),
  });

  return {
    buffer,
    filename: buildBillingSpjFilename(docType, txRow.invoice_number),
    mimeType: "application/pdf",
  };
}

export function getPlanCatalogSummary(plans: readonly BillingSubscriptionPlanDto[]): PlanCode[] {
  return plans.map((p) => p.code);
}
