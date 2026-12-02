import "./helpers/test-env";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import {
  DELETE as examEventDelete,
  GET as examEventGet,
  PATCH as examEventPatch,
} from "@/app/api/v1/exam-events/[id]/route";
import { POST as examEventsPost } from "@/app/api/v1/exam-events/route";
import {
  DELETE as examSessionDelete,
  GET as examSessionGet,
  PATCH as examSessionPatch,
} from "@/app/api/v1/exam-sessions/[id]/route";
import { POST as extraTimePost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/extra-time/route";
import { POST as unlockPost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/unlock/route";
import { GET as monitorGet } from "@/app/api/v1/exam-sessions/[id]/monitor/route";
import { POST as publishPost } from "@/app/api/v1/exam-sessions/[id]/publish/route";
import { POST as rotateTokenPost } from "@/app/api/v1/exam-sessions/[id]/rotate-token/route";
import { GET as examSessionsGet, POST as examSessionsPost } from "@/app/api/v1/exam-sessions/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { PATCH as questionPatch } from "@/app/api/v1/questions/[id]/route";
import { POST as studentExamJoinPost } from "@/app/api/v1/student/exam/join/route";
import { POST as studentExamSubmitPost } from "@/app/api/v1/student/exam/submit/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, withTenantContext } from "@/db";
import {
  examAnswers,
  examAttempts,
  examEvents,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
  students,
  tenants,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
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

describe("TEST-003 & TEST-002 M4A: Exam Engine FORCE RLS, Proctor Room Isolation, Immutable Logs, Snapshot Integrity & Right to Erasure (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let tenantAYearId = "";
  let adminACookie = "";
  let proctorACookie = "";
  let proctorAUserId = "";
  let classroomAId = "";
  let subjectAId = "";
  let studentAId = "";

  let tenantBId = "";
  let adminBCookie = "";
  let classroomBId = "";
  let subjectBId = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailAdminA = `m4-rls-admin-a-${runSuffix}@test.lokaajar.id`;
    const emailProctorA = `m4-rls-proc-a-${runSuffix}@test.lokaajar.id`;
    const emailAdminB = `m4-rls-admin-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailAdminA, emailProctorA, emailAdminB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M4 RLS Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin M4 Alpha",
        admin_email: emailAdminA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER", "PROCTOR"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string }; academic_year: { id: string } };
    };
    tenantAId = regABody.data.tenant.id;
    tenantAYearId = regABody.data.academic_year.id;
    createdTenantIds.push(tenantAId);
    adminACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const clsARes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        {
          academic_year_id: tenantAYearId,
          name: "VIII A",
          grade_level: "8",
          phase: "D",
        },
        { cookie: adminACookie }
      )
    );
    expect(clsARes.status).toBe(201);
    classroomAId = ((await clsARes.json()) as { data: { classroom: { id: string } } }).data
      .classroom.id;

    const subARes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "IPA Terpadu", default_kktp: 75 },
        { cookie: adminACookie }
      )
    );
    expect(subARes.status).toBe(201);
    subjectAId = ((await subARes.json()) as { data: { subject: { id: string } } }).data.subject.id;

    studentAId = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(students).values({
        id: studentAId,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        full_name: "Andi Alpha",
        student_number: `NIS-M4A-${runSuffix}`,
        gender: "L",
      });
    });

    const addProcRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Pengawas Ruang A",
          email: emailProctorA,
          password: "ProctorPassword!2026",
          roles: ["PROCTOR"],
        },
        { cookie: adminACookie }
      )
    );
    expect(addProcRes.status).toBe(201);
    proctorAUserId = ((await addProcRes.json()) as { data: { member: { user_id: string } } }).data
      .member.user_id;

    const signInProcRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailProctorA,
        password: "ProctorPassword!2026",
      })
    );
    expect(signInProcRes.status).toBe(200);
    proctorACookie = extractSessionCookieHeader(signInProcRes.headers.getSetCookie());

    // Register Tenant B
    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M4 RLS Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin M4 Beta",
        admin_email: emailAdminB,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as {
      data: { tenant: { id: string }; academic_year: { id: string } };
    };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    adminBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());

    const clsBRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        {
          academic_year_id: regBBody.data.academic_year.id,
          name: "VIII B",
          grade_level: "8",
          phase: "D",
        },
        { cookie: adminBCookie }
      )
    );
    expect(clsBRes.status).toBe(201);
    classroomBId = ((await clsBRes.json()) as { data: { classroom: { id: string } } }).data
      .classroom.id;

    const subBRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "MTK", name: "Matematika", default_kktp: 75 },
        { cookie: adminBCookie }
      )
    );
    expect(subBRes.status).toBe(201);
    subjectBId = ((await subBRes.json()) as { data: { subject: { id: string } } }).data.subject.id;
  }, 45_000);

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

  it("verifies ENABLE+FORCE RLS and hot composite indexes on all 6 Group E tables", async () => {
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const rlsRows = await migrationHandle.client<
        { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
      >`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_catalog.pg_class c
        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'lokaajar_test'
          AND c.relkind = 'r'
          AND c.relname IN (
            'exam_events',
            'exam_sessions',
            'exam_session_questions',
            'exam_attempts',
            'exam_answers',
            'exam_proctor_logs'
          )
        ORDER BY c.relname
      `;
      expect(rlsRows).toHaveLength(6);
      for (const row of rlsRows) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }

      const indexRows = await migrationHandle.client<{ indexname: string }[]>`
        SELECT indexname
        FROM pg_catalog.pg_indexes
        WHERE schemaname = 'lokaajar_test'
          AND indexname IN (
            'exam_sessions_session_code_uidx',
            'exam_attempts_tenant_session_status_idx',
            'exam_attempts_session_heartbeat_idx',
            'exam_answers_attempt_question_uidx'
          )
      `;
      expect(indexRows.map((r) => r.indexname).sort()).toEqual([
        "exam_answers_attempt_question_uidx",
        "exam_attempts_session_heartbeat_idx",
        "exam_attempts_tenant_session_status_idx",
        "exam_sessions_session_code_uidx",
      ]);
    } finally {
      await migrationHandle.close();
    }
  }, 30_000);

  it("enforces fail-closed RLS, cross-tenant isolation, proctor room isolation, immutable proctor logs, immutable snapshots & Right to Erasure", async () => {
    // 1. Create Exam Event, Question Bank & Question in Tenant A
    const eventARes = await examEventsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-events",
        "POST",
        {
          title: "PTS Ganjil Alpha",
          start_date: "2026-12-01",
          end_date: "2026-12-05",
          status: "ACTIVE",
        },
        { cookie: adminACookie }
      )
    );
    expect(eventARes.status).toBe(201);
    const eventAId = ((await eventARes.json()) as { data: { exam_event: { id: string } } }).data
      .exam_event.id;

    await switchRole(adminACookie, "TEACHER");

    const bankARes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectAId, title: "Bank Soal M4", grade_phase: "D" },
        { cookie: adminACookie }
      )
    );
    expect(bankARes.status).toBe(201);
    const bankAId = ((await bankARes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    const qRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankAId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Energi",
          difficulty_label: "EASY",
          weight: 10,
          stem_html: "<p>Versi Asli Sebelum Ujian</p>",
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>Joule</p>" },
              { key: "B", label_html: "<p>Watt</p>" },
              { key: "C", label_html: "<p>Newton</p>" },
              { key: "D", label_html: "<p>Pascal</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "A" },
        },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ bankId: bankAId }) }
    );
    expect(qRes.status).toBe(201);
    const questionId = ((await qRes.json()) as { data: { question: { id: string } } }).data.question
      .id;

    // Room A assigned to Proctor A
    const sessionARes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          exam_event_id: eventAId,
          classroom_id: classroomAId,
          subject_id: subjectAId,
          question_bank_id: bankAId,
          proctor_id: proctorAUserId,
          title: "PTS IPA Ruang A",
          room_label: "Ruang A",
          pin: "4821",
          duration_minutes: 45,
          show_score_to_student: true,
        },
        { cookie: adminACookie }
      )
    );
    expect(sessionARes.status).toBe(201);
    const sessionA = (
      (await sessionARes.json()) as {
        data: { exam_session: { id: string; session_code: string } };
      }
    ).data.exam_session;

    // Room B NOT assigned to Proctor A (proctor_id = null)
    const sessionBInARes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          exam_event_id: eventAId,
          classroom_id: classroomAId,
          subject_id: subjectAId,
          question_bank_id: bankAId,
          proctor_id: null,
          title: "PTS IPA Ruang B",
          room_label: "Ruang B",
          pin: "9911",
          duration_minutes: 45,
        },
        { cookie: adminACookie }
      )
    );
    expect(sessionBInARes.status).toBe(201);
    const sessionBInAId = (
      (await sessionBInARes.json()) as { data: { exam_session: { id: string } } }
    ).data.exam_session.id;

    // Publish Room A -> creates immutable snapshot & active_token
    const pubARes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}/publish`,
        "POST",
        {},
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: sessionA.id }) }
    );
    expect(pubARes.status).toBe(200);
    const pubABody = (await pubARes.json()) as {
      data: { exam_session: { active_token: string | null; session_code: string } };
    };
    const activeTokenA = pubABody.data.exam_session.active_token;
    expect(activeTokenA).toHaveLength(6);

    // Edit original question in Question Bank AFTER publish -> snapshot must remain unchanged!
    const editQRes = await questionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/questions/${questionId}`,
        "PATCH",
        {
          stem_html: "<p>Versi Diubah Setelah Publish</p>",
          answer_key_json: { type: "MCQ", correct_key: "D" },
        },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: questionId }) }
    );
    expect(editQRes.status).toBe(200);

    // Student joins Room A and sees original stem + original key ("A") is graded correct
    const joinRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubABody.data.exam_session.session_code,
        pin: "4821",
        active_token: activeTokenA!,
        student_id: studentAId,
      })
    );
    expect(joinRes.status).toBe(200);
    const joinBody = (await joinRes.json()) as {
      data: {
        attempt_id: string;
        questions: Array<{ session_question_id: string; stem_html: string }>;
      };
    };
    const attemptAId = joinBody.data.attempt_id;
    const snapQId = joinBody.data.questions[0]!.session_question_id;
    expect(joinBody.data.questions[0]?.stem_html).toBe("<p>Versi Asli Sebelum Ujian</p>");

    const studentCookie = extractSessionCookieHeader(joinRes.headers.getSetCookie());
    const submitRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: [
            {
              session_question_id: snapQId,
              client_seq: 1,
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: false,
            },
          ],
        },
        { cookie: studentCookie }
      )
    );
    expect(submitRes.status).toBe(200);
    const submitBody = (await submitRes.json()) as { data: { final_score_100: number | null } };
    expect(submitBody.data.final_score_100).toBe(100);

    // Generate proctor log via extra-time or monitor check; let's create a Room B session for Tenant B too
    // Create a second attempt in Room A to test extra-time log
    const studentA2Id = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(students).values({
        id: studentA2Id,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        full_name: "Budi Alpha",
        gender: "L",
      });
    });

    const join2Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubABody.data.exam_session.session_code,
        pin: "4821",
        active_token: activeTokenA!,
        student_id: studentA2Id,
      })
    );
    expect(join2Res.status).toBe(200);
    const attemptA2Id = ((await join2Res.json()) as { data: { attempt_id: string } }).data
      .attempt_id;

    // 2. Proctor Room Isolation (`TEST-002`, `SEC-001`):
    // Proctor A CAN access Room A (list, monitor, rotate-token, extra-time)
    const procListRes = await examSessionsGet(
      createJsonRequest("http://localhost:3000/api/v1/exam-sessions", "GET", undefined, {
        cookie: proctorACookie,
      })
    );
    expect(procListRes.status).toBe(200);
    const procListBody = (await procListRes.json()) as {
      data: { exam_sessions: Array<{ id: string }> };
    };
    expect(procListBody.data.exam_sessions.map((s) => s.id)).toEqual([sessionA.id]);

    const procMonitorARes = await monitorGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}/monitor`,
        "GET",
        undefined,
        { cookie: proctorACookie }
      ),
      { params: Promise.resolve({ id: sessionA.id }) }
    );
    expect(procMonitorARes.status).toBe(200);

    const procExtraTimeRes = await extraTimePost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}/attempts/${attemptA2Id}/extra-time`,
        "POST",
        { extra_time_seconds: 120, note: "Gangguan perangkat di awal sesi" },
        { cookie: proctorACookie }
      ),
      { params: Promise.resolve({ id: sessionA.id, attemptId: attemptA2Id }) }
    );
    expect(procExtraTimeRes.status).toBe(200);

    // Proctor A CANNOT access Room B in the SAME tenant (403 FORBIDDEN_ROLE)
    const procMonitorBRes = await monitorGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionBInAId}/monitor`,
        "GET",
        undefined,
        { cookie: proctorACookie }
      ),
      { params: Promise.resolve({ id: sessionBInAId }) }
    );
    expect(procMonitorBRes.status).toBe(403);
    expect(((await procMonitorBRes.json()) as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN_ROLE"
    );

    const procRotateBRes = await rotateTokenPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionBInAId}/rotate-token`,
        "POST",
        {},
        { cookie: proctorACookie }
      ),
      { params: Promise.resolve({ id: sessionBInAId }) }
    );
    expect(procRotateBRes.status).toBe(403);

    // Proctor A CANNOT publish/patch/delete sessions (403 FORBIDDEN_ROLE)
    const procPatchARes = await examSessionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}`,
        "PATCH",
        { title: "Diubah Pengawas" },
        { cookie: proctorACookie }
      ),
      { params: Promise.resolve({ id: sessionA.id }) }
    );
    expect(procPatchARes.status).toBe(403);

    // 3. Fail-closed RLS without tenant context returns 0 rows on all 6 Group E tables
    const runtimeDb = getDb();
    expect(await runtimeDb.select().from(examEvents)).toHaveLength(0);
    expect(await runtimeDb.select().from(examSessions)).toHaveLength(0);
    expect(await runtimeDb.select().from(examSessionQuestions)).toHaveLength(0);
    expect(await runtimeDb.select().from(examAttempts)).toHaveLength(0);
    expect(await runtimeDb.select().from(examAnswers)).toHaveLength(0);
    expect(await runtimeDb.select().from(examProctorLogs)).toHaveLength(0);

    // 4. Cross-Tenant Isolation: Tenant B Admin cannot view or mutate Tenant A's Group E records
    await switchRole(adminBCookie, "SCHOOL_ADMIN");
    const sessionInBRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomBId,
          subject_id: subjectBId,
          title: "Sesi Tenant B",
          pin: "5566",
          duration_minutes: 30,
        },
        { cookie: adminBCookie }
      )
    );
    expect(sessionInBRes.status).toBe(201);
    const sessionBId = ((await sessionInBRes.json()) as { data: { exam_session: { id: string } } })
      .data.exam_session.id;

    expect(
      (
        await examEventGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-events/${eventAId}`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: eventAId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await examEventPatch(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-events/${eventAId}`,
            "PATCH",
            { title: "Cross Tenant" },
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: eventAId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await examEventDelete(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-events/${eventAId}`,
            "DELETE",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: eventAId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await examSessionGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: sessionA.id }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await monitorGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}/monitor`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: sessionA.id }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await unlockPost(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}/attempts/${attemptAId}/unlock`,
            "POST",
            {},
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: sessionA.id, attemptId: attemptAId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await examSessionDelete(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${sessionA.id}`,
            "DELETE",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: sessionA.id }) }
        )
      ).status
    ).toBe(404);

    // 5. Append-only immutability on exam_proctor_logs (runtime AND migration role)
    await expect(
      withTenantContext(tenantAId, async (tx) =>
        tx
          .update(examProctorLogs)
          .set({ note: "TAMPERED" })
          .where(eq(examProctorLogs.tenant_id, tenantAId))
      )
    ).rejects.toThrow();

    await expect(
      withTenantContext(tenantAId, async (tx) =>
        tx.delete(examProctorLogs).where(eq(examProctorLogs.tenant_id, tenantAId))
      )
    ).rejects.toThrow();

    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      await expectPgRejection(
        migrationHandle.db
          .update(examProctorLogs)
          .set({ note: "OWNER_TAMPER" })
          .where(eq(examProctorLogs.tenant_id, tenantAId)),
        /append-only/
      );

      await expectPgRejection(
        migrationHandle.db.delete(examProctorLogs).where(eq(examProctorLogs.tenant_id, tenantAId)),
        /append-only/
      );
    } finally {
      await migrationHandle.close();
    }

    // 6. Right to Erasure: deleting Tenant A cascades cleanly across all 6 Group E tables while Tenant B remains intact
    await withTenantContext(tenantAId, async (tx) => {
      const deleted = await tx
        .delete(tenants)
        .where(eq(tenants.id, tenantAId))
        .returning({ id: tenants.id });
      expect(deleted).toHaveLength(1);
    });

    const verifyHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      expect(
        await verifyHandle.db.select().from(examEvents).where(eq(examEvents.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(examSessions)
          .where(eq(examSessions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(examSessionQuestions)
          .where(eq(examSessionQuestions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(examAttempts)
          .where(eq(examAttempts.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db.select().from(examAnswers).where(eq(examAnswers.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(examProctorLogs)
          .where(eq(examProctorLogs.tenant_id, tenantAId))
      ).toHaveLength(0);

      // Tenant B remains intact
      expect(
        await verifyHandle.db
          .select()
          .from(examSessions)
          .where(and(eq(examSessions.id, sessionBId), eq(examSessions.tenant_id, tenantBId)))
      ).toHaveLength(1);
    } finally {
      await verifyHandle.close();
    }
  }, 60_000);
});
