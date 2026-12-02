import { z } from "zod";
import {
  PAYMENT_CHANNELS,
  type BillingCycle,
  type PaymentChannel,
  type PaymentTxStatus,
  type PaymentTxType,
  type PlanCode,
  type SubscriptionStatus,
  type AiQuotaReason,
} from "../../db/schema/types";
import type { ApiErrorCode, ApiErrorDetail } from "../../lib/api-response";

export const UPGRADEABLE_PLAN_CODES = ["HEMAT", "STANDAR", "BESAR"] as const;
export type UpgradeablePlanCode = (typeof UPGRADEABLE_PLAN_CODES)[number];

export const PAID_BILLING_CYCLES = ["MONTHLY", "YEARLY"] as const;
export type PaidBillingCycle = (typeof PAID_BILLING_CYCLES)[number];

export const AI_TOPUP_PACK_UNITS = 100;
export const AI_TOPUP_PACK_PRICE_IDR = 25_000;
export const AI_TOPUP_MIN_PACKS = 1;
export const AI_TOPUP_MAX_PACKS = 10;

export const BILLING_PDF_TYPES = ["quotation", "invoice", "receipt"] as const;
export type BillingPdfType = (typeof BILLING_PDF_TYPES)[number];

export class BillingQuotaError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: ApiErrorDetail[];

  constructor(code: ApiErrorCode, message: string, status: number, details?: ApiErrorDetail[]) {
    super(message);
    this.name = "BillingQuotaError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const billingCheckoutSchema = z
  .object({
    plan_code: z.enum(UPGRADEABLE_PLAN_CODES, {
      errorMap: () => ({
        message: "Pilih paket langganan berbayar yang valid (HEMAT, STANDAR, atau BESAR).",
      }),
    }),
    billing_cycle: z.enum(PAID_BILLING_CYCLES, {
      errorMap: () => ({
        message: "Pilih siklus tagihan MONTHLY atau YEARLY.",
      }),
    }),
    payment_channel: z.enum(PAYMENT_CHANNELS).optional(),
    idempotency_key: z
      .string()
      .trim()
      .min(1, "idempotency_key tidak boleh kosong.")
      .max(128, "idempotency_key maksimal 128 karakter.")
      .optional(),
  })
  .strict();

export type BillingCheckoutInput = z.infer<typeof billingCheckoutSchema>;

export const billingTopupAiSchema = z
  .object({
    quantity_packs: z
      .number()
      .int("Jumlah paket top-up harus bilangan bulat.")
      .min(AI_TOPUP_MIN_PACKS, `Minimal pembelian ${AI_TOPUP_MIN_PACKS} paket (+100 unit AI).`)
      .max(AI_TOPUP_MAX_PACKS, `Maksimal pembelian ${AI_TOPUP_MAX_PACKS} paket per transaksi.`)
      .default(1),
    payment_channel: z.enum(PAYMENT_CHANNELS).optional(),
    idempotency_key: z
      .string()
      .trim()
      .min(1, "idempotency_key tidak boleh kosong.")
      .max(128, "idempotency_key maksimal 128 karakter.")
      .optional(),
  })
  .strict();

export type BillingTopupAiInput = z.infer<typeof billingTopupAiSchema>;

export const billingDemoConfirmSchema = z
  .object({
    transaction_id: z.string().uuid("ID transaksi harus berupa UUID yang valid."),
  })
  .strict();

export type BillingDemoConfirmInput = z.infer<typeof billingDemoConfirmSchema>;

export const billingPdfQuerySchema = z
  .object({
    type: z.enum(BILLING_PDF_TYPES).default("invoice"),
  })
  .strict();

export type BillingPdfQuery = z.infer<typeof billingPdfQuerySchema>;

export interface PaymentInstructionDto {
  channel: PaymentChannel;
  provider_mode: "demo_simulation" | "xendit_sandbox" | "midtrans_sandbox";
  reference_code: string;
  virtual_account_number: string | null;
  bank_label: string | null;
  qris_payload: string | null;
  demo_action_hint: string | null;
  amount_idr: number;
  expires_at: string;
  instructions: string[];
}

export interface BillingSubscriptionPlanDto {
  id: string;
  code: PlanCode;
  name: string;
  price_monthly_idr: number;
  price_yearly_idr: number;
  max_teachers: number;
  monthly_ai_units: number;
  max_concurrent_exam: number;
  is_active: boolean;
}

export interface BillingSubscriptionDto {
  id: string;
  plan_id: string;
  plan_code: PlanCode;
  plan_name: string;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  current_period_start: string;
  current_period_end: string;
  ai_units_balance: number;
  auto_renew: boolean;
  max_teachers: number;
  monthly_ai_units: number;
  max_concurrent_exam: number;
  active_teachers_count: number;
}

export interface BillingTransactionDto {
  id: string;
  subscription_id: string | null;
  actor_user_id: string | null;
  invoice_number: string;
  tx_type: PaymentTxType;
  amount_idr: number;
  payment_channel: PaymentChannel;
  status: PaymentTxStatus;
  idempotency_key: string | null;
  paid_at: string | null;
  expires_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface BillingLedgerEntryDto {
  id: string;
  user_id: string | null;
  delta_units: number;
  reason: AiQuotaReason;
  reference_id: string | null;
  idempotency_key: string | null;
  created_at: string;
}

export interface BillingSummaryDto {
  subscription: BillingSubscriptionDto | null;
  plans: BillingSubscriptionPlanDto[];
  transactions: BillingTransactionDto[];
  ledger_entries: BillingLedgerEntryDto[];
}

export interface BillingCheckoutResultDto {
  transaction: BillingTransactionDto;
  payment_instructions: PaymentInstructionDto;
}

export interface BillingTopupAiResultDto {
  transaction: BillingTransactionDto;
  units_to_credit: number;
  payment_instructions: PaymentInstructionDto;
}

export interface BillingDemoConfirmResultDto {
  transaction: BillingTransactionDto;
  subscription: BillingSubscriptionDto;
  ai_units_credited: number;
}

/**
 * Deterministic plan pricing calculation from DB `subscription_plans` row.
 */
export function calculatePlanPriceIdr(
  plan: Pick<BillingSubscriptionPlanDto, "price_monthly_idr" | "price_yearly_idr">,
  billingCycle: PaidBillingCycle
): number {
  const amount = billingCycle === "YEARLY" ? plan.price_yearly_idr : plan.price_monthly_idr;
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new BillingQuotaError(
      "VALIDATION_ERROR",
      "Harga paket langganan tidak valid untuk transaksi berbayar.",
      400
    );
  }
  return amount;
}

/**
 * Deterministic `+100 unit AI` (Rp25.000 per pack) calculation.
 */
export function calculateAiTopupTotals(quantityPacks: number): {
  quantity_packs: number;
  units_to_credit: number;
  amount_idr: number;
} {
  if (
    !Number.isInteger(quantityPacks) ||
    quantityPacks < AI_TOPUP_MIN_PACKS ||
    quantityPacks > AI_TOPUP_MAX_PACKS
  ) {
    throw new BillingQuotaError(
      "VALIDATION_ERROR",
      `Jumlah paket top-up harus antara ${AI_TOPUP_MIN_PACKS} sampai ${AI_TOPUP_MAX_PACKS}.`,
      400,
      [
        {
          field: "quantity_packs",
          issue: `Harus bilangan bulat ${AI_TOPUP_MIN_PACKS}-${AI_TOPUP_MAX_PACKS}`,
        },
      ]
    );
  }

  return {
    quantity_packs: quantityPacks,
    units_to_credit: quantityPacks * AI_TOPUP_PACK_UNITS,
    amount_idr: quantityPacks * AI_TOPUP_PACK_PRICE_IDR,
  };
}

/**
 * Resolves optional `Idempotency-Key` from HTTP header or request body.
 * Rejects mismatched or oversized keys cleanly with HTTP 400.
 */
export function resolveIdempotencyKey(
  headerValue: string | null | undefined,
  bodyValue: string | null | undefined
): string | null {
  const normalizedHeader = typeof headerValue === "string" ? headerValue.trim() : "";
  const normalizedBody = typeof bodyValue === "string" ? bodyValue.trim() : "";

  if (normalizedHeader.length > 128 || normalizedBody.length > 128) {
    throw new BillingQuotaError("VALIDATION_ERROR", "Idempotency-Key maksimal 128 karakter.", 400, [
      { field: "idempotency_key", issue: "Maksimal 128 karakter" },
    ]);
  }

  if (normalizedHeader && normalizedBody && normalizedHeader !== normalizedBody) {
    throw new BillingQuotaError(
      "VALIDATION_ERROR",
      "Header Idempotency-Key tidak cocok dengan idempotency_key pada body.",
      400,
      [{ field: "idempotency_key", issue: "Harus identik dengan header Idempotency-Key" }]
    );
  }

  return normalizedHeader || normalizedBody || null;
}
