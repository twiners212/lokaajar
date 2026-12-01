import "./helpers/test-env";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, withTenantContext } from "@/db";
import {
  aiQuotaLedger,
  classrooms,
  questionBanks,
  questions,
  students,
  subjects,
  tenants,
  tenantSubscriptions,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
import {
  AiGatewayError,
  createMockAiProvider,
  generateQuestionsWithAi,
} from "@/modules/ai-gateway";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
} from "./helpers/db-setup";

describe("TEST-006: AI Gateway Privacy (Zero Student PII), Atomic Quota Ledger & M2 FORCE RLS (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
  });

  afterAll(async () => {
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("verifies FORCE RLS flags on M2 tables and executes full TEST-006 quota, rollback, idempotency, PII scrubbing, and cross-tenant isolation", async () => {
    // 1. Verify ENABLE + FORCE ROW LEVEL SECURITY on all 3 M2 tables
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const rlsFlags = await migrationHandle.client<
        { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
      >`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_catalog.pg_class c
        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'lokaajar_test'
          AND c.relkind = 'r'
          AND c.relname IN ('question_banks', 'questions', 'ai_quota_ledger')
        ORDER BY c.relname
      `;
      expect(rlsFlags).toHaveLength(3);
      for (const row of rlsFlags) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }
    } finally {
      await migrationHandle.close();
    }

    // 2. Register Tenant A and Tenant B
    const emailA = `ai-a-${runSuffix}@test.lokaajar.id`;
    const emailB = `ai-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA, emailB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Nusantara Alpha",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Guru Alpha",
        admin_email: emailA,
        password: "AlphaPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: {
        tenant: { id: string };
        user: { id: string };
        academic_year: { id: string };
      };
    };
    const tenantAId = regABody.data.tenant.id;
    const userAId = regABody.data.user.id;
    const yearAId = regABody.data.academic_year.id;
    createdTenantIds.push(tenantAId);

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Nusantara Beta",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Guru Beta",
        admin_email: emailB,
        password: "BetaPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as {
      data: {
        tenant: { id: string };
        user: { id: string };
        academic_year: { id: string };
      };
    };
    const tenantBId = regBBody.data.tenant.id;
    const userBId = regBBody.data.user.id;
    createdTenantIds.push(tenantBId);

    // 3. Seed student PII in Tenant A + Subject + Question Bank in Tenant A & Tenant B
    const secretStudentName = "Ananda Rahasia Privat";
    const secretStudentNumber = "0099887766";
    const subjectAId = generateUuidV7();
    const subjectBId = generateUuidV7();
    const bankAId = generateUuidV7();
    const bankBId = generateUuidV7();
    const questionAId = generateUuidV7();

    await withTenantContext(tenantAId, async (tx) => {
      const classroomAId = generateUuidV7();
      await tx.insert(classrooms).values({
        id: classroomAId,
        tenant_id: tenantAId,
        academic_year_id: yearAId,
        name: "X IPA 1",
        grade_level: "10",
        phase: "E",
      });
      await tx.insert(students).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        full_name: secretStudentName,
        student_number: secretStudentNumber,
        gender: "P",
      });
      await tx.insert(subjects).values({
        id: subjectAId,
        tenant_id: tenantAId,
        code: "BIO",
        name: "Biologi",
      });
      await tx.insert(questionBanks).values({
        id: bankAId,
        tenant_id: tenantAId,
        author_id: userAId,
        subject_id: subjectAId,
        title: "Bank Biologi Fase E",
        grade_phase: "E",
        visibility: "PRIVATE",
      });
      await tx.insert(questions).values({
        id: questionAId,
        tenant_id: tenantAId,
        bank_id: bankAId,
        question_type: "MCQ",
        topic_tag: "Ekosistem",
        difficulty_label: "MEDIUM",
        weight: "1.00",
        stem_html: "<p>Apa peran produsen dalam ekosistem?</p>",
        options_json: {
          type: "MCQ",
          options: [
            { key: "A", label_html: "<p>Menghasilkan makanan melalui fotosintesis</p>" },
            { key: "B", label_html: "<p>Mengurai bangkai</p>" },
            { key: "C", label_html: "<p>Memangsa herbivora</p>" },
            { key: "D", label_html: "<p>Menyerap oksigen saja</p>" },
          ],
        },
        answer_key_json: { type: "MCQ", correct_key: "A" },
        source: "MANUAL",
      });
    });

    await withTenantContext(tenantBId, async (tx) => {
      await tx.insert(subjects).values({
        id: subjectBId,
        tenant_id: tenantBId,
        code: "FIS",
        name: "Fisika",
      });
      await tx.insert(questionBanks).values({
        id: bankBId,
        tenant_id: tenantBId,
        author_id: userBId,
        subject_id: subjectBId,
        title: "Bank Fisika Fase E",
        grade_phase: "E",
        visibility: "SHARED_LIBRARY",
      });
    });

    // 4. Fail-closed check: querying M2 tables without app.current_tenant_id returns 0 rows
    const runtimeDb = getDb();
    expect(await runtimeDb.select().from(questionBanks)).toHaveLength(0);
    expect(await runtimeDb.select().from(questions)).toHaveLength(0);
    expect(await runtimeDb.select().from(aiQuotaLedger)).toHaveLength(0);

    // 5. Reject raw PII field injection before quota reservation (0 deduction)
    await expect(
      generateQuestionsWithAi({
        tenantId: tenantAId,
        userId: userAId,
        bankId: bankAId,
        input: {
          subject_name: "Biologi",
          grade_phase: "E",
          topic: "Sel Tumbuhan",
          question_count: 2,
          question_types: ["MCQ"],
          student_name: secretStudentName,
        },
        adapter: createMockAiProvider(async () => {
          throw new Error("Should not be called on PII rejection");
        }),
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });

    // 6. Successful AI generation: scrubs PII from free text, sends 0 student PII, deducts -1 unit
    const capturedPrompts: Array<{ system: string; prompt: string }> = [];
    const successAdapter = createMockAiProvider(async ({ system, prompt }) => {
      capturedPrompts.push({ system, prompt });
      return {
        questions: [
          {
            question_type: "MCQ",
            topic_tag: "Sel Tumbuhan",
            difficulty_label: "MEDIUM",
            stem_text: "Organel sel tumbuhan yang berfungsi sebagai tempat fotosintesis adalah?",
            options: [
              { key: "A", text: "Kloroplas" },
              { key: "B", text: "Mitokondria" },
              { key: "C", text: "Ribosom" },
              { key: "D", text: "Lisosom" },
            ],
            correct_key: "A",
          },
          {
            question_type: "SHORT_ANSWER",
            topic_tag: "Sel Tumbuhan",
            difficulty_label: "EASY",
            stem_text: "Sebutkan dinding terluar penyokong bentuk sel tumbuhan.",
            accepted_answers: ["Dinding sel", "Cell wall"],
            case_sensitive: false,
          },
        ],
      };
    });

    const idempotencyKey = `gen-success-${runSuffix}`;
    const genResult = await generateQuestionsWithAi({
      tenantId: tenantAId,
      userId: userAId,
      bankId: bankAId,
      idempotencyKey,
      input: {
        subject_name: "Biologi",
        grade_phase: "E",
        topic: "Sel Tumbuhan",
        cp_text: "Memahami struktur sel. Email guru.rahasia@smp.sch.id",
        question_count: 2,
        question_types: ["MCQ", "SHORT_ANSWER"],
        difficulty_label: "MEDIUM",
        teacher_notes: "Kontak 081234567890 dan NIK 3201234567890123 untuk referensi lokal.",
      },
      adapter: successAdapter,
    });

    expect(genResult.deduplicated).toBe(false);
    expect(genResult.remainingAiUnits).toBe(99);
    expect(genResult.piiScrubbedCount).toBe(3);
    expect(genResult.detectedPiiTypes).toEqual(
      expect.arrayContaining(["EMAIL", "PHONE", "ID_NUMBER"])
    );
    expect(genResult.questions).toHaveLength(2);
    expect(genResult.questions.every((q) => q.source === "AI_DRAFT")).toBe(true);

    expect(capturedPrompts).toHaveLength(1);
    const sentPrompt = capturedPrompts[0]?.prompt ?? "";
    expect(sentPrompt).not.toContain(secretStudentName);
    expect(sentPrompt).not.toContain(secretStudentNumber);
    expect(sentPrompt).not.toContain("guru.rahasia@smp.sch.id");
    expect(sentPrompt).not.toContain("081234567890");
    expect(sentPrompt).not.toContain("3201234567890123");
    expect(sentPrompt).toContain("[REDACTED_EMAIL]");
    expect(sentPrompt).toContain("[REDACTED_PHONE]");
    expect(sentPrompt).toContain("[REDACTED_ID]");

    // 7. Idempotency-Key deduplication: retry with same key does NOT call LLM or deduct again
    const dupResult = await generateQuestionsWithAi({
      tenantId: tenantAId,
      userId: userAId,
      bankId: bankAId,
      idempotencyKey,
      input: {
        subject_name: "Biologi",
        grade_phase: "E",
        topic: "Sel Tumbuhan",
        question_count: 2,
        question_types: ["MCQ", "SHORT_ANSWER"],
      },
      adapter: successAdapter,
    });

    expect(dupResult.deduplicated).toBe(true);
    expect(dupResult.ledgerId).toBe(genResult.ledgerId);
    expect(dupResult.remainingAiUnits).toBe(99);
    expect(capturedPrompts).toHaveLength(1);

    // 8. Provider error -> 502 AI_PROVIDER_ERROR_REFUNDED + atomic +1 ROLLBACK_FAILURE
    await expect(
      generateQuestionsWithAi({
        tenantId: tenantAId,
        userId: userAId,
        bankId: bankAId,
        idempotencyKey: `gen-err-${runSuffix}`,
        input: {
          subject_name: "Biologi",
          grade_phase: "E",
          topic: "Jaringan Tumbuhan",
          question_count: 3,
          question_types: ["MCQ"],
        },
        adapter: createMockAiProvider(async () => {
          throw new Error("Simulated upstream provider 503 failure");
        }),
      })
    ).rejects.toMatchObject({
      code: "AI_PROVIDER_ERROR_REFUNDED",
      status: 502,
    });

    // 9. Provider timeout -> 502 AI_PROVIDER_ERROR_REFUNDED + atomic +1 ROLLBACK_FAILURE
    await expect(
      generateQuestionsWithAi({
        tenantId: tenantAId,
        userId: userAId,
        bankId: bankAId,
        idempotencyKey: `gen-timeout-${runSuffix}`,
        timeoutMs: 30,
        input: {
          subject_name: "Biologi",
          grade_phase: "E",
          topic: "Jaringan Hewan",
          question_count: 3,
          question_types: ["MCQ"],
        },
        adapter: createMockAiProvider(async () => {
          await new Promise((resolve) => setTimeout(resolve, 150));
          return { questions: [] };
        }),
      })
    ).rejects.toMatchObject({
      code: "AI_PROVIDER_ERROR_REFUNDED",
      status: 502,
    });

    // Verify net balance is still 99 and ledger captured -1 + (-1/+1) + (-1/+1)
    const ledgerSnapshot = await withTenantContext(tenantAId, async (tx) => {
      const subRows = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId));
      const entries = await tx
        .select()
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId))
        .orderBy(desc(aiQuotaLedger.created_at));
      return { subRows, entries };
    });

    expect(ledgerSnapshot.subRows[0]?.ai_units_balance).toBe(99);
    expect(ledgerSnapshot.entries).toHaveLength(5);
    const totalDelta = ledgerSnapshot.entries.reduce((sum, row) => sum + row.delta_units, 0);
    expect(totalDelta).toBe(-1);
    const rollbacks = ledgerSnapshot.entries.filter((e) => e.reason === "ROLLBACK_FAILURE");
    expect(rollbacks).toHaveLength(2);
    expect(rollbacks.every((r) => r.delta_units === 1)).toBe(true);

    // 10. Append-only immutability on ai_quota_ledger (UPDATE and DELETE rejected by DB)
    const targetLedgerId = ledgerSnapshot.entries[0]!.id;
    await expect(
      withTenantContext(tenantAId, async (tx) => {
        await tx
          .update(aiQuotaLedger)
          .set({ delta_units: 999 })
          .where(and(eq(aiQuotaLedger.id, targetLedgerId), eq(aiQuotaLedger.tenant_id, tenantAId)));
      })
    ).rejects.toThrow();

    await expect(
      withTenantContext(tenantAId, async (tx) => {
        await tx
          .delete(aiQuotaLedger)
          .where(and(eq(aiQuotaLedger.id, targetLedgerId), eq(aiQuotaLedger.tenant_id, tenantAId)));
      })
    ).rejects.toThrow();

    // 11. Quota exhausted (= 0) -> 422 TENANT_QUOTA_EXCEEDED without calling LLM
    await withTenantContext(tenantAId, async (tx) => {
      await tx
        .update(tenantSubscriptions)
        .set({ ai_units_balance: 0 })
        .where(eq(tenantSubscriptions.tenant_id, tenantAId));
    });

    let llmInvokedWhenEmpty = false;
    await expect(
      generateQuestionsWithAi({
        tenantId: tenantAId,
        userId: userAId,
        bankId: bankAId,
        idempotencyKey: `gen-empty-${runSuffix}`,
        input: {
          subject_name: "Biologi",
          grade_phase: "E",
          topic: "Genetika",
          question_count: 2,
          question_types: ["MCQ"],
        },
        adapter: createMockAiProvider(async () => {
          llmInvokedWhenEmpty = true;
          return { questions: [] };
        }),
      })
    ).rejects.toMatchObject({
      code: "TENANT_QUOTA_EXCEEDED",
      status: 422,
    });
    expect(llmInvokedWhenEmpty).toBe(false);

    // 12. Cross-tenant RLS isolation on question_banks, questions, ai_quota_ledger
    const crossTenantReads = await withTenantContext(tenantBId, async (tx) => {
      const banksVisibleToB = await tx
        .select()
        .from(questionBanks)
        .where(eq(questionBanks.id, bankAId));
      const questionsVisibleToB = await tx
        .select()
        .from(questions)
        .where(eq(questions.id, questionAId));
      const ledgerVisibleToB = await tx
        .select()
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      const updatedBanks = await tx
        .update(questionBanks)
        .set({ title: "Hijacked by B" })
        .where(eq(questionBanks.id, bankAId))
        .returning({ id: questionBanks.id });
      const deletedQuestions = await tx
        .delete(questions)
        .where(eq(questions.id, questionAId))
        .returning({ id: questions.id });

      return {
        banksVisibleToB,
        questionsVisibleToB,
        ledgerVisibleToB,
        updatedBanks,
        deletedQuestions,
      };
    });

    expect(crossTenantReads.banksVisibleToB).toHaveLength(0);
    expect(crossTenantReads.questionsVisibleToB).toHaveLength(0);
    expect(crossTenantReads.ledgerVisibleToB).toHaveLength(0);
    expect(crossTenantReads.updatedBanks).toHaveLength(0);
    expect(crossTenantReads.deletedQuestions).toHaveLength(0);

    // 13. Verify cascade-aware Right to Erasure on Tenant A removes all M2 rows while keeping Tenant B intact
    const cleanupHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      await cleanupHandle.db.delete(tenants).where(eq(tenants.id, tenantAId));

      const remainingBankA = await cleanupHandle.db
        .select({ id: questionBanks.id })
        .from(questionBanks)
        .where(eq(questionBanks.tenant_id, tenantAId));
      const remainingLedgerA = await cleanupHandle.db
        .select({ id: aiQuotaLedger.id })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      const remainingBankB = await cleanupHandle.db
        .select({ id: questionBanks.id })
        .from(questionBanks)
        .where(eq(questionBanks.id, bankBId));

      expect(remainingBankA).toHaveLength(0);
      expect(remainingLedgerA).toHaveLength(0);
      expect(remainingBankB).toHaveLength(1);
    } finally {
      await cleanupHandle.close();
    }

    expect(AiGatewayError).toBeDefined();
  }, 45_000);
});
