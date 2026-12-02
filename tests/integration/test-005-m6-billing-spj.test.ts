import "./helpers/test-env";
import crypto from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as billingCheckoutPost } from "@/app/api/v1/billing/checkout/route";
import { POST as billingDemoConfirmPost } from "@/app/api/v1/billing/demo-confirm/route";
import { GET as billingSummaryGet } from "@/app/api/v1/billing/summary/route";
import { POST as billingTopupAiPost } from "@/app/api/v1/billing/topup-ai/route";
import { GET as billingTxPdfGet } from "@/app/api/v1/billing/transactions/[id]/pdf/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, withTenantContext } from "@/db";
import {
  aiQuotaLedger,
  authUsers,
  paymentTransactions,
  tenantAuditLogs,
  tenants,
  tenantSubscriptions,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

async function switchRole(cookieHeader: string, role: "SCHOOL_ADMIN" | "TEACHER" | "PROCTOR") {
  const res = await switchRolePost(
    createJsonRequest(
      "http://localhost:3000/api/v1/auth/switch-role",
      "POST",
      { role },
      { cookie: cookieHeader }
    )
  );
  expect(res.status).toBe(200);
}

describe("TEST-005 M6B Integration: Billing Checkout, +100 AI Top-Up, Atomic Ledger, Idempotency, SPJ PDF & RBAC/RLS Isolation (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let adminACookie = "";
  let tenantBId = "";
  let adminBCookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailA = `m6b-bill-a-${runSuffix}@test.lokaajar.id`;
    const emailB = `m6b-bill-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA, emailB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Billing Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Billing Alpha",
        admin_email: emailA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string } };
    };
    tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    adminACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Billing Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Billing Beta",
        admin_email: emailB,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as {
      data: { tenant: { id: string } };
    };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    adminBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
  }, 45_000);

  beforeEach(() => {
    resetRateLimitStore();
  });

  afterAll(async () => {
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });

    const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
    if (migrationUrl) {
      const handle = createMigrationDb(migrationUrl);
      try {
        const [tenantRows] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(tenants)
          .where(inArray(tenants.id, createdTenantIds));
        const [userRows] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(authUsers)
          .where(inArray(authUsers.email, createdUserEmails));
        const [txRows] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(paymentTransactions)
          .where(inArray(paymentTransactions.tenant_id, createdTenantIds));

        expect(tenantRows?.count ?? 0).toBe(0);
        expect(userRows?.count ?? 0).toBe(0);
        expect(txRows?.count ?? 0).toBe(0);
      } finally {
        await handle.close();
      }
    }

    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("handles billing summary, checkout, +100 AI top-up, atomic demo confirm, idempotency replay & SPJ PDFs", async () => {
    // 1. Initial billing summary
    const summaryRes = await billingSummaryGet(
      createJsonRequest("http://localhost:3000/api/v1/billing/summary", "GET", undefined, {
        cookie: adminACookie,
      })
    );
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as {
      ok: boolean;
      data: {
        subscription: {
          plan_code: string;
          ai_units_balance: number;
          auto_renew: boolean;
        };
        plans: Array<{ code: string; price_monthly_idr: number; price_yearly_idr: number }>;
        transactions: Array<unknown>;
        ledger_entries: Array<unknown>;
      };
    };
    expect(summaryBody.ok).toBe(true);
    expect(summaryBody.data.subscription.plan_code).toBe("TRIAL");
    expect(summaryBody.data.subscription.auto_renew).toBe(false);
    const initialAiBalance = summaryBody.data.subscription.ai_units_balance;
    expect(initialAiBalance).toBe(100);
    expect(summaryBody.data.plans.map((p) => p.code)).toEqual(
      expect.arrayContaining(["TRIAL", "HEMAT", "STANDAR", "BESAR"])
    );

    // 2. Reject client-forged amount_idr / tenant_id via Zod .strict()
    const forgedCheckoutRes = await billingCheckoutPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/checkout",
        "POST",
        {
          plan_code: "STANDAR",
          billing_cycle: "YEARLY",
          amount_idr: 1,
          tenant_id: tenantBId,
        },
        { cookie: adminACookie }
      )
    );
    expect(forgedCheckoutRes.status).toBe(400);

    // 3. Create +100 AI Top-Up with Idempotency-Key & verify idempotent replay
    const topupIdemKey = `topup-${runSuffix}-1`;
    const topupRes1 = await billingTopupAiPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/topup-ai",
        "POST",
        {
          quantity_packs: 1,
          payment_channel: "QRIS_SANDBOX",
        },
        {
          cookie: adminACookie,
          "idempotency-key": topupIdemKey,
        }
      )
    );
    expect(topupRes1.status).toBe(201);
    const topupBody1 = (await topupRes1.json()) as {
      data: {
        transaction: { id: string; amount_idr: number; status: string; tx_type: string };
        units_to_credit: number;
        payment_instructions: { channel: string; qris_payload: string | null };
      };
    };
    expect(topupBody1.data.units_to_credit).toBe(100);
    expect(topupBody1.data.transaction.amount_idr).toBe(25_000);
    expect(topupBody1.data.transaction.status).toBe("PENDING");
    expect(topupBody1.data.transaction.tx_type).toBe("AI_TOPUP");
    expect(topupBody1.data.payment_instructions.channel).toBe("QRIS_SANDBOX");
    expect(topupBody1.data.payment_instructions.qris_payload).toContain("25000");

    const topupTxId = topupBody1.data.transaction.id;

    // Replay with exact same Idempotency-Key -> 200, same tx id, no duplicate row
    const topupRes2 = await billingTopupAiPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/topup-ai",
        "POST",
        {
          quantity_packs: 1,
          payment_channel: "QRIS_SANDBOX",
          idempotency_key: topupIdemKey,
        },
        {
          cookie: adminACookie,
          "idempotency-key": topupIdemKey,
        }
      )
    );
    expect(topupRes2.status).toBe(200);
    const topupBody2 = (await topupRes2.json()) as {
      data: { transaction: { id: string } };
    };
    expect(topupBody2.data.transaction.id).toBe(topupTxId);

    // 4. SPJ PDF checks while PENDING: quotation & invoice succeed (%PDF-), receipt returns 409
    const quotationPdfRes = await billingTxPdfGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/billing/transactions/${topupTxId}/pdf?type=quotation`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: topupTxId }) }
    );
    expect(quotationPdfRes.status).toBe(200);
    expect(quotationPdfRes.headers.get("content-type")).toBe("application/pdf");
    const quotationBytes = Buffer.from(await quotationPdfRes.arrayBuffer());
    expect(quotationBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const invoicePdfRes = await billingTxPdfGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/billing/transactions/${topupTxId}/pdf?type=invoice`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: topupTxId }) }
    );
    expect(invoicePdfRes.status).toBe(200);
    expect(invoicePdfRes.headers.get("content-type")).toBe("application/pdf");
    const invoiceBytes = Buffer.from(await invoicePdfRes.arrayBuffer());
    expect(invoiceBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const pendingReceiptRes = await billingTxPdfGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/billing/transactions/${topupTxId}/pdf?type=receipt`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: topupTxId }) }
    );
    expect(pendingReceiptRes.status).toBe(409);

    // 5. Confirm AI top-up atomically -> +100 balance + TOPUP ledger entry
    const confirmTopup1 = await billingDemoConfirmPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/demo-confirm",
        "POST",
        { transaction_id: topupTxId },
        { cookie: adminACookie }
      )
    );
    expect(confirmTopup1.status).toBe(200);
    const confirmBody1 = (await confirmTopup1.json()) as {
      data: {
        transaction: { status: string; paid_at: string | null };
        subscription: { ai_units_balance: number };
        ai_units_credited: number;
      };
    };
    expect(confirmBody1.data.transaction.status).toBe("PAID");
    expect(confirmBody1.data.transaction.paid_at).toBeTruthy();
    expect(confirmBody1.data.ai_units_credited).toBe(100);
    expect(confirmBody1.data.subscription.ai_units_balance).toBe(initialAiBalance + 100);

    // Second demo-confirm on same PAID transaction -> replay-safe, 0 additional credit
    const confirmTopup2 = await billingDemoConfirmPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/demo-confirm",
        "POST",
        { transaction_id: topupTxId },
        { cookie: adminACookie }
      )
    );
    expect(confirmTopup2.status).toBe(200);
    const confirmBody2 = (await confirmTopup2.json()) as {
      data: {
        subscription: { ai_units_balance: number };
        ai_units_credited: number;
      };
    };
    expect(confirmBody2.data.ai_units_credited).toBe(0);
    expect(confirmBody2.data.subscription.ai_units_balance).toBe(initialAiBalance + 100);

    // Verify DB ledger & subscription & audit log atomically
    await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select()
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);
      expect(sub?.ai_units_balance).toBe(initialAiBalance + 100);

      const ledgerRows = await tx
        .select()
        .from(aiQuotaLedger)
        .where(
          and(eq(aiQuotaLedger.tenant_id, tenantAId), eq(aiQuotaLedger.reference_id, topupTxId))
        );
      expect(ledgerRows).toHaveLength(1);
      expect(ledgerRows[0]?.reason).toBe("TOPUP");
      expect(ledgerRows[0]?.delta_units).toBe(100);

      const auditRows = await tx
        .select()
        .from(tenantAuditLogs)
        .where(
          and(
            eq(tenantAuditLogs.tenant_id, tenantAId),
            eq(tenantAuditLogs.target_id, topupTxId),
            eq(tenantAuditLogs.action, "SUBSCRIPTION_CHANGED")
          )
        );
      expect(auditRows).toHaveLength(1);
    });

    // Receipt PDF now succeeds on PAID transaction
    const paidReceiptRes = await billingTxPdfGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/billing/transactions/${topupTxId}/pdf?type=receipt`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: topupTxId }) }
    );
    expect(paidReceiptRes.status).toBe(200);
    expect(paidReceiptRes.headers.get("content-type")).toBe("application/pdf");
    const receiptBytes = Buffer.from(await paidReceiptRes.arrayBuffer());
    expect(receiptBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // 6. Plan checkout (STANDAR YEARLY via VA_SANDBOX) + idempotency + confirm
    const checkoutIdemKey = `checkout-${runSuffix}-1`;
    const checkoutRes1 = await billingCheckoutPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/checkout",
        "POST",
        {
          plan_code: "STANDAR",
          billing_cycle: "YEARLY",
          payment_channel: "VA_SANDBOX",
        },
        {
          cookie: adminACookie,
          "idempotency-key": checkoutIdemKey,
        }
      )
    );
    expect(checkoutRes1.status).toBe(201);
    const checkoutBody1 = (await checkoutRes1.json()) as {
      data: {
        transaction: { id: string; amount_idr: number; tx_type: string };
        payment_instructions: { channel: string; virtual_account_number: string | null };
      };
    };
    expect(checkoutBody1.data.transaction.amount_idr).toBe(1_990_000);
    expect(checkoutBody1.data.transaction.tx_type).toBe("SUBSCRIPTION");
    expect(checkoutBody1.data.payment_instructions.channel).toBe("VA_SANDBOX");
    expect(checkoutBody1.data.payment_instructions.virtual_account_number).toMatch(/^88081\d{11}$/);

    const checkoutRes2 = await billingCheckoutPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/checkout",
        "POST",
        {
          plan_code: "STANDAR",
          billing_cycle: "YEARLY",
          payment_channel: "VA_SANDBOX",
        },
        {
          cookie: adminACookie,
          "idempotency-key": checkoutIdemKey,
        }
      )
    );
    expect(checkoutRes2.status).toBe(200);
    const checkoutBody2 = (await checkoutRes2.json()) as {
      data: { transaction: { id: string } };
    };
    expect(checkoutBody2.data.transaction.id).toBe(checkoutBody1.data.transaction.id);

    const confirmUpgradeRes = await billingDemoConfirmPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/demo-confirm",
        "POST",
        { transaction_id: checkoutBody1.data.transaction.id },
        { cookie: adminACookie }
      )
    );
    expect(confirmUpgradeRes.status).toBe(200);
    const confirmUpgradeBody = (await confirmUpgradeRes.json()) as {
      data: {
        subscription: {
          plan_code: string;
          billing_cycle: string;
          auto_renew: boolean;
          ai_units_balance: number;
        };
        ai_units_credited: number;
      };
    };
    expect(confirmUpgradeBody.data.subscription.plan_code).toBe("STANDAR");
    expect(confirmUpgradeBody.data.subscription.billing_cycle).toBe("YEARLY");
    expect(confirmUpgradeBody.data.subscription.auto_renew).toBe(false);
    expect(confirmUpgradeBody.data.ai_units_credited).toBe(1500);
    expect(confirmUpgradeBody.data.subscription.ai_units_balance).toBe(
      initialAiBalance + 100 + 1500
    );
  }, 45_000);

  it("enforces SCHOOL_ADMIN RBAC (403 for TEACHER) and cross-tenant RLS isolation (404)", async () => {
    // Create a pending tx in Tenant A first
    const topupRes = await billingTopupAiPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/topup-ai",
        "POST",
        { quantity_packs: 2, payment_channel: "DEMO_SIMULATION" },
        { cookie: adminACookie }
      )
    );
    expect(topupRes.status).toBe(201);
    const txAId = ((await topupRes.json()) as { data: { transaction: { id: string } } }).data
      .transaction.id;

    // Cross-tenant isolation: Tenant B SCHOOL_ADMIN cannot confirm or download Tenant A transaction
    const crossConfirm = await billingDemoConfirmPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/billing/demo-confirm",
        "POST",
        { transaction_id: txAId },
        { cookie: adminBCookie }
      )
    );
    expect([403, 404]).toContain(crossConfirm.status);

    const crossPdf = await billingTxPdfGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/billing/transactions/${txAId}/pdf?type=invoice`,
        "GET",
        undefined,
        { cookie: adminBCookie }
      ),
      { params: Promise.resolve({ id: txAId }) }
    );
    expect([403, 404]).toContain(crossPdf.status);

    const summaryB = await billingSummaryGet(
      createJsonRequest("http://localhost:3000/api/v1/billing/summary", "GET", undefined, {
        cookie: adminBCookie,
      })
    );
    expect(summaryB.status).toBe(200);
    const summaryBBody = (await summaryB.json()) as {
      data: { transactions: Array<{ id: string }> };
    };
    expect(summaryBBody.data.transactions.some((t) => t.id === txAId)).toBe(false);

    // RBAC isolation: switch Tenant A user to TEACHER -> all billing endpoints return 403
    await switchRole(adminACookie, "TEACHER");
    try {
      const tSummary = await billingSummaryGet(
        createJsonRequest("http://localhost:3000/api/v1/billing/summary", "GET", undefined, {
          cookie: adminACookie,
        })
      );
      expect(tSummary.status).toBe(403);

      const tCheckout = await billingCheckoutPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/billing/checkout",
          "POST",
          { plan_code: "HEMAT", billing_cycle: "MONTHLY" },
          { cookie: adminACookie }
        )
      );
      expect(tCheckout.status).toBe(403);

      const tTopup = await billingTopupAiPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/billing/topup-ai",
          "POST",
          { quantity_packs: 1 },
          { cookie: adminACookie }
        )
      );
      expect(tTopup.status).toBe(403);

      const tConfirm = await billingDemoConfirmPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/billing/demo-confirm",
          "POST",
          { transaction_id: txAId },
          { cookie: adminACookie }
        )
      );
      expect(tConfirm.status).toBe(403);

      const tPdf = await billingTxPdfGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/billing/transactions/${txAId}/pdf?type=invoice`,
          "GET",
          undefined,
          { cookie: adminACookie }
        ),
        { params: Promise.resolve({ id: txAId }) }
      );
      expect(tPdf.status).toBe(403);
    } finally {
      await switchRole(adminACookie, "SCHOOL_ADMIN");
    }
  }, 45_000);
});
