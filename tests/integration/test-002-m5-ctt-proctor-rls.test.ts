import "./helpers/test-env";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import { POST as examEventsPost } from "@/app/api/v1/exam-events/route";
import {
  GET as analysisGet,
  POST as analysisPost,
} from "@/app/api/v1/exam-sessions/[id]/analysis/route";
import {
  GET as essaysGet,
  PATCH as essaysPatch,
} from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/essays/route";
import { POST as extraTimePost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/extra-time/route";
import { POST as forceSubmitPost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/force-submit/route";
import { POST as resetDevicePost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/reset-device/route";
import { POST as unlockPost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/unlock/route";
import { GET as monitorGet } from "@/app/api/v1/exam-sessions/[id]/monitor/route";
import { GET as printGet } from "@/app/api/v1/exam-sessions/[id]/print/route";
import { POST as publishPost } from "@/app/api/v1/exam-sessions/[id]/publish/route";
import { GET as resultsGet } from "@/app/api/v1/exam-sessions/[id]/results/route";
import { POST as rotateTokenPost } from "@/app/api/v1/exam-sessions/[id]/rotate-token/route";
import { GET as examSessionGet } from "@/app/api/v1/exam-sessions/[id]/route";
import { GET as examSessionsGet, POST as examSessionsPost } from "@/app/api/v1/exam-sessions/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as studentExamJoinPost } from "@/app/api/v1/student/exam/join/route";
import { POST as studentExamSubmitPost } from "@/app/api/v1/student/exam/submit/route";
import { POST as studentExamSyncPost } from "@/app/api/v1/student/exam/sync/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, withTenantContext } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  examItemAnalyses,
  gradebookColumns,
  gradebookEntries,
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

describe("TEST-002 & TEST-003 M5A Integration: CTT Grading/Analysis, Strict PTS/PAS Proctor Room Isolation & M5 FORCE RLS (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let tenantAYearId = "";
  let adminACookie = "";
  let adminAUserId = "";
  let proctorACookie = "";
  let proctorAUserId = "";
  let proctorBCookie = "";
  let proctorBUserId = "";
  let classroomA1Id = "";
  let classroomA2Id = "";
  let subjectAId = "";
  let studentA1Id = "";
  let studentA2Id = "";
  let studentB1Id = "";

  let tenantBId = "";
  let tenantBYearId = "";
  let adminBCookie = "";
  let classroomBId = "";
  let subjectBId = "";
  let studentTenantBId = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailAdminA = `m5-admin-a-${runSuffix}@test.lokaajar.id`;
    const emailProcA = `m5-proc-a-${runSuffix}@test.lokaajar.id`;
    const emailProcB = `m5-proc-b-${runSuffix}@test.lokaajar.id`;
    const emailAdminB = `m5-admin-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailAdminA, emailProcA, emailProcB, emailAdminB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M5 Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        npsn: "20265501",
        admin_name: "Admin & Guru M5",
        admin_email: emailAdminA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER", "PROCTOR"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: {
        tenant: { id: string };
        academic_year: { id: string };
        user: { id: string };
      };
    };
    tenantAId = regABody.data.tenant.id;
    tenantAYearId = regABody.data.academic_year.id;
    adminAUserId = regABody.data.user.id;
    createdTenantIds.push(tenantAId);
    adminACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const clsA1Res = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { academic_year_id: tenantAYearId, name: "IX A", grade_level: "9", phase: "D" },
        { cookie: adminACookie }
      )
    );
    expect(clsA1Res.status).toBe(201);
    classroomA1Id = ((await clsA1Res.json()) as { data: { classroom: { id: string } } }).data
      .classroom.id;

    const clsA2Res = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { academic_year_id: tenantAYearId, name: "IX B", grade_level: "9", phase: "D" },
        { cookie: adminACookie }
      )
    );
    expect(clsA2Res.status).toBe(201);
    classroomA2Id = ((await clsA2Res.json()) as { data: { classroom: { id: string } } }).data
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

    studentA1Id = generateUuidV7();
    studentA2Id = generateUuidV7();
    studentB1Id = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(students).values([
        {
          id: studentA1Id,
          tenant_id: tenantAId,
          classroom_id: classroomA1Id,
          full_name: "Siswa Ruang A Satu",
          student_number: `NIS-M5-A1-${runSuffix}`,
          gender: "L",
        },
        {
          id: studentA2Id,
          tenant_id: tenantAId,
          classroom_id: classroomA1Id,
          full_name: "Siswa Ruang A Dua",
          student_number: `NIS-M5-A2-${runSuffix}`,
          gender: "P",
        },
        {
          id: studentB1Id,
          tenant_id: tenantAId,
          classroom_id: classroomA2Id,
          full_name: "Siswa Ruang B Satu",
          student_number: `NIS-M5-B1-${runSuffix}`,
          gender: "L",
        },
      ]);
    });

    // Add Proctor A & Proctor B
    const addProcARes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Pengawas Ruang A",
          email: emailProcA,
          password: "ProctorPassword!2026",
          roles: ["PROCTOR"],
          nip_or_id: "19900101001",
        },
        { cookie: adminACookie }
      )
    );
    expect(addProcARes.status).toBe(201);
    proctorAUserId = ((await addProcARes.json()) as { data: { member: { user_id: string } } }).data
      .member.user_id;

    const addProcBRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Pengawas Ruang B",
          email: emailProcB,
          password: "ProctorPassword!2026",
          roles: ["PROCTOR"],
          nip_or_id: "19900101002",
        },
        { cookie: adminACookie }
      )
    );
    expect(addProcBRes.status).toBe(201);
    proctorBUserId = ((await addProcBRes.json()) as { data: { member: { user_id: string } } }).data
      .member.user_id;

    const signProcARes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailProcA,
        password: "ProctorPassword!2026",
      })
    );
    expect(signProcARes.status).toBe(200);
    proctorACookie = extractSessionCookieHeader(signProcARes.headers.getSetCookie());

    const signProcBRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailProcB,
        password: "ProctorPassword!2026",
      })
    );
    expect(signProcBRes.status).toBe(200);
    proctorBCookie = extractSessionCookieHeader(signProcBRes.headers.getSetCookie());

    // Register Tenant B
    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M5 Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Beta",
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
    tenantBYearId = regBBody.data.academic_year.id;
    createdTenantIds.push(tenantBId);
    adminBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());

    const clsBRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { academic_year_id: tenantBYearId, name: "IX Beta", grade_level: "9", phase: "D" },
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

    studentTenantBId = generateUuidV7();
    await withTenantContext(tenantBId, async (tx) => {
      await tx.insert(students).values({
        id: studentTenantBId,
        tenant_id: tenantBId,
        classroom_id: classroomBId,
        full_name: "Siswa Tenant Beta",
        gender: "P",
      });
    });
  }, 60_000);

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

  it("verifies ENABLE+FORCE RLS and composite indexes on all 5 M5 tables in lokaajar_test", async () => {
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
            'exam_item_analyses',
            'gradebook_columns',
            'gradebook_entries',
            'attendance_sessions',
            'attendance_records'
          )
        ORDER BY c.relname
      `;
      expect(rlsRows).toHaveLength(5);
      for (const row of rlsRows) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }

      const indexRows = await migrationHandle.client<{ indexname: string }[]>`
        SELECT indexname
        FROM pg_catalog.pg_indexes
        WHERE schemaname = 'lokaajar_test'
          AND indexname IN (
            'exam_item_analyses_session_uidx',
            'exam_item_analyses_tenant_session_idx',
            'gradebook_columns_tenant_scope_idx',
            'gradebook_entries_column_student_uidx',
            'attendance_sessions_tenant_classroom_date_idx',
            'attendance_records_session_student_uidx'
          )
      `;
      expect(indexRows.map((r) => r.indexname).sort()).toEqual([
        "attendance_records_session_student_uidx",
        "attendance_sessions_tenant_classroom_date_idx",
        "exam_item_analyses_session_uidx",
        "exam_item_analyses_tenant_session_idx",
        "gradebook_columns_tenant_scope_idx",
        "gradebook_entries_column_student_uidx",
      ]);
    } finally {
      await migrationHandle.close();
    }
  }, 30_000);

  it("executes M5A end-to-end flow: auto-grading, manual essay grading, deterministic CTT analysis, strict PTS/PAS proctor room isolation & M5 RLS/erasure", async () => {
    // 1. Create PTS Event & Question Bank (all 4 types: MCQ, SHORT_ANSWER, MATCHING, ESSAY)
    const evRes = await examEventsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-events",
        "POST",
        {
          title: "PTS Ganjil 2026/2027",
          start_date: "2026-12-01",
          end_date: "2026-12-06",
          status: "ACTIVE",
        },
        { cookie: adminACookie }
      )
    );
    expect(evRes.status).toBe(201);
    const examEventId = ((await evRes.json()) as { data: { exam_event: { id: string } } }).data
      .exam_event.id;

    await switchRole(adminACookie, "TEACHER");

    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectAId, title: "Bank Soal M5 PTS", grade_phase: "D" },
        { cookie: adminACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    const addQuestion = async (payload: unknown) => {
      const r = await questionsPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
          "POST",
          payload,
          { cookie: adminACookie }
        ),
        { params: Promise.resolve({ bankId }) }
      );
      expect(r.status).toBe(201);
    };

    await addQuestion({
      question_type: "MCQ",
      topic_tag: "Listrik Dinamis",
      difficulty_label: "EASY",
      weight: 2,
      stem_html: "<p>Satuan arus listrik adalah?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Volt</p>" },
          { key: "B", label_html: "<p>Ampere</p>" },
          { key: "C", label_html: "<p>Ohm</p>" },
          { key: "D", label_html: "<p>Watt</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
    });

    await addQuestion({
      question_type: "SHORT_ANSWER",
      topic_tag: "Fotosintesis",
      difficulty_label: "MEDIUM",
      weight: 3,
      stem_html: "<p>Gas hasil fotosintesis?</p>",
      options_json: { type: "SHORT_ANSWER", case_sensitive: false },
      answer_key_json: {
        type: "SHORT_ANSWER",
        accepted_answers: ["Oksigen", "O2"],
        case_sensitive: false,
      },
    });

    await addQuestion({
      question_type: "MATCHING",
      topic_tag: "Sistem Organ",
      difficulty_label: "MEDIUM",
      weight: 5,
      stem_html: "<p>Jodohkan alat dan fungsinya.</p>",
      options_json: {
        type: "MATCHING",
        pairs: [
          {
            pair_id: "p1",
            premise_html: "<p>Amperemeter</p>",
            response_html: "<p>Mengukur arus</p>",
          },
          {
            pair_id: "p2",
            premise_html: "<p>Voltmeter</p>",
            response_html: "<p>Mengukur tegangan</p>",
          },
        ],
      },
      answer_key_json: {
        type: "MATCHING",
        correct_pairs: [
          {
            pair_id: "p1",
            premise_html: "<p>Amperemeter</p>",
            response_html: "<p>Mengukur arus</p>",
          },
          {
            pair_id: "p2",
            premise_html: "<p>Voltmeter</p>",
            response_html: "<p>Mengukur tegangan</p>",
          },
        ],
      },
    });

    await addQuestion({
      question_type: "ESSAY",
      topic_tag: "Energi Terbarukan",
      difficulty_label: "HARD",
      weight: 10,
      stem_html: "<p>Jelaskan keunggulan panel surya di daerah tropis.</p>",
      options_json: { type: "ESSAY", max_words: 200 },
      answer_key_json: {
        type: "ESSAY",
        sample_answer: "Intensitas matahari tinggi sepanjang tahun.",
      },
      rubric_text: "Skor 0-10 sesuai kelengkapan alasan ilmiah.",
    });

    // 2. Create Room A (assigned to Proctor A) & Room B (assigned to Proctor B)
    const createRoomARes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          exam_event_id: examEventId,
          classroom_id: classroomA1Id,
          subject_id: subjectAId,
          question_bank_id: bankId,
          proctor_id: proctorAUserId,
          title: "PTS IPA Ruang A",
          room_label: "Ruang A",
          pin: "4821",
          duration_minutes: 60,
          kktp_threshold: 75,
        },
        { cookie: adminACookie }
      )
    );
    expect(createRoomARes.status).toBe(201);
    const roomASessionId = (
      (await createRoomARes.json()) as { data: { exam_session: { id: string } } }
    ).data.exam_session.id;

    const createRoomBRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          exam_event_id: examEventId,
          classroom_id: classroomA2Id,
          subject_id: subjectAId,
          question_bank_id: bankId,
          proctor_id: proctorBUserId,
          title: "PTS IPA Ruang B",
          room_label: "Ruang B",
          pin: "7788",
          duration_minutes: 60,
          kktp_threshold: 75,
        },
        { cookie: adminACookie }
      )
    );
    expect(createRoomBRes.status).toBe(201);
    const roomBSessionId = (
      (await createRoomBRes.json()) as { data: { exam_session: { id: string } } }
    ).data.exam_session.id;

    const pubARes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/publish`,
        "POST",
        {},
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId }) }
    );
    expect(pubARes.status).toBe(200);
    const pubAData = (
      (await pubARes.json()) as {
        data: { exam_session: { session_code: string; active_token: string } };
      }
    ).data.exam_session;

    const pubBRes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/publish`,
        "POST",
        {},
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomBSessionId }) }
    );
    expect(pubBRes.status).toBe(200);
    const pubBData = (
      (await pubBRes.json()) as {
        data: { exam_session: { session_code: string; active_token: string } };
      }
    ).data.exam_session;

    // 3. Students join Room A (2 students) and Room B (1 student)
    const joinA1Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubAData.session_code,
        pin: "4821",
        active_token: pubAData.active_token,
        student_id: studentA1Id,
      })
    );
    expect(joinA1Res.status).toBe(200);
    const joinA1Body = (await joinA1Res.json()) as {
      data: {
        attempt_id: string;
        questions: Array<{ session_question_id: string; question_type: string; options: unknown }>;
      };
    };
    const attemptA1Id = joinA1Body.data.attempt_id;
    const cookieA1 = extractSessionCookieHeader(joinA1Res.headers.getSetCookie());

    const joinA2Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubAData.session_code,
        pin: "4821",
        active_token: pubAData.active_token,
        student_id: studentA2Id,
      })
    );
    expect(joinA2Res.status).toBe(200);
    const joinA2Body = (await joinA2Res.json()) as {
      data: {
        attempt_id: string;
        questions: Array<{ session_question_id: string; question_type: string }>;
      };
    };
    const attemptA2Id = joinA2Body.data.attempt_id;
    const cookieA2 = extractSessionCookieHeader(joinA2Res.headers.getSetCookie());

    const joinB1Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubBData.session_code,
        pin: "7788",
        active_token: pubBData.active_token,
        student_id: studentB1Id,
      })
    );
    expect(joinB1Res.status).toBe(200);
    const attemptB1Id = ((await joinB1Res.json()) as { data: { attempt_id: string } }).data
      .attempt_id;
    const cookieB1 = extractSessionCookieHeader(joinB1Res.headers.getSetCookie());

    // Trigger 3-strike LOCK on Student A1 in Room A and on Student B1 in Room B
    const lockA1Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [],
          proctor_events: [
            { client_event_id: "lock-1", event_type: "PAGE_EXIT", duration_seconds: 3 },
            { client_event_id: "lock-2", event_type: "PAGE_EXIT", duration_seconds: 3 },
            { client_event_id: "lock-3", event_type: "PAGE_EXIT", duration_seconds: 3 },
          ],
        },
        { cookie: cookieA1 }
      )
    );
    expect(lockA1Res.status).toBe(200);
    expect(
      ((await lockA1Res.json()) as { data: { attempt_status: string } }).data.attempt_status
    ).toBe("LOCKED");

    const lockB1Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [],
          proctor_events: [
            { client_event_id: "b-lock-1", event_type: "PAGE_EXIT", duration_seconds: 2 },
            { client_event_id: "b-lock-2", event_type: "PAGE_EXIT", duration_seconds: 2 },
            { client_event_id: "b-lock-3", event_type: "PAGE_EXIT", duration_seconds: 2 },
          ],
        },
        { cookie: cookieB1 }
      )
    );
    expect(lockB1Res.status).toBe(200);
    expect(
      ((await lockB1Res.json()) as { data: { attempt_status: string } }).data.attempt_status
    ).toBe("LOCKED");

    // 4. STRICT PTS/PAS PROCTOR ROOM ISOLATION (`FR-013`, `SEC-001`, `TEST-002`):
    // Proctor A sees ONLY Room A in list
    const listProcARes = await examSessionsGet(
      createJsonRequest("http://localhost:3000/api/v1/exam-sessions", "GET", undefined, {
        cookie: proctorACookie,
      })
    );
    expect(listProcARes.status).toBe(200);
    const listProcABody = (await listProcARes.json()) as {
      data: { exam_sessions: Array<{ id: string }> };
    };
    expect(listProcABody.data.exam_sessions.map((s) => s.id)).toEqual([roomASessionId]);

    // Proctor A CAN view, monitor, unlock, add extra-time, and print Berita Acara/Attendance/Cards for Room A
    expect(
      (
        await examSessionGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}`,
            "GET",
            undefined,
            { cookie: proctorACookie }
          ),
          { params: Promise.resolve({ id: roomASessionId }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await monitorGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/monitor`,
            "GET",
            undefined,
            { cookie: proctorACookie }
          ),
          { params: Promise.resolve({ id: roomASessionId }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await unlockPost(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/unlock`,
            "POST",
            { note: "Dibuka pengawas Ruang A" },
            { cookie: proctorACookie }
          ),
          { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await extraTimePost(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/extra-time`,
            "POST",
            { extra_time_seconds: 120, note: "Kendala jaringan Ruang A" },
            { cookie: proctorACookie }
          ),
          { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
        )
      ).status
    ).toBe(200);

    for (const docType of ["minutes_berita_acara", "attendance_sheet", "participant_cards"]) {
      const printRes = await printGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/print?doc=${docType}`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId }) }
      );
      expect(printRes.status).toBe(200);
      expect(printRes.headers.get("content-type")).toBe("application/pdf");
      const pdfBytes = Buffer.from(await printRes.arrayBuffer());
      expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      expect(pdfBytes.subarray(-16).toString("ascii").trim()).toContain("%%EOF");
    }

    // Proctor A MUST receive 403 FORBIDDEN_ROLE on ALL Room B operations!
    const expect403 = async (resPromise: Promise<Response>) => {
      const res = await resPromise;
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("FORBIDDEN_ROLE");
    };

    await expect403(
      examSessionGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId }) }
      )
    );

    await expect403(
      monitorGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/monitor`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId }) }
      )
    );

    await expect403(
      unlockPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/attempts/${attemptB1Id}/unlock`,
          "POST",
          { note: "Unauthorized room B" },
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId, attemptId: attemptB1Id }) }
      )
    );

    await expect403(
      extraTimePost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/attempts/${attemptB1Id}/extra-time`,
          "POST",
          { extra_time_seconds: 60, note: "Unauthorized room B" },
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId, attemptId: attemptB1Id }) }
      )
    );

    await expect403(
      forceSubmitPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/attempts/${attemptB1Id}/force-submit`,
          "POST",
          {},
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId, attemptId: attemptB1Id }) }
      )
    );

    await expect403(
      resetDevicePost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/attempts/${attemptB1Id}/reset-device`,
          "POST",
          {},
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId, attemptId: attemptB1Id }) }
      )
    );

    await expect403(
      rotateTokenPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/rotate-token`,
          "POST",
          {},
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId }) }
      )
    );

    await expect403(
      printGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/print?doc=minutes_berita_acara`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomBSessionId }) }
      )
    );

    // Proctor B CAN print Room B Berita Acara (200) and gets 403 on Room A
    expect(
      (
        await printGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomBSessionId}/print?doc=minutes_berita_acara`,
            "GET",
            undefined,
            { cookie: proctorBCookie }
          ),
          { params: Promise.resolve({ id: roomBSessionId }) }
        )
      ).status
    ).toBe(200);

    await expect403(
      printGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/print?doc=minutes_berita_acara`,
          "GET",
          undefined,
          { cookie: proctorBCookie }
        ),
        { params: Promise.resolve({ id: roomASessionId }) }
      )
    );

    // Proctor A gets 403 on Teacher/Admin results, essay grading, and CTT analysis even for Room A
    await expect403(
      resultsGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/results`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId }) }
      )
    );
    await expect403(
      essaysGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
      )
    );
    await expect403(
      analysisGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/analysis`,
          "GET",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId }) }
      )
    );
    await expect403(
      analysisPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/analysis`,
          "POST",
          undefined,
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId }) }
      )
    );
    await expect403(
      essaysPatch(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
          "PATCH",
          { scores: [{ session_question_id: generateUuidV7(), score_awarded: 5 }] },
          { cookie: proctorACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
      )
    );

    // 5. Students submit Room A (Student A1 all objective right + essay; Student A2 wrong MCQ + blank essay)
    const qMcq = joinA1Body.data.questions.find((q) => q.question_type === "MCQ")!;
    const qShort = joinA1Body.data.questions.find((q) => q.question_type === "SHORT_ANSWER")!;
    const qMatch = joinA1Body.data.questions.find((q) => q.question_type === "MATCHING")!;
    const qEssay = joinA1Body.data.questions.find((q) => q.question_type === "ESSAY")!;

    const matchOpts = qMatch.options as {
      responses: Array<{ response_key: string; response_html: string }>;
    };
    const rArus = matchOpts.responses.find((r) => r.response_html.includes("Mengukur arus"))!;
    const rTegangan = matchOpts.responses.find((r) =>
      r.response_html.includes("Mengukur tegangan")
    )!;

    const subA1Res = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: [
            {
              session_question_id: qMcq.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
            {
              session_question_id: qShort.session_question_id,
              client_seq: 1,
              answer_payload: { text: "  OKSIGEN  " }, // case-insensitive variant check
              is_flagged_unsure: false,
            },
            {
              session_question_id: qMatch.session_question_id,
              client_seq: 1,
              answer_payload: {
                pairs: [
                  { pair_id: "p1", response_key: rArus.response_key },
                  { pair_id: "p2", response_key: rTegangan.response_key },
                ],
              },
              is_flagged_unsure: false,
            },
            {
              session_question_id: qEssay.session_question_id,
              client_seq: 1,
              answer_payload: { text: "Matahari bersinar sepanjang tahun di wilayah tropis." },
              is_flagged_unsure: false,
            },
          ],
        },
        { cookie: cookieA1 }
      )
    );
    expect(subA1Res.status).toBe(200);
    const subA1Body = (await subA1Res.json()) as {
      data: { essay_review_status: string; final_score_100: number | null };
    };
    expect(subA1Body.data.essay_review_status).toBe("PENDING");
    expect(subA1Body.data.final_score_100).toBeNull();

    // Student A2 submits wrong MCQ & blank essay
    const q2Mcq = joinA2Body.data.questions.find((q) => q.question_type === "MCQ")!;
    const subA2Res = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: [
            {
              session_question_id: q2Mcq.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: false,
            },
          ],
        },
        { cookie: cookieA2 }
      )
    );
    expect(subA2Res.status).toBe(200);

    // 6. Teacher views Results Summary, Essays, grades manual Essay (recalculates final_score_100 + KKTP + CTT)
    const resultsRes = await resultsGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/results`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId }) }
    );
    expect(resultsRes.status).toBe(200);
    const resultsBody = (await resultsRes.json()) as {
      data: {
        summary: { submitted_count: number; pending_essay_count: number };
        results: Array<{
          student_id: string;
          auto_score: number | null;
          final_score_100: number | null;
          kktp_status: string;
        }>;
      };
    };
    expect(resultsBody.data.summary.submitted_count).toBe(2);
    expect(resultsBody.data.summary.pending_essay_count).toBe(2);
    const rA1Before = resultsBody.data.results.find((r) => r.student_id === studentA1Id)!;
    expect(rA1Before.auto_score).toBe(10);
    expect(rA1Before.final_score_100).toBeNull();
    expect(rA1Before.kktp_status).toBe("PENDING_ESSAY");

    const essaysGetRes = await essaysGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
    );
    expect(essaysGetRes.status).toBe(200);
    const essaysBody = (await essaysGetRes.json()) as {
      data: { essays: Array<{ session_question_id: string; rubric_text: string; weight: number }> };
    };
    expect(essaysBody.data.essays).toHaveLength(1);
    expect(essaysBody.data.essays[0]?.rubric_text).toBe(
      "Skor 0-10 sesuai kelengkapan alasan ilmiah."
    );

    // Reject out-of-range essay score (> weight 10) and non-essay question
    const badEssayScoreRes = await essaysPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
        "PATCH",
        { scores: [{ session_question_id: qEssay.session_question_id, score_awarded: 11 }] },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
    );
    expect(badEssayScoreRes.status).toBe(400);

    const nonEssayScoreRes = await essaysPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
        "PATCH",
        { scores: [{ session_question_id: qMcq.session_question_id, score_awarded: 1 }] },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
    );
    expect(nonEssayScoreRes.status).toBe(400);

    // Grade Student A1 essay = 8 -> total = 18 / 20 -> final_score_100 = 90 (TUNTAS)
    const gradeA1Res = await essaysPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
        "PATCH",
        { scores: [{ session_question_id: qEssay.session_question_id, score_awarded: 8 }] },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
    );
    expect(gradeA1Res.status).toBe(200);
    const gradeA1Body = (await gradeA1Res.json()) as {
      data: {
        attempt: {
          auto_score: number;
          manual_essay_score: number;
          final_score_100: number;
          essay_review_status: string;
          kktp_status: string;
        };
      };
    };
    expect(gradeA1Body.data.attempt.auto_score).toBe(10);
    expect(gradeA1Body.data.attempt.manual_essay_score).toBe(8);
    expect(gradeA1Body.data.attempt.final_score_100).toBe(90);
    expect(gradeA1Body.data.attempt.essay_review_status).toBe("COMPLETED");
    expect(gradeA1Body.data.attempt.kktp_status).toBe("TUNTAS");

    // Grade Student A2 blank essay = 4 -> total = 4 / 20 -> final_score_100 = 20 (REMEDIAL)
    const gradeA2Res = await essaysPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA2Id}/essays`,
        "PATCH",
        { scores: [{ session_question_id: qEssay.session_question_id, score_awarded: 4 }] },
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA2Id }) }
    );
    expect(gradeA2Res.status).toBe(200);
    const gradeA2Body = (await gradeA2Res.json()) as {
      data: { attempt: { final_score_100: number; kktp_status: string } };
    };
    expect(gradeA2Body.data.attempt.final_score_100).toBe(20);
    expect(gradeA2Body.data.attempt.kktp_status).toBe("REMEDIAL");

    // Verify SCHOOL_ADMIN can read results/analysis/print (200) but cannot grade essays directly (403 FORBIDDEN_ROLE)
    await switchRole(adminACookie, "SCHOOL_ADMIN");
    await expect403(
      essaysPatch(
        createJsonRequest(
          `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/attempts/${attemptA1Id}/essays`,
          "PATCH",
          { scores: [{ session_question_id: qEssay.session_question_id, score_awarded: 9 }] },
          { cookie: adminACookie }
        ),
        { params: Promise.resolve({ id: roomASessionId, attemptId: attemptA1Id }) }
      )
    );
    await switchRole(adminACookie, "TEACHER");

    // POST /analysis & GET /analysis return deterministic CTT + KKTP topic breakdown
    const postAnalysisRes = await analysisPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/analysis`,
        "POST",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId }) }
    );
    expect(postAnalysisRes.status).toBe(200);

    const getAnalysisRes = await analysisGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/analysis`,
        "GET",
        undefined,
        { cookie: adminACookie }
      ),
      { params: Promise.resolve({ id: roomASessionId }) }
    );
    expect(getAnalysisRes.status).toBe(200);
    const analysisBody = (await getAnalysisRes.json()) as {
      data: {
        analysis: {
          sample_size_n: number;
          small_sample_warning: boolean;
          mean_score: number;
          highest_score: number;
          lowest_score: number;
          pass_rate_pct: number;
          reliability_method: string;
          items_metrics: Array<{ question_type: string; difficulty_p: number }>;
          topic_mastery: {
            tuntas_students: Array<{ student_id: string; full_name: string }>;
            remedial_students: Array<{
              student_id: string;
              full_name: string;
              unmastered_topics: string[];
            }>;
          };
        };
      };
    };
    expect(analysisBody.data.analysis.sample_size_n).toBe(2);
    expect(analysisBody.data.analysis.small_sample_warning).toBe(true);
    expect(analysisBody.data.analysis.mean_score).toBe(55);
    expect(analysisBody.data.analysis.highest_score).toBe(90);
    expect(analysisBody.data.analysis.lowest_score).toBe(20);
    expect(analysisBody.data.analysis.pass_rate_pct).toBe(50);
    expect(analysisBody.data.analysis.reliability_method).toBe("CRONBACH_ALPHA");
    expect(analysisBody.data.analysis.items_metrics).toHaveLength(4);
    expect(
      analysisBody.data.analysis.topic_mastery.tuntas_students.map((s) => s.student_id)
    ).toEqual([studentA1Id]);
    const remA2 = analysisBody.data.analysis.topic_mastery.remedial_students[0]!;
    expect(remA2.student_id).toBe(studentA2Id);
    expect(remA2.unmastered_topics).toEqual([
      "Listrik Dinamis",
      "Fotosintesis",
      "Sistem Organ",
      "Energi Terbarukan",
    ]);

    // 7. M5 Tables RLS Isolation (`TEST-003`):
    // Insert Tenant A and Tenant B rows in gradebook_columns, gradebook_entries, attendance_sessions, attendance_records
    const colAId = generateUuidV7();
    const attSessAId = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(gradebookColumns).values({
        id: colAId,
        tenant_id: tenantAId,
        classroom_id: classroomA1Id,
        subject_id: subjectAId,
        academic_year_id: tenantAYearId,
        semester: 1,
        category: "SUMATIF",
        title: "PTS IPA",
        weight: "1.00",
        source_exam_session_id: roomASessionId,
      });
      await tx.insert(gradebookEntries).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        column_id: colAId,
        student_id: studentA1Id,
        score: "90.00",
      });
      await tx.insert(attendanceSessions).values({
        id: attSessAId,
        tenant_id: tenantAId,
        classroom_id: classroomA1Id,
        subject_id: subjectAId,
        teacher_id: adminAUserId,
        session_date: "2026-12-01",
        topic_note: "Pertemuan 1",
      });
      await tx.insert(attendanceRecords).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        attendance_session_id: attSessAId,
        student_id: studentA1Id,
        status: "HADIR",
      });
    });

    const colBId = generateUuidV7();
    await withTenantContext(tenantBId, async (tx) => {
      await tx.insert(gradebookColumns).values({
        id: colBId,
        tenant_id: tenantBId,
        classroom_id: classroomBId,
        subject_id: subjectBId,
        academic_year_id: tenantBYearId,
        semester: 1,
        category: "HARIAN",
        title: "UH Matematika Beta",
        weight: "1.00",
      });
      await tx.insert(gradebookEntries).values({
        id: generateUuidV7(),
        tenant_id: tenantBId,
        column_id: colBId,
        student_id: studentTenantBId,
        score: "85.00",
      });
    });

    // Fail-closed without tenant context -> 0 rows on all 5 M5 tables
    const runtimeDb = getDb();
    expect(await runtimeDb.select().from(examItemAnalyses)).toHaveLength(0);
    expect(await runtimeDb.select().from(gradebookColumns)).toHaveLength(0);
    expect(await runtimeDb.select().from(gradebookEntries)).toHaveLength(0);
    expect(await runtimeDb.select().from(attendanceSessions)).toHaveLength(0);
    expect(await runtimeDb.select().from(attendanceRecords)).toHaveLength(0);

    // Cross-tenant API isolation: Tenant B receives 404 on Tenant A's M5 endpoints
    await switchRole(adminBCookie, "SCHOOL_ADMIN");
    expect(
      (
        await resultsGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/results`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: roomASessionId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await analysisGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/analysis`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: roomASessionId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await printGet(
          createJsonRequest(
            `http://localhost:3000/api/v1/exam-sessions/${roomASessionId}/print?doc=minutes_berita_acara`,
            "GET",
            undefined,
            { cookie: adminBCookie }
          ),
          { params: Promise.resolve({ id: roomASessionId }) }
        )
      ).status
    ).toBe(404);

    // Cross-tenant DB isolation inside Tenant B context -> cannot read or spoof Tenant A rows
    await withTenantContext(tenantBId, async (tx) => {
      expect(await tx.select().from(examItemAnalyses)).toHaveLength(0);
      expect((await tx.select().from(gradebookColumns)).map((c) => c.id)).toEqual([colBId]);
      expect(await tx.select().from(attendanceSessions)).toHaveLength(0);
    });

    await expectPgRejection(
      withTenantContext(tenantBId, async (tx) =>
        tx.insert(gradebookColumns).values({
          id: generateUuidV7(),
          tenant_id: tenantAId,
          classroom_id: classroomA1Id,
          subject_id: subjectAId,
          academic_year_id: tenantAYearId,
          semester: 1,
          category: "HARIAN",
          title: "Spoof",
          weight: "1.00",
        })
      ),
      /row-level security/
    );

    // Right to Erasure: deleting Tenant A cascades cleanly across all 5 M5 tables while Tenant B remains intact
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
        await verifyHandle.db
          .select()
          .from(examItemAnalyses)
          .where(eq(examItemAnalyses.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(gradebookColumns)
          .where(eq(gradebookColumns.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(gradebookEntries)
          .where(eq(gradebookEntries.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(attendanceSessions)
          .where(eq(attendanceSessions.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(attendanceRecords)
          .where(eq(attendanceRecords.tenant_id, tenantAId))
      ).toHaveLength(0);

      // Tenant B remains 100% intact
      expect(
        await verifyHandle.db
          .select()
          .from(gradebookColumns)
          .where(eq(gradebookColumns.tenant_id, tenantBId))
      ).toHaveLength(1);
      expect(
        await verifyHandle.db
          .select()
          .from(gradebookEntries)
          .where(eq(gradebookEntries.tenant_id, tenantBId))
      ).toHaveLength(1);
    } finally {
      await verifyHandle.close();
    }
  }, 60_000);
});
