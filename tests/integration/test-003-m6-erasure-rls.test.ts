import "./helpers/test-env";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as gameSessionsPost } from "@/app/api/v1/games/sessions/route";
import { GET as dpaTemplateGet } from "@/app/api/v1/privacy/dpa-template/route";
import { POST as exportTenantDataPost } from "@/app/api/v1/privacy/export-tenant-data/route";
import { POST as requestDeletionAliasPost } from "@/app/api/v1/privacy/request-deletion/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { GET as tenantMeGet } from "@/app/api/v1/tenant/me/route";
import { POST as deletionCancelPost } from "@/app/api/v1/tenant/privacy/deletion-cancel/route";
import {
  DELETE as deletionRequestDelete,
  GET as deletionRequestGet,
  POST as deletionRequestPost,
} from "@/app/api/v1/tenant/privacy/deletion-request/route";
import { GET as privacyExportGet } from "@/app/api/v1/tenant/privacy/export/route";
import { PATCH as tenantSettingsPatch } from "@/app/api/v1/tenant/settings/route";
import { POST as joinByCodePost } from "@/app/api/v1/tenants/join-by-code/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, withTenantContext } from "@/db";
import {
  academicYears,
  aiQuotaLedger,
  attendanceRecords,
  attendanceSessions,
  authAccounts,
  authSessions,
  authUsers,
  classrooms,
  curriculumDocuments,
  examAnswers,
  examAttempts,
  examEvents,
  examItemAnalyses,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
  gameParticipants,
  gameResponses,
  gameSessions,
  gradebookColumns,
  gradebookEntries,
  paymentTransactions,
  questionBanks,
  questions,
  students,
  subjects,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import {
  resetStorageClientForTests,
  setStorageBucketAdapterForTests,
  type StorageBucketAdapter,
} from "@/lib/storage";
import { generateUuidV7 } from "@/lib/uuid";
import { executeDueTenantDeletions, executeTenantDeletion } from "@/modules/privacy/service";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  expectPgRejection,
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

describe("TEST-003 M6A: M6 FORCE RLS, UU PDP DPA/Export/Deletion Lifecycle & Right to Erasure (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
    resetStorageClientForTests();
  });

  afterAll(async () => {
    resetStorageClientForTests();
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("verifies FORCE RLS on all 4 M6 tables and fail-closed cross-tenant isolation", async () => {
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
          AND c.relname IN (
            'payment_transactions',
            'game_sessions',
            'game_participants',
            'game_responses'
          )
        ORDER BY c.relname
      `;
      expect(rlsFlags).toHaveLength(4);
      for (const row of rlsFlags) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }
    } finally {
      await migrationHandle.close();
    }

    const emailA = `m6-rls-a-${runSuffix}@test.lokaajar.id`;
    const emailB = `m6-rls-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA, emailB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M6 RLS A ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin M6 RLS A",
        admin_email: emailA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string }; user: { id: string } };
    };
    const tenantAId = regABody.data.tenant.id;
    const userAId = regABody.data.user.id;
    createdTenantIds.push(tenantAId);
    const cookieA = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M6 RLS B ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin M6 RLS B",
        admin_email: emailB,
        password: "StrongPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    const tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);

    // Seed 1 bank, 1 question, 1 game session, 1 participant, 1 response, 1 payment tx in Tenant A
    const subRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "IPA Terpadu", default_kktp: 75 },
        { cookie: cookieA }
      )
    );
    expect(subRes.status).toBe(201);
    const subjectAId = ((await subRes.json()) as { data: { subject: { id: string } } }).data.subject
      .id;

    await switchRole(cookieA, "TEACHER");
    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectAId, title: "Bank Game RLS", grade_phase: "D" },
        { cookie: cookieA }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankAId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    const qRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankAId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Sel",
          difficulty_label: "EASY",
          stem_html: "<p>Unit terkecil makhluk hidup?</p>",
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>Sel</p>" },
              { key: "B", label_html: "<p>Jaringan</p>" },
              { key: "C", label_html: "<p>Organ</p>" },
              { key: "D", label_html: "<p>Sistem Organ</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "A" },
        },
        { cookie: cookieA }
      ),
      { params: Promise.resolve({ bankId: bankAId }) }
    );
    expect(qRes.status).toBe(201);
    const questionAId = ((await qRes.json()) as { data: { question: { id: string } } }).data
      .question.id;

    const gameRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        { bank_id: bankAId, game_mode: "KUIS_SERENTAK", play_mode: "LIVE" },
        { cookie: cookieA }
      )
    );
    expect(gameRes.status).toBe(201);
    const gameSessionAId = ((await gameRes.json()) as { data: { game_session: { id: string } } })
      .data.game_session.id;

    const participantAId = generateUuidV7();
    const paymentAId = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(gameParticipants).values({
        id: participantAId,
        tenant_id: tenantAId,
        game_session_id: gameSessionAId,
        display_name: "Siswa RLS",
      });
      await tx.insert(gameResponses).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        game_session_id: gameSessionAId,
        participant_id: participantAId,
        question_id: questionAId,
        selected_key: "A",
        is_correct: true,
        score_awarded: 100,
        response_time_ms: 1500,
      });
      await tx.insert(paymentTransactions).values({
        id: paymentAId,
        tenant_id: tenantAId,
        actor_user_id: userAId,
        invoice_number: `INV-RLS-${runSuffix}`,
        tx_type: "AI_TOPUP",
        amount_idr: 50000,
        payment_channel: "DEMO_SIMULATION",
        status: "PAID",
      });
    });

    // Fail-closed: no tenant context returns 0 rows on all 4 M6 tables
    const runtimeDb = getDb();
    expect(await runtimeDb.select().from(paymentTransactions)).toHaveLength(0);
    expect(await runtimeDb.select().from(gameSessions)).toHaveLength(0);
    expect(await runtimeDb.select().from(gameParticipants)).toHaveLength(0);
    expect(await runtimeDb.select().from(gameResponses)).toHaveLength(0);

    // Cross-tenant context (Tenant B) sees 0 rows & cannot update/delete/insert into Tenant A
    await withTenantContext(tenantBId, async (tx) => {
      expect(await tx.select().from(paymentTransactions)).toHaveLength(0);
      expect(await tx.select().from(gameSessions)).toHaveLength(0);
      expect(await tx.select().from(gameParticipants)).toHaveLength(0);
      expect(await tx.select().from(gameResponses)).toHaveLength(0);

      const delPay = await tx
        .delete(paymentTransactions)
        .where(eq(paymentTransactions.id, paymentAId))
        .returning({ id: paymentTransactions.id });
      expect(delPay).toHaveLength(0);

      const delGame = await tx
        .delete(gameSessions)
        .where(eq(gameSessions.id, gameSessionAId))
        .returning({ id: gameSessions.id });
      expect(delGame).toHaveLength(0);
    });

    await expectPgRejection(
      withTenantContext(tenantBId, async (tx) =>
        tx.insert(paymentTransactions).values({
          id: generateUuidV7(),
          tenant_id: tenantAId,
          invoice_number: `INV-SPOOF-${runSuffix}`,
          tx_type: "AI_TOPUP",
          amount_idr: 50000,
          payment_channel: "DEMO_SIMULATION",
        })
      ),
      /row-level security/
    );
  }, 45_000);

  it("executes UU PDP DPA download, full tenant export, 7-day DELETION_PENDING + cancellation, and complete Right to Erasure leaving Tenant B intact", async () => {
    const emailAdminA = `m6-pdp-admin-a-${runSuffix}@test.lokaajar.id`;
    const emailExclusiveA = `m6-pdp-excl-a-${runSuffix}@test.lokaajar.id`;
    const emailSharedAB = `m6-pdp-shared-${runSuffix}@test.lokaajar.id`;
    const emailAdminB = `m6-pdp-admin-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailAdminA, emailExclusiveA, emailSharedAB, emailAdminB);

    const adminAPassword = "AlphaPdpPassword!2026";
    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP PDP Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        npsn: "20101234",
        admin_name: "Admin PDP Alpha",
        admin_email: emailAdminA,
        password: adminAPassword,
        initial_roles: ["TEACHER", "PROCTOR"],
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
    const adminAUserId = regABody.data.user.id;
    const yearAId = regABody.data.academic_year.id;
    createdTenantIds.push(tenantAId);
    const cookieAdminA = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMA PDP Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin PDP Beta",
        admin_email: emailAdminB,
        password: "BetaPdpPassword!2026",
        initial_roles: ["TEACHER"],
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
    const adminBUserId = regBBody.data.user.id;
    const yearBId = regBBody.data.academic_year.id;
    createdTenantIds.push(tenantBId);
    const cookieAdminB = extractSessionCookieHeader(regBRes.headers.getSetCookie());

    // Add exclusive teacher to Tenant A, and shared teacher to BOTH Tenant A & Tenant B
    const addExclRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Eksklusif A",
          email: emailExclusiveA,
          password: "ExclPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: cookieAdminA }
      )
    );
    expect(addExclRes.status).toBe(201);
    const exclusiveUserId = ((await addExclRes.json()) as { data: { member: { user_id: string } } })
      .data.member.user_id;

    const addSharedBRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Lintas Sekolah",
          email: emailSharedAB,
          password: "SharedPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: cookieAdminB }
      )
    );
    expect(addSharedBRes.status).toBe(201);
    const sharedUserId = ((await addSharedBRes.json()) as { data: { member: { user_id: string } } })
      .data.member.user_id;

    const joinCodeErasureA = `ERASA-${runSuffix.slice(0, 6).toUpperCase()}`;
    const enableJoinARes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        { join_code: joinCodeErasureA, join_code_enabled: true },
        { cookie: cookieAdminA }
      )
    );
    expect(enableJoinARes.status).toBe(200);

    const addSharedARes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: joinCodeErasureA,
        name: "Guru Lintas Sekolah",
        email: emailSharedAB,
        password: "SharedPassword!2026",
      })
    );
    expect(addSharedARes.status).toBe(200);

    // Log shared user in so they have an auth_sessions row pointing to Tenant A
    const sharedSignIn = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailSharedAB,
        password: "SharedPassword!2026",
      })
    );
    expect(sharedSignIn.status).toBe(200);

    // Force shared user's active_tenant_id to tenantAId to test session cleanup on erasure
    const runtimeDb = getDb();
    await runtimeDb
      .update(authSessions)
      .set({ active_tenant_id: tenantAId, active_role: "TEACHER" })
      .where(eq(authSessions.user_id, sharedUserId));

    // Populate ALL major table groups (C, D, E, F including append-only audit/ledger/proctor logs) in Tenant A & Tenant B
    const classroomAId = generateUuidV7();
    const subjectAId = generateUuidV7();
    const studentAId = generateUuidV7();
    const bankAId = generateUuidV7();
    const questionAId = generateUuidV7();
    const examEventAId = generateUuidV7();
    const examSessionAId = generateUuidV7();
    const examSessionQuestionAId = generateUuidV7();
    const examAttemptAId = generateUuidV7();
    const gradebookColAId = generateUuidV7();
    const attendanceSessionAId = generateUuidV7();
    const gameSessionAId = generateUuidV7();
    const gameParticipantAId = generateUuidV7();
    const logoPathA = `tenants/${tenantAId}/letterhead/logo-a.png`;
    const mediaPathA = `tenants/${tenantAId}/questions/q-a.png`;

    await withTenantContext(tenantAId, async (tx) => {
      await tx
        .update(tenants)
        .set({ letterhead_logo_path: logoPathA })
        .where(eq(tenants.id, tenantAId));
      await tx.insert(classrooms).values({
        id: classroomAId,
        tenant_id: tenantAId,
        academic_year_id: yearAId,
        name: "VIII A",
        grade_level: "8",
        phase: "D",
      });
      await tx.insert(subjects).values({
        id: subjectAId,
        tenant_id: tenantAId,
        code: "MAT",
        name: "Matematika",
      });
      await tx.insert(students).values({
        id: studentAId,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        full_name: "Siswa Dihapus Alpha",
        student_number: `NIS-DEL-${runSuffix}`,
      });
      await tx.insert(paymentTransactions).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        actor_user_id: adminAUserId,
        invoice_number: `INV-PDP-A-${runSuffix}`,
        tx_type: "AI_TOPUP",
        amount_idr: 50000,
        payment_channel: "QRIS_SANDBOX",
        status: "PAID",
      });
      await tx.insert(aiQuotaLedger).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        user_id: adminAUserId,
        delta_units: -1,
        reason: "QUESTION_GEN",
        reference_id: "ref-a",
      });
      await tx.insert(curriculumDocuments).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        author_id: exclusiveUserId,
        academic_year_id: yearAId,
        subject_id: subjectAId,
        doc_type: "PROTA",
        title: "Prota Alpha",
        grade_phase: "D",
        effective_weeks: 18,
        jp_per_week: 4,
        total_jp: 72,
        pedagogy_model: "Inquiry",
        graduate_dimensions: ["PENALARAN_KRITIS"],
        content_json: {
          rpm_modul_ajar: {
            identifikasi: "-",
            desain_pembelajaran: "-",
            pengalaman_belajar: { memahami: "-", mengaplikasi: "-", merefleksi: "-" },
            asesmen: "-",
          },
          lkpd: { judul: "-", petunjuk_belajar: "-", aktivitas: [] },
          rubrik: { skala_penilaian: "-", kriteria: [] },
          instrumen: { ringkasan: "-", daftar_pertanyaan: [] },
          refleksi: {
            refleksi_guru: [],
            refleksi_peserta_didik: [],
            rencana_tindak_lanjut: "-",
          },
        },
      });
      await tx.insert(questionBanks).values({
        id: bankAId,
        tenant_id: tenantAId,
        author_id: exclusiveUserId,
        subject_id: subjectAId,
        title: "Bank Alpha",
        grade_phase: "D",
      });
      await tx.insert(questions).values({
        id: questionAId,
        tenant_id: tenantAId,
        bank_id: bankAId,
        question_type: "MCQ",
        topic_tag: "Aljabar",
        stem_html: "<p>2+2=?</p>",
        media_path: mediaPathA,
        options_json: {
          type: "MCQ",
          options: [
            { key: "A", label_html: "<p>4</p>" },
            { key: "B", label_html: "<p>5</p>" },
          ],
        },
        answer_key_json: { type: "MCQ", correct_key: "A" },
      });
      await tx.insert(examEvents).values({
        id: examEventAId,
        tenant_id: tenantAId,
        academic_year_id: yearAId,
        title: "PTS Alpha",
        start_date: new Date("2026-12-01T00:00:00Z"),
        end_date: new Date("2026-12-05T00:00:00Z"),
      });
      await tx.insert(examSessions).values({
        id: examSessionAId,
        tenant_id: tenantAId,
        exam_event_id: examEventAId,
        classroom_id: classroomAId,
        subject_id: subjectAId,
        question_bank_id: bankAId,
        created_by: exclusiveUserId,
        title: "Ujian Alpha",
        session_code: `EXA${runSuffix.slice(0, 5).toUpperCase()}`,
        pin_hash: "hashed-pin-secret",
        duration_minutes: 60,
      });
      await tx.insert(examSessionQuestions).values({
        id: examSessionQuestionAId,
        tenant_id: tenantAId,
        exam_session_id: examSessionAId,
        source_question_id: questionAId,
        order_index: 1,
        question_snapshot_json: {
          source_question_id: questionAId,
          question_type: "MCQ",
          topic_tag: "Aljabar",
          difficulty_label: "EASY",
          stem_html: "<p>2+2=?</p>",
          media_path: mediaPathA,
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>4</p>" },
              { key: "B", label_html: "<p>5</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "A" },
          rubric_text: null,
        },
        weight: "1.00",
      });
      await tx.insert(examAttempts).values({
        id: examAttemptAId,
        tenant_id: tenantAId,
        exam_session_id: examSessionAId,
        student_id: studentAId,
        status: "SUBMITTED",
        device_token_hash: "hashed-device-token",
        question_order_seed: 123,
      });
      await tx.insert(examAnswers).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        attempt_id: examAttemptAId,
        session_question_id: examSessionQuestionAId,
        client_seq: 1,
        answer_payload: { selected_key: "A" },
        is_correct: true,
        score_awarded: "100.00",
      });
      await tx.insert(examProctorLogs).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        exam_session_id: examSessionAId,
        attempt_id: examAttemptAId,
        actor_type: "STUDENT_CLIENT",
        event_type: "PAGE_EXIT",
        duration_seconds: 3,
      });
      await tx.insert(examItemAnalyses).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        exam_session_id: examSessionAId,
        sample_size_n: 1,
        small_sample_warning: true,
        reliability_method: "KR20",
        items_metrics_json: [],
        topic_mastery_json: {
          kktp_threshold: 75,
          topics: [],
          tuntas_students: [],
          remedial_students: [],
          pending_essay_students: [],
        },
      });
      await tx.insert(gradebookColumns).values({
        id: gradebookColAId,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        subject_id: subjectAId,
        academic_year_id: yearAId,
        semester: 1,
        category: "HARIAN",
        title: "UH 1",
      });
      await tx.insert(gradebookEntries).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        column_id: gradebookColAId,
        student_id: studentAId,
        score: "95.00",
      });
      await tx.insert(attendanceSessions).values({
        id: attendanceSessionAId,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        subject_id: subjectAId,
        teacher_id: exclusiveUserId,
        session_date: "2026-12-01",
      });
      await tx.insert(attendanceRecords).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        attendance_session_id: attendanceSessionAId,
        student_id: studentAId,
        status: "HADIR",
      });
      await tx.insert(gameSessions).values({
        id: gameSessionAId,
        tenant_id: tenantAId,
        host_user_id: exclusiveUserId,
        bank_id: bankAId,
        classroom_id: classroomAId,
        title: "Game Alpha",
        game_mode: "KUIS_SERENTAK",
        play_mode: "LIVE",
        room_code: `GA${runSuffix.slice(0, 4).toUpperCase()}`,
        realtime_channel: `lokaajar:game:${gameSessionAId}`,
        config_json: {
          question_snapshots: [],
          time_per_question_sec: 30,
          max_participants: 60,
          allow_nickname: true,
          shuffle_questions: false,
          shuffle_options: false,
          shuffle_seed: 1,
          points_per_correct: 100,
          round_started_at_utc: null,
          round_ends_at_utc: null,
          paused_remaining_ms: null,
        },
      });
      await tx.insert(gameParticipants).values({
        id: gameParticipantAId,
        tenant_id: tenantAId,
        game_session_id: gameSessionAId,
        student_id: studentAId,
        display_name: "AlphaPlayer",
      });
      await tx.insert(gameResponses).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        game_session_id: gameSessionAId,
        participant_id: gameParticipantAId,
        question_id: questionAId,
        selected_key: "A",
        is_correct: true,
        score_awarded: 100,
        response_time_ms: 1200,
      });
    });

    // Populate Tenant B data that MUST survive 100% untouched
    const classroomBId = generateUuidV7();
    const subjectBId = generateUuidV7();
    const studentBId = generateUuidV7();
    const bankBId = generateUuidV7();
    const logoPathB = `tenants/${tenantBId}/letterhead/logo-b.png`;

    await withTenantContext(tenantBId, async (tx) => {
      await tx
        .update(tenants)
        .set({ letterhead_logo_path: logoPathB })
        .where(eq(tenants.id, tenantBId));
      await tx.insert(classrooms).values({
        id: classroomBId,
        tenant_id: tenantBId,
        academic_year_id: yearBId,
        name: "XI Beta",
        grade_level: "11",
        phase: "F",
      });
      await tx.insert(subjects).values({
        id: subjectBId,
        tenant_id: tenantBId,
        code: "FIS",
        name: "Fisika",
      });
      await tx.insert(students).values({
        id: studentBId,
        tenant_id: tenantBId,
        classroom_id: classroomBId,
        full_name: "Siswa Bertahan Beta",
        student_number: `NIS-BETA-${runSuffix}`,
      });
      await tx.insert(questionBanks).values({
        id: bankBId,
        tenant_id: tenantBId,
        author_id: adminBUserId,
        subject_id: subjectBId,
        title: "Bank Beta",
        grade_phase: "F",
      });
      await tx.insert(paymentTransactions).values({
        id: generateUuidV7(),
        tenant_id: tenantBId,
        actor_user_id: adminBUserId,
        invoice_number: `INV-PDP-B-${runSuffix}`,
        tx_type: "SUBSCRIPTION",
        amount_idr: 250000,
        payment_channel: "VA_SANDBOX",
        status: "PAID",
      });
    });

    // 1. Verify DPA template (PDF + JSON) & RBAC (TEACHER denied 403)
    const dpaPdfRes = await dpaTemplateGet(
      createJsonRequest("http://localhost:3000/api/v1/privacy/dpa-template", "GET", undefined, {
        cookie: cookieAdminA,
      })
    );
    expect(dpaPdfRes.status).toBe(200);
    expect(dpaPdfRes.headers.get("content-type")).toBe("application/pdf");
    const dpaBytes = new Uint8Array(await dpaPdfRes.arrayBuffer());
    expect(Buffer.from(dpaBytes.subarray(0, 5)).toString("ascii")).toBe("%PDF-");

    const dpaJsonRes = await dpaTemplateGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/privacy/dpa-template?format=json",
        "GET",
        undefined,
        { cookie: cookieAdminA }
      )
    );
    expect(dpaJsonRes.status).toBe(200);
    const dpaJson = (await dpaJsonRes.json()) as {
      data: {
        controller: { tenant_id: string };
        data_protection_commitments: { zero_student_pii_to_llm: boolean };
      };
    };
    expect(dpaJson.data.controller.tenant_id).toBe(tenantAId);
    expect(dpaJson.data.data_protection_commitments.zero_student_pii_to_llm).toBe(true);

    // 2. Verify Data Export (GET /tenant/privacy/export & POST /privacy/export-tenant-data)
    const exportGetRes = await privacyExportGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/export?download=true",
        "GET",
        undefined,
        { cookie: cookieAdminA }
      )
    );
    expect(exportGetRes.status).toBe(200);
    expect(exportGetRes.headers.get("content-disposition")).toContain("attachment;");
    const exportBody = (await exportGetRes.json()) as {
      data: {
        tenant_id: string;
        counts: Record<string, number>;
        data: {
          students: Array<{ full_name: string }>;
          exam_sessions: Array<Record<string, unknown>>;
          exam_attempts: Array<Record<string, unknown>>;
          game_sessions: Array<{ id: string }>;
        };
      };
    };
    expect(exportBody.data.tenant_id).toBe(tenantAId);
    expect(exportBody.data.counts.students).toBe(1);
    expect(exportBody.data.counts.game_sessions).toBe(1);
    expect(exportBody.data.data.students[0]?.full_name).toBe("Siswa Dihapus Alpha");
    // Ensure security hashes are excluded from privacy archive
    expect(exportBody.data.data.exam_sessions[0]?.pin_hash).toBeUndefined();
    expect(exportBody.data.data.exam_attempts[0]?.device_token_hash).toBeUndefined();

    const exportPostRes = await exportTenantDataPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/privacy/export-tenant-data",
        "POST",
        undefined,
        {
          cookie: cookieAdminA,
        }
      )
    );
    expect(exportPostRes.status).toBe(200);

    // Switch role to TEACHER -> privacy endpoints strictly require SCHOOL_ADMIN (403)
    await switchRole(cookieAdminA, "TEACHER");
    const teacherExportRes = await privacyExportGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/privacy/export", "GET", undefined, {
        cookie: cookieAdminA,
      })
    );
    expect(teacherExportRes.status).toBe(403);
    await switchRole(cookieAdminA, "SCHOOL_ADMIN");

    // 3. Deletion Request (wrong password -> 401; valid password -> 7-day DELETION_PENDING) & Cancellation
    const badPassDelRes = await deletionRequestPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/deletion-request",
        "POST",
        { password: "WrongPassword999!" },
        { cookie: cookieAdminA }
      )
    );
    expect(badPassDelRes.status).toBe(401);

    const delReqRes = await deletionRequestPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/deletion-request",
        "POST",
        { password: adminAPassword, reason: "Uji pembatalan jendela 7 hari" },
        { cookie: cookieAdminA }
      )
    );
    expect(delReqRes.status).toBe(200);
    const delReqBody = (await delReqRes.json()) as {
      data: {
        tenant_id: string;
        status: string;
        deletion_requested_at: string;
        deletion_scheduled_for: string;
        grace_window_days: number;
      };
    };
    expect(delReqBody.data.status).toBe("DELETION_PENDING");
    expect(delReqBody.data.grace_window_days).toBe(7);

    // Normal tenant endpoints reject DELETION_PENDING (403)
    const blockedMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: cookieAdminA,
      })
    );
    expect(blockedMeRes.status).toBe(403);

    // Admin A re-logs in while DELETION_PENDING and can inspect + cancel deletion
    const reloginRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailAdminA,
        password: adminAPassword,
      })
    );
    expect(reloginRes.status).toBe(200);
    const reloginCookie = extractSessionCookieHeader(reloginRes.headers.getSetCookie());

    const pendingStatusRes = await deletionRequestGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/deletion-request",
        "GET",
        undefined,
        { cookie: reloginCookie }
      )
    );
    expect(pendingStatusRes.status).toBe(200);
    const pendingStatusBody = (await pendingStatusRes.json()) as {
      data: { has_pending_deletion: boolean; pending_deletions: Array<{ tenant_id: string }> };
    };
    expect(pendingStatusBody.data.has_pending_deletion).toBe(true);
    expect(pendingStatusBody.data.pending_deletions[0]?.tenant_id).toBe(tenantAId);

    const cancelRes = await deletionRequestDelete(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/deletion-request",
        "DELETE",
        undefined,
        { cookie: reloginCookie }
      )
    );
    expect(cancelRes.status).toBe(200);
    expect(((await cancelRes.json()) as { data: { status: string } }).data.status).toBe("ACTIVE");

    // Restored session works again!
    const restoredMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: reloginCookie,
      })
    );
    expect(restoredMeRes.status).toBe(200);

    // Cancel when nothing pending returns 404
    const cancelAgainRes = await deletionCancelPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/privacy/deletion-cancel",
        "POST",
        {},
        { cookie: reloginCookie }
      )
    );
    expect(cancelAgainRes.status).toBe(404);

    // 4. Request deletion again via alias & execute Right to Erasure after 7 days
    const delReq2Res = await requestDeletionAliasPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/privacy/request-deletion",
        "POST",
        { password: adminAPassword, reason: "Penghapusan permanen UU PDP" },
        { cookie: cookieAdminA }
      )
    );
    expect(delReq2Res.status).toBe(200);

    // Refuses permanent deletion before 7-day grace window elapses
    await expect(executeTenantDeletion(tenantAId, { now: new Date() })).rejects.toThrow(
      /7 hari.*belum berakhir/
    );

    // Set up storage objects in BOTH Tenant A and Tenant B prefixes
    const mockBucket = new Map<string, Uint8Array>([
      [logoPathA, new Uint8Array([1, 2, 3])],
      [mediaPathA, new Uint8Array([4, 5, 6])],
      [`tenants/${tenantAId}/exports/archive.json`, new Uint8Array([7, 8])],
      [logoPathB, new Uint8Array([9, 10, 11])],
    ]);
    const mockStorageAdapter: StorageBucketAdapter = {
      async upload() {
        return { data: null, error: null };
      },
      async remove(paths) {
        for (const p of paths) {
          mockBucket.delete(p);
        }
        return { data: paths, error: null };
      },
      async createSignedUrl() {
        return { data: null, error: null };
      },
      async list(prefix = "") {
        const cleanPrefix = prefix.replace(/\/+$/, "");
        const childNames = new Map<string, string | null>();
        for (const fullPath of mockBucket.keys()) {
          if (!fullPath.startsWith(`${cleanPrefix}/`)) {
            continue;
          }
          const rest = fullPath.slice(cleanPrefix.length + 1);
          const slashIdx = rest.indexOf("/");
          if (slashIdx >= 0) {
            const folder = rest.slice(0, slashIdx);
            if (!childNames.has(folder)) {
              childNames.set(folder, null);
            }
          } else if (rest.length > 0) {
            childNames.set(rest, `id-${fullPath}`);
          }
        }
        return {
          data: Array.from(childNames.entries()).map(([name, id]) => ({ name, id })),
          error: null,
        };
      },
    };
    setStorageBucketAdapterForTests(mockStorageAdapter);

    // Execute due deletions at T + 8 days
    const after7Days = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const dueResult = await executeDueTenantDeletions(after7Days);
    expect(dueResult.executed.some((e) => e.deleted_tenant_id === tenantAId)).toBe(true);
    expect(dueResult.executed.some((e) => e.deleted_tenant_id === tenantBId)).toBe(false);

    // Storage verification: ALL Tenant A objects erased, Tenant B object 100% intact
    expect(
      Array.from(mockBucket.keys()).filter((k) => k.startsWith(`tenants/${tenantAId}/`))
    ).toHaveLength(0);
    expect(mockBucket.has(logoPathB)).toBe(true);

    // Database verification across ALL tables using migration handle
    const verifyHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const db = verifyHandle.db;
      // 0 rows for Tenant A everywhere (including append-only audit/ledger/proctor logs & M6 tables)
      expect(await db.select().from(tenants).where(eq(tenants.id, tenantAId))).toHaveLength(0);
      expect(
        await db.select().from(tenantMemberships).where(eq(tenantMemberships.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(academicYears).where(eq(academicYears.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(classrooms).where(eq(classrooms.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(subjects).where(eq(subjects.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(students).where(eq(students.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(tenantSubscriptions)
          .where(eq(tenantSubscriptions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(aiQuotaLedger).where(eq(aiQuotaLedger.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(tenantAuditLogs).where(eq(tenantAuditLogs.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(curriculumDocuments)
          .where(eq(curriculumDocuments.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(questionBanks).where(eq(questionBanks.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(questions).where(eq(questions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examEvents).where(eq(examEvents.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examSessions).where(eq(examSessions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(examSessionQuestions)
          .where(eq(examSessionQuestions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examAttempts).where(eq(examAttempts.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examAnswers).where(eq(examAnswers.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examProctorLogs).where(eq(examProctorLogs.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(examItemAnalyses).where(eq(examItemAnalyses.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(gradebookColumns).where(eq(gradebookColumns.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(gradebookEntries).where(eq(gradebookEntries.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(attendanceSessions)
          .where(eq(attendanceSessions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(attendanceRecords).where(eq(attendanceRecords.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(gameSessions).where(eq(gameSessions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(gameParticipants).where(eq(gameParticipants.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await db.select().from(gameResponses).where(eq(gameResponses.tenant_id, tenantAId))
      ).toHaveLength(0);

      // Exclusive Tenant A auth_users & auth_accounts purged; shared multi-tenant user preserved
      expect(await db.select().from(authUsers).where(eq(authUsers.id, adminAUserId))).toHaveLength(
        0
      );
      expect(
        await db.select().from(authUsers).where(eq(authUsers.id, exclusiveUserId))
      ).toHaveLength(0);
      expect(
        await db.select().from(authAccounts).where(eq(authAccounts.user_id, exclusiveUserId))
      ).toHaveLength(0);
      expect(await db.select().from(authUsers).where(eq(authUsers.id, sharedUserId))).toHaveLength(
        1
      );
      const sharedSessions = await db
        .select()
        .from(authSessions)
        .where(eq(authSessions.user_id, sharedUserId));
      expect(sharedSessions.every((s) => s.active_tenant_id !== tenantAId)).toBe(true);

      // Tenant B remains 100% intact across all tables
      expect(await db.select().from(tenants).where(eq(tenants.id, tenantBId))).toHaveLength(1);
      expect(
        await db.select().from(students).where(eq(students.tenant_id, tenantBId))
      ).toHaveLength(1);
      expect(
        await db.select().from(questionBanks).where(eq(questionBanks.tenant_id, tenantBId))
      ).toHaveLength(1);
      expect(
        await db
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.tenant_id, tenantBId))
      ).toHaveLength(1);
      expect(
        await db.select().from(tenantMemberships).where(eq(tenantMemberships.tenant_id, tenantBId))
      ).toHaveLength(2);
    } finally {
      await verifyHandle.close();
    }
  }, 60_000);
});
