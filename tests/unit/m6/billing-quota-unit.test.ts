import { describe, expect, it } from "vitest";
import {
  AI_TOPUP_PACK_PRICE_IDR,
  AI_TOPUP_PACK_UNITS,
  assertDemoConfirmationAllowed,
  billingCheckoutSchema,
  billingDemoConfirmSchema,
  billingPdfQuerySchema,
  BillingQuotaError,
  billingTopupAiSchema,
  calculateAiTopupTotals,
  calculatePlanPriceIdr,
  createPaymentAdapter,
  isDemoConfirmationAllowed,
  resolveDefaultPaymentChannel,
  resolveIdempotencyKey,
} from "@/modules/billing-quota";
import {
  buildBillingSpjFilename,
  formatRupiahIdr,
  generateBillingSpjPdf,
  terbilangRupiah,
} from "@/modules/document-export";

const SAMPLE_TX_ID = "01937c8a-0000-7000-8000-000000000101";
const SAMPLE_TENANT_ID = "01937c8a-0000-7000-8000-0000000000a1";

const VALID_1X1_PNG_BYTES = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
);

describe("M6B Unit: Billing Adapter, Pricing Math, Zod Strict Schemas & SPJ PDFs", () => {
  it("generates deterministic payment instructions for VA_SANDBOX, QRIS_SANDBOX, and DEMO_SIMULATION", () => {
    const adapter = createPaymentAdapter({ PAYMENT_MODE: "demo_simulation" });
    const expiresAt = new Date("2026-12-03T10:00:00.000Z");

    const va = adapter.createPaymentInstruction({
      transactionId: SAMPLE_TX_ID,
      invoiceNumber: "INV/LA/202612/00000101",
      amountIdr: 990_000,
      channel: "VA_SANDBOX",
      expiresAt,
      description: "Paket Hemat (Tahunan)",
    });
    expect(va.channel).toBe("VA_SANDBOX");
    expect(va.provider_mode).toBe("demo_simulation");
    expect(va.reference_code).toBe("LA-VA-INVLA20261200000101");
    expect(va.virtual_account_number).toMatch(/^88081\d{11}$/);
    expect(va.qris_payload).toBeNull();
    expect(va.amount_idr).toBe(990_000);
    expect(va.demo_action_hint).toBeTruthy();

    const qris = adapter.createPaymentInstruction({
      transactionId: SAMPLE_TX_ID,
      invoiceNumber: "INV/LA/202612/00000101",
      amountIdr: 25_000,
      channel: "QRIS_SANDBOX",
      expiresAt,
      description: "Top-Up +100 unit AI",
    });
    expect(qris.channel).toBe("QRIS_SANDBOX");
    expect(qris.virtual_account_number).toBeNull();
    expect(qris.qris_payload).toContain("LOKAAJAR EDU");
    expect(qris.qris_payload).toContain("25000");

    const demo = adapter.createPaymentInstruction({
      transactionId: SAMPLE_TX_ID,
      invoiceNumber: "INV/LA/202612/00000101",
      amountIdr: 1_990_000,
      channel: "DEMO_SIMULATION",
      expiresAt,
      description: "Paket Standar (Tahunan)",
    });
    expect(demo.channel).toBe("DEMO_SIMULATION");
    expect(demo.reference_code).toMatch(/^LA-DEMO-\d{8}$/);
    expect(demo.virtual_account_number).toBeNull();
    expect(demo.qris_payload).toBeNull();
    expect(demo.instructions.length).toBeGreaterThanOrEqual(3);

    expect(resolveDefaultPaymentChannel(undefined, { PAYMENT_MODE: "demo_simulation" })).toBe(
      "DEMO_SIMULATION"
    );
    expect(resolveDefaultPaymentChannel(undefined, { PAYMENT_MODE: "xendit_sandbox" })).toBe(
      "VA_SANDBOX"
    );
    expect(resolveDefaultPaymentChannel("QRIS_SANDBOX", { PAYMENT_MODE: "demo_simulation" })).toBe(
      "QRIS_SANDBOX"
    );
  });

  it("guards demo payment confirmation in production unless demo_simulation AND ALLOW_PORTFOLIO_DEMO_BILLING=true", () => {
    expect(
      isDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "demo_simulation",
        ALLOW_PORTFOLIO_DEMO_BILLING: false,
      })
    ).toBe(false);
    expect(
      isDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "demo_simulation",
        ALLOW_PORTFOLIO_DEMO_BILLING: true,
      })
    ).toBe(true);
    expect(
      isDemoConfirmationAllowed({
        NODE_ENV: "development",
        PAYMENT_MODE: "xendit_sandbox",
        ALLOW_PORTFOLIO_DEMO_BILLING: false,
      })
    ).toBe(true);
    expect(
      isDemoConfirmationAllowed({
        NODE_ENV: "test",
        PAYMENT_MODE: "midtrans_sandbox",
        ALLOW_PORTFOLIO_DEMO_BILLING: false,
      })
    ).toBe(true);
    expect(
      isDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "xendit_sandbox",
        ALLOW_PORTFOLIO_DEMO_BILLING: true,
      })
    ).toBe(false);

    expect(() =>
      assertDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "demo_simulation",
        ALLOW_PORTFOLIO_DEMO_BILLING: false,
      })
    ).toThrowError(BillingQuotaError);
    expect(() =>
      assertDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "midtrans_sandbox",
        ALLOW_PORTFOLIO_DEMO_BILLING: false,
      })
    ).toThrowError(BillingQuotaError);
    expect(() =>
      assertDemoConfirmationAllowed({
        NODE_ENV: "production",
        PAYMENT_MODE: "demo_simulation",
        ALLOW_PORTFOLIO_DEMO_BILLING: true,
      })
    ).not.toThrow();
  });

  it("calculates plan upgrade prices and +100 unit AI (Rp25.000) top-up packs deterministically", () => {
    expect(
      calculatePlanPriceIdr({ price_monthly_idr: 99_000, price_yearly_idr: 990_000 }, "MONTHLY")
    ).toBe(99_000);
    expect(
      calculatePlanPriceIdr({ price_monthly_idr: 99_000, price_yearly_idr: 990_000 }, "YEARLY")
    ).toBe(990_000);
    expect(
      calculatePlanPriceIdr({ price_monthly_idr: 199_000, price_yearly_idr: 1_990_000 }, "YEARLY")
    ).toBe(1_990_000);
    expect(
      calculatePlanPriceIdr({ price_monthly_idr: 349_000, price_yearly_idr: 3_490_000 }, "YEARLY")
    ).toBe(3_490_000);

    expect(() =>
      calculatePlanPriceIdr({ price_monthly_idr: 0, price_yearly_idr: 0 }, "MONTHLY")
    ).toThrowError(BillingQuotaError);

    expect(AI_TOPUP_PACK_UNITS).toBe(100);
    expect(AI_TOPUP_PACK_PRICE_IDR).toBe(25_000);

    expect(calculateAiTopupTotals(1)).toEqual({
      quantity_packs: 1,
      units_to_credit: 100,
      amount_idr: 25_000,
    });
    expect(calculateAiTopupTotals(4)).toEqual({
      quantity_packs: 4,
      units_to_credit: 400,
      amount_idr: 100_000,
    });
    expect(calculateAiTopupTotals(10)).toEqual({
      quantity_packs: 10,
      units_to_credit: 1_000,
      amount_idr: 250_000,
    });

    for (const invalidPacks of [0, -1, 1.5, 11]) {
      expect(() => calculateAiTopupTotals(invalidPacks)).toThrowError(BillingQuotaError);
    }
  });

  it("resolves and validates Idempotency-Key headers and body keys cleanly", () => {
    expect(resolveIdempotencyKey(undefined, undefined)).toBeNull();
    expect(resolveIdempotencyKey("  key-header-1  ", undefined)).toBe("key-header-1");
    expect(resolveIdempotencyKey(null, "  key-body-1 ")).toBe("key-body-1");
    expect(resolveIdempotencyKey("same-key", "same-key")).toBe("same-key");

    expect(() => resolveIdempotencyKey("key-a", "key-b")).toThrowError(BillingQuotaError);
    expect(() => resolveIdempotencyKey("x".repeat(129), undefined)).toThrowError(BillingQuotaError);
  });

  it("enforces Zod .strict() schemas and rejects client-forged amounts, tenant_ids, and invalid inputs", () => {
    expect(
      billingCheckoutSchema.parse({
        plan_code: "HEMAT",
        billing_cycle: "YEARLY",
        payment_channel: "VA_SANDBOX",
        idempotency_key: "checkout-1",
      })
    ).toEqual({
      plan_code: "HEMAT",
      billing_cycle: "YEARLY",
      payment_channel: "VA_SANDBOX",
      idempotency_key: "checkout-1",
    });

    // Reject forged amount_idr or tenant_id or TRIAL plan
    expect(() =>
      billingCheckoutSchema.parse({
        plan_code: "HEMAT",
        billing_cycle: "YEARLY",
        amount_idr: 1,
      })
    ).toThrow();
    expect(() =>
      billingCheckoutSchema.parse({
        plan_code: "STANDAR",
        billing_cycle: "MONTHLY",
        tenant_id: SAMPLE_TENANT_ID,
      })
    ).toThrow();
    expect(() =>
      billingCheckoutSchema.parse({
        plan_code: "TRIAL",
        billing_cycle: "MONTHLY",
      })
    ).toThrow();

    expect(billingTopupAiSchema.parse({})).toEqual({ quantity_packs: 1 });
    expect(() => billingTopupAiSchema.parse({ quantity_packs: 0 })).toThrow();
    expect(() => billingTopupAiSchema.parse({ quantity_packs: 11 })).toThrow();
    expect(() =>
      billingTopupAiSchema.parse({
        quantity_packs: 1,
        amount_idr: 100,
      })
    ).toThrow();
    expect(() =>
      billingTopupAiSchema.parse({
        quantity_packs: 1,
        tenant_id: SAMPLE_TENANT_ID,
      })
    ).toThrow();

    expect(billingDemoConfirmSchema.parse({ transaction_id: SAMPLE_TX_ID })).toEqual({
      transaction_id: SAMPLE_TX_ID,
    });
    expect(() => billingDemoConfirmSchema.parse({ transaction_id: "not-a-uuid" })).toThrow();
    expect(() =>
      billingDemoConfirmSchema.parse({
        transaction_id: SAMPLE_TX_ID,
        status: "PAID",
      })
    ).toThrow();

    expect(billingPdfQuerySchema.parse({})).toEqual({ type: "invoice" });
    expect(billingPdfQuerySchema.parse({ type: "quotation" })).toEqual({ type: "quotation" });
    expect(billingPdfQuerySchema.parse({ type: "receipt" })).toEqual({ type: "receipt" });
    expect(() => billingPdfQuerySchema.parse({ type: "dpa" })).toThrow();
  });

  it("generates valid %PDF- buffers for quotation, invoice, and PAID receipt with school letterhead", async () => {
    expect(formatRupiahIdr(990_000)).toBe("Rp990.000");
    expect(terbilangRupiah(25_000)).toBe("Dua Puluh Lima Ribu Rupiah");
    expect(terbilangRupiah(990_000)).toBe("Sembilan Ratus Sembilan Puluh Ribu Rupiah");
    expect(buildBillingSpjFilename("quotation", "INV/LA/202612/00000101")).toBe(
      "surat-penawaran-inv-la-202612-00000101.pdf"
    );
    expect(buildBillingSpjFilename("invoice", "INV/LA/202612/00000101")).toBe(
      "invoice-inv-la-202612-00000101.pdf"
    );
    expect(buildBillingSpjFilename("receipt", "INV/LA/202612/00000101")).toBe(
      "kwitansi-spj-inv-la-202612-00000101.pdf"
    );

    const baseSchool = {
      name: "SMP Negeri 1 Nusantara",
      institution_type: "SEKOLAH",
      npsn: "20109999",
      address: "Jl. Pendidikan No. 1, Jakarta",
      principal_name: "Drs. Hendra Wijaya",
      principal_nip: "197001011998031001",
      logoBytes: VALID_1X1_PNG_BYTES,
    };

    const pendingTx = {
      id: SAMPLE_TX_ID,
      invoice_number: "INV/LA/202612/00000101",
      tx_type: "SUBSCRIPTION" as const,
      amount_idr: 990_000,
      payment_channel: "VA_SANDBOX" as const,
      status: "PENDING" as const,
      paid_at: null,
      expires_at: "2026-12-03T10:00:00.000Z",
      created_at: "2026-12-02T10:00:00.000Z",
      item_title: "Langganan LokaAjar Paket Hemat (Tahunan (12 Bulan))",
      item_description: "Akses seluruh ruang kerja sekolah: <= 10 guru, 500 unit AI/bulan.",
      quantity_label: "1 tahun",
      unit_price_idr: 990_000,
    };

    const quotationPdf = await generateBillingSpjPdf({
      docType: "quotation",
      school: baseSchool,
      transaction: pendingTx,
      generatedAtIso: "2026-12-02T10:05:00.000Z",
    });
    expect(quotationPdf.byteLength).toBeGreaterThan(1000);
    expect(quotationPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const invoicePdf = await generateBillingSpjPdf({
      docType: "invoice",
      school: { ...baseSchool, logoBytes: new Uint8Array([1, 2, 3, 4]) }, // tests fallback
      transaction: pendingTx,
      generatedAtIso: "2026-12-02T10:05:00.000Z",
    });
    expect(invoicePdf.byteLength).toBeGreaterThan(1000);
    expect(invoicePdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    await expect(
      generateBillingSpjPdf({
        docType: "receipt",
        school: baseSchool,
        transaction: pendingTx,
        generatedAtIso: "2026-12-02T10:05:00.000Z",
      })
    ).rejects.toThrow(/PAID/);

    const receiptPdf = await generateBillingSpjPdf({
      docType: "receipt",
      school: baseSchool,
      transaction: {
        ...pendingTx,
        status: "PAID",
        paid_at: "2026-12-02T10:10:00.000Z",
      },
      generatedAtIso: "2026-12-02T10:15:00.000Z",
    });
    expect(receiptPdf.byteLength).toBeGreaterThan(1000);
    expect(receiptPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
