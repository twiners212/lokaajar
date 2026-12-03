import "./helpers/test-env";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import { POST as examEventsPost } from "@/app/api/v1/exam-events/route";
import { POST as extraTimePost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/extra-time/route";
import { POST as forceSubmitPost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/force-submit/route";
import { POST as resetDevicePost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/reset-device/route";
import { POST as unlockPost } from "@/app/api/v1/exam-sessions/[id]/attempts/[attemptId]/unlock/route";
import { GET as monitorGet } from "@/app/api/v1/exam-sessions/[id]/monitor/route";
import { POST as publishPost } from "@/app/api/v1/exam-sessions/[id]/publish/route";
import { POST as markAbsentPost } from "@/app/api/v1/exam-sessions/[id]/students/[studentId]/mark-absent/route";
import { PATCH as examSessionPatch } from "@/app/api/v1/exam-sessions/[id]/route";
import { POST as examSessionsPost } from "@/app/api/v1/exam-sessions/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as studentExamJoinPost } from "@/app/api/v1/student/exam/join/route";
import { POST as studentExamLookupPost } from "@/app/api/v1/student/exam/lookup/route";
import { POST as studentExamSubmitPost } from "@/app/api/v1/student/exam/submit/route";
import { POST as studentExamSyncPost } from "@/app/api/v1/student/exam/sync/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, withTenantContext } from "@/db";
import { examAnswers, examAttempts, examProctorLogs, students } from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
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

describe("TEST-002 & TEST-004 M4A: Student Entry, 1-Device Binding 409, Idempotent Sync, 3-Strike Lock/Unlock, Grace Window & Proctor Actions (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantId = "";
  let staffCookie = "";
  let classroomId = "";
  let subjectId = "";
  let bankId = "";
  let examEventId = "";
  let student1Id = "";
  let student2Id = "";
  let student3Id = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const adminEmail = `m4-flow-teacher-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminEmail);

    const regRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M4 Flow ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru M4 Utama",
        admin_email: adminEmail,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER", "PROCTOR"],
      })
    );
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      data: { tenant: { id: string }; academic_year: { id: string } };
    };
    tenantId = regBody.data.tenant.id;
    createdTenantIds.push(tenantId);
    staffCookie = extractSessionCookieHeader(regRes.headers.getSetCookie());

    const clsRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        {
          academic_year_id: regBody.data.academic_year.id,
          name: "VIII M4",
          grade_level: "8",
          phase: "D",
        },
        { cookie: staffCookie }
      )
    );
    expect(clsRes.status).toBe(201);
    classroomId = ((await clsRes.json()) as { data: { classroom: { id: string } } }).data.classroom
      .id;

    const subRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA8", name: "IPA Kelas 8", default_kktp: 75 },
        { cookie: staffCookie }
      )
    );
    expect(subRes.status).toBe(201);
    subjectId = ((await subRes.json()) as { data: { subject: { id: string } } }).data.subject.id;

    const evRes = await examEventsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-events",
        "POST",
        {
          title: "PTS Genap 2026/2027",
          start_date: "2026-12-01",
          end_date: "2026-12-10",
          status: "ACTIVE",
        },
        { cookie: staffCookie }
      )
    );
    expect(evRes.status).toBe(201);
    examEventId = ((await evRes.json()) as { data: { exam_event: { id: string } } }).data.exam_event
      .id;

    student1Id = generateUuidV7();
    student2Id = generateUuidV7();
    student3Id = generateUuidV7();
    await withTenantContext(tenantId, async (tx) => {
      await tx.insert(students).values([
        {
          id: student1Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: "Alya Putri",
          student_number: `NIS-RAHASIA-001-${runSuffix}`,
          gender: "P",
        },
        {
          id: student2Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: "Bagas Pratama",
          student_number: `NIS-RAHASIA-002-${runSuffix}`,
          gender: "L",
        },
        {
          id: student3Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: "Citra Dewi",
          student_number: `NIS-RAHASIA-003-${runSuffix}`,
          gender: "P",
        },
      ]);
    });

    await switchRole(staffCookie, "TEACHER");

    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectId, title: "Bank Soal M4 Flow", grade_phase: "D" },
        { cookie: staffCookie }
      )
    );
    expect(bankRes.status).toBe(201);
    bankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    // Seed 4 question types (MCQ, SHORT_ANSWER, MATCHING, ESSAY)
    const createQ = async (body: unknown) => {
      const r = await questionsPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
          "POST",
          body,
          { cookie: staffCookie }
        ),
        { params: Promise.resolve({ bankId }) }
      );
      expect(r.status).toBe(201);
    };

    await createQ({
      question_type: "MCQ",
      topic_tag: "Sistem Gerak",
      difficulty_label: "EASY",
      weight: 2,
      stem_html: "<p>Sendi pada siku adalah sendi?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Peluru</p>" },
          { key: "B", label_html: "<p>Engsel</p>" },
          { key: "C", label_html: "<p>Putar</p>" },
          { key: "D", label_html: "<p>Geser</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
      rubric_text: "RUBRIK_RAHASIA_PG",
    });

    await createQ({
      question_type: "SHORT_ANSWER",
      topic_tag: "Fotosintesis",
      difficulty_label: "MEDIUM",
      weight: 3,
      stem_html: "<p>Organel tempat berlangsungnya fotosintesis?</p>",
      options_json: { type: "SHORT_ANSWER", case_sensitive: false },
      answer_key_json: {
        type: "SHORT_ANSWER",
        accepted_answers: ["Kloroplas", "RAHASIA_KLOROPLAS"],
        case_sensitive: false,
      },
    });

    await createQ({
      question_type: "MATCHING",
      topic_tag: "Organ Tubuh",
      difficulty_label: "MEDIUM",
      weight: 5,
      stem_html: "<p>Pasangkan organ dengan fungsinya.</p>",
      options_json: {
        type: "MATCHING",
        pairs: [
          { pair_id: "p1", premise_html: "<p>Ginjal</p>", response_html: "<p>Menyaring darah</p>" },
          { pair_id: "p2", premise_html: "<p>Hati</p>", response_html: "<p>Menawarkan racun</p>" },
        ],
      },
      answer_key_json: {
        type: "MATCHING",
        correct_pairs: [
          { pair_id: "p1", premise_html: "<p>Ginjal</p>", response_html: "<p>Menyaring darah</p>" },
          { pair_id: "p2", premise_html: "<p>Hati</p>", response_html: "<p>Menawarkan racun</p>" },
        ],
      },
    });

    await createQ({
      question_type: "ESSAY",
      topic_tag: "Ekologi",
      difficulty_label: "HARD",
      weight: 5,
      stem_html: "<p>Jelaskan dampak pencemaran air bagi ekosistem sungai.</p>",
      options_json: { type: "ESSAY", max_words: 200 },
      answer_key_json: { type: "ESSAY", sample_answer: "CONTOH_JAWABAN_RAHASIA_ESAI" },
      rubric_text: "RUBRIK_RAHASIA_ESAI_M4",
    });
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

  it("executes full M4A exam lifecycle: lookup privacy, 1-device binding 409, zero-key serializer, idempotent sync, 3-strike lock/unlock, extra-time, grace window & LATE_CUTOFF, force-submit & mark-absent", async () => {
    // 1. Create & publish PTS exam session (30s grace window, strict 3-strike)
    const createSessionRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          exam_event_id: examEventId,
          classroom_id: classroomId,
          subject_id: subjectId,
          question_bank_id: bankId,
          title: "PTS IPA Kelas VIII M4",
          room_label: "Ruang 01",
          pin: "4821",
          duration_minutes: 40,
          grace_window_sec: 30,
          strict_mode: true,
          max_strikes: 3,
          shuffle_questions: true,
          shuffle_options: true,
          show_score_to_student: true,
        },
        { cookie: staffCookie }
      )
    );
    expect(createSessionRes.status).toBe(201);
    const sessionId = (
      (await createSessionRes.json()) as { data: { exam_session: { id: string } } }
    ).data.exam_session.id;

    const pubRes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/publish`,
        "POST",
        {},
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(pubRes.status).toBe(200);
    const pubData = (
      (await pubRes.json()) as {
        data: {
          exam_session: {
            session_code: string;
            active_token: string;
            question_count: number;
            status: string;
          };
        };
      }
    ).data.exam_session;
    expect(pubData.status).toBe("OPEN");
    expect(pubData.question_count).toBe(4);
    expect(pubData.active_token).toHaveLength(6);

    // 2. Lookup validation & zero-PII roster
    const wrongPinLookup = await studentExamLookupPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/lookup", "POST", {
        session_code: pubData.session_code,
        pin: "0000",
        active_token: pubData.active_token,
      })
    );
    expect(wrongPinLookup.status).toBe(401);

    const wrongTokenLookup = await studentExamLookupPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/lookup", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: "ZZZZZZ",
      })
    );
    expect(wrongTokenLookup.status).toBe(401);

    const validLookupRes = await studentExamLookupPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/lookup", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
      })
    );
    expect(validLookupRes.status).toBe(200);
    const lookupRaw = await validLookupRes.text();
    expect(lookupRaw).not.toContain(`NIS-RAHASIA-001-${runSuffix}`);
    expect(lookupRaw).not.toContain("student_number");
    expect(lookupRaw).not.toContain("pin_hash");
    const lookupBody = JSON.parse(lookupRaw) as {
      data: {
        exam_session: { requires_active_token: boolean };
        students: Array<Record<string, unknown>>;
      };
    };
    expect(lookupBody.data.exam_session.requires_active_token).toBe(true);
    expect(lookupBody.data.students).toHaveLength(3);
    expect(Object.keys(lookupBody.data.students[0]!).sort()).toEqual(["full_name", "id"]);

    // 3. Student 1 joins on Device 1 -> HttpOnly cookie + zero answer-key leak
    const join1Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
        student_id: student1Id,
      })
    );
    expect(join1Res.status).toBe(200);
    const setCookies1 = join1Res.headers.getSetCookie();
    expect(
      setCookies1.some((c) => c.includes("lokaajar_exam_session=") && c.includes("HttpOnly"))
    ).toBe(true);
    let device1Cookie = extractSessionCookieHeader(setCookies1);

    const join1Raw = await join1Res.text();
    for (const secretNeedle of [
      "answer_key_json",
      "rubric_text",
      "is_correct",
      "score_awarded",
      "RUBRIK_RAHASIA_PG",
      "RAHASIA_KLOROPLAS",
      "CONTOH_JAWABAN_RAHASIA_ESAI",
      "RUBRIK_RAHASIA_ESAI_M4",
    ]) {
      expect(join1Raw).not.toContain(secretNeedle);
    }

    const join1Body = JSON.parse(join1Raw) as {
      data: {
        attempt_id: string;
        server_ends_at: string;
        questions: Array<{
          session_question_id: string;
          question_type: string;
          options: unknown;
        }>;
      };
    };
    const attempt1Id = join1Body.data.attempt_id;
    const mcqQ = join1Body.data.questions.find((q) => q.question_type === "MCQ")!;
    const shortQ = join1Body.data.questions.find((q) => q.question_type === "SHORT_ANSWER")!;
    const matchingQ = join1Body.data.questions.find((q) => q.question_type === "MATCHING")!;
    const essayQ = join1Body.data.questions.find((q) => q.question_type === "ESSAY")!;

    // Same Device 1 with cookie can reload/rejoin cleanly
    const sameDeviceRejoinRes = await studentExamJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/join",
        "POST",
        {
          session_code: pubData.session_code,
          pin: "4821",
          active_token: pubData.active_token,
          student_id: student1Id,
        },
        { cookie: device1Cookie }
      )
    );
    expect(sameDeviceRejoinRes.status).toBe(200);

    // TEST-002: Second device WITHOUT Device 1 cookie is rejected with 409 DEVICE_MISMATCH
    const secondDeviceJoinRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
        student_id: student1Id,
      })
    );
    expect(secondDeviceJoinRes.status).toBe(409);
    const secondDeviceBody = (await secondDeviceJoinRes.json()) as { error: { code: string } };
    expect(secondDeviceBody.error.code).toBe("DEVICE_MISMATCH");

    // 4. Idempotent monotonic client_seq sync (seq 5 followed by stale seq 2)
    const matchingOpts = matchingQ.options as {
      premises: Array<{ pair_id: string; premise_html: string }>;
      responses: Array<{ response_key: string; response_html: string }>;
    };
    const ginjalResp = matchingOpts.responses.find((r) =>
      r.response_html.includes("Menyaring darah")
    )!;
    const hatiResp = matchingOpts.responses.find((r) =>
      r.response_html.includes("Menawarkan racun")
    )!;

    const syncSeq5Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          network_status: "ONLINE",
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 5,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
            {
              session_question_id: shortQ.session_question_id,
              client_seq: 1,
              answer_payload: { text: "  kloroplas  " },
              is_flagged_unsure: false,
            },
            {
              session_question_id: matchingQ.session_question_id,
              client_seq: 1,
              answer_payload: {
                pairs: [
                  { pair_id: "p1", response_key: ginjalResp.response_key },
                  { pair_id: "p2", response_key: hatiResp.response_key },
                ],
              },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(syncSeq5Res.status).toBe(200);
    const syncSeq5Body = (await syncSeq5Res.json()) as {
      data: { acked_sequences: Record<string, number> };
    };
    expect(syncSeq5Body.data.acked_sequences[mcqQ.session_question_id]).toBe(5);

    // Stale seq=2 sync MUST NOT overwrite seq=5 ("B") with "A"
    const syncStaleSeq2Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          network_status: "ONLINE",
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 2,
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: true,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(syncStaleSeq2Res.status).toBe(200);
    const staleBody = (await syncStaleSeq2Res.json()) as {
      data: { acked_sequences: Record<string, number> };
    };
    expect(staleBody.data.acked_sequences[mcqQ.session_question_id]).toBe(5);

    const [persistedMcq] = await withTenantContext(tenantId, async (tx) =>
      tx
        .select()
        .from(examAnswers)
        .where(
          and(
            eq(examAnswers.attempt_id, attempt1Id),
            eq(examAnswers.session_question_id, mcqQ.session_question_id)
          )
        )
    );
    expect(persistedMcq?.client_seq).toBe(5);
    expect(persistedMcq?.answer_payload).toEqual({ selected_key: "B" });

    // 5. Proctor Reset Device invalidates Device 1 and allows Device 2 to join & restore answers
    const resetDevRes = await resetDevicePost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/attempts/${attempt1Id}/reset-device`,
        "POST",
        { note: "HP siswa baterai habis, pindah ke perangkat cadangan" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId, attemptId: attempt1Id }) }
    );
    expect(resetDevRes.status).toBe(200);

    // Device 1 old cookie is immediately rejected on /sync
    const oldDeviceSyncRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { answers: [], proctor_events: [] },
        { cookie: device1Cookie }
      )
    );
    expect(oldDeviceSyncRes.status).toBe(409);
    expect(((await oldDeviceSyncRes.json()) as { error: { code: string } }).error.code).toBe(
      "DEVICE_MISMATCH"
    );

    // Device 2 joins cleanly and restores saved answers
    const device2JoinRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
        student_id: student1Id,
      })
    );
    expect(device2JoinRes.status).toBe(200);
    const device2Body = (await device2JoinRes.json()) as {
      data: { restored_answers: Array<{ session_question_id: string; client_seq: number }> };
    };
    expect(
      device2Body.data.restored_answers.find(
        (a) => a.session_question_id === mcqQ.session_question_id
      )?.client_seq
    ).toBe(5);
    device1Cookie = extractSessionCookieHeader(device2JoinRes.headers.getSetCookie());

    // 6. 3-Strike Lock (idempotent client_event_id), Monitor 5 Metrics & Proctor Unlock
    // Send evt-1 twice -> only 1 strike counted; plus is_away: true
    const strike1Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          is_away: true,
          answers: [],
          proctor_events: [
            { client_event_id: "evt-1", event_type: "PAGE_EXIT", duration_seconds: 4 },
            { client_event_id: "evt-1", event_type: "PAGE_EXIT", duration_seconds: 4 },
          ],
        },
        { cookie: device1Cookie }
      )
    );
    expect(strike1Res.status).toBe(200);
    const strike1Body = (await strike1Res.json()) as {
      data: { strike_count: number; total_away_seconds: number; attempt_status: string };
    };
    expect(strike1Body.data.strike_count).toBe(1);
    expect(strike1Body.data.total_away_seconds).toBe(4);
    expect(strike1Body.data.attempt_status).toBe("IN_PROGRESS");

    // Monitor reflects `away: 1` while student is away
    const monitorAwayRes = await monitorGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/monitor`,
        "GET",
        undefined,
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(monitorAwayRes.status).toBe(200);
    const monitorAwayBody = (await monitorAwayRes.json()) as {
      data: { metrics: Record<string, number> };
    };
    expect(monitorAwayBody.data.metrics.away).toBe(1);

    // Strike 2 & 3 -> LOCKED
    const strike23Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          is_away: false,
          answers: [],
          proctor_events: [
            { client_event_id: "evt-2", event_type: "PAGE_EXIT", duration_seconds: 6 },
            { client_event_id: "evt-3", event_type: "PAGE_EXIT", duration_seconds: 5 },
          ],
        },
        { cookie: device1Cookie }
      )
    );
    expect(strike23Res.status).toBe(200);
    const strike23Body = (await strike23Res.json()) as {
      data: { strike_count: number; total_away_seconds: number; attempt_status: string };
    };
    expect(strike23Body.data.attempt_status).toBe("LOCKED");
    expect(strike23Body.data.strike_count).toBe(3);
    expect(strike23Body.data.total_away_seconds).toBe(15);

    // Sync while LOCKED MUST return 422 EXAM_LOCKED and MUST NOT write answers
    const blockedWhileLockedRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: essayQ.session_question_id,
              client_seq: 1,
              answer_payload: { text: "Tidak boleh tersimpan saat terkunci" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(blockedWhileLockedRes.status).toBe(422);
    expect(((await blockedWhileLockedRes.json()) as { error: { code: string } }).error.code).toBe(
      "EXAM_LOCKED"
    );

    const essayWhileLocked = await withTenantContext(tenantId, async (tx) =>
      tx
        .select()
        .from(examAnswers)
        .where(
          and(
            eq(examAnswers.attempt_id, attempt1Id),
            eq(examAnswers.session_question_id, essayQ.session_question_id)
          )
        )
    );
    expect(essayWhileLocked).toHaveLength(0);

    // Monitor shows locked: 1 + needs_action: true
    const monitorLockedRes = await monitorGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/monitor`,
        "GET",
        undefined,
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(monitorLockedRes.status).toBe(200);
    const monitorLockedBody = (await monitorLockedRes.json()) as {
      data: {
        metrics: {
          working: number;
          away: number;
          locked: number;
          poor_signal: number;
          submitted: number;
        };
        participants: Array<{
          student_id: string;
          strike_count: number;
          total_away_seconds: number;
          last_heartbeat_at: string | null;
          needs_action: boolean;
        }>;
      };
    };
    expect(monitorLockedBody.data.metrics.locked).toBe(1);
    const p1Monitor = monitorLockedBody.data.participants.find((p) => p.student_id === student1Id)!;
    expect(p1Monitor.needs_action).toBe(true);
    expect(p1Monitor.strike_count).toBe(3);
    expect(p1Monitor.total_away_seconds).toBe(15);
    expect(p1Monitor.last_heartbeat_at).not.toBeNull();

    // Proctor unlocks attempt -> status IN_PROGRESS, answers intact
    const unlockRes = await unlockPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/attempts/${attempt1Id}/unlock`,
        "POST",
        { note: "Siswa terverifikasi hanya terkena notifikasi" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId, attemptId: attempt1Id }) }
    );
    expect(unlockRes.status).toBe(200);

    // Student syncs normally after unlock (0 new strikes) -> stays IN_PROGRESS and saves essay answer!
    const syncAfterUnlockRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: essayQ.session_question_id,
              client_seq: 1,
              answer_payload: { text: "Menurunkan kadar oksigen terlarut di sungai." },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(syncAfterUnlockRes.status).toBe(200);
    const afterUnlockBody = (await syncAfterUnlockRes.json()) as {
      data: { attempt_status: string; acked_sequences: Record<string, number> };
    };
    expect(afterUnlockBody.data.attempt_status).toBe("IN_PROGRESS");
    expect(afterUnlockBody.data.acked_sequences[essayQ.session_question_id]).toBe(1);

    // 7. Extra time & Student 2 Force Submit & Student 3 Mark Absent
    const extraTimeRes = await extraTimePost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/attempts/${attempt1Id}/extra-time`,
        "POST",
        { extra_time_seconds: 120, note: "Tambahan waktu gangguan sinyal" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId, attemptId: attempt1Id }) }
    );
    expect(extraTimeRes.status).toBe(200);

    // Sync refreshes cookie expiry after extra-time
    const syncAfterExtraRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { answers: [], proctor_events: [] },
        { cookie: device1Cookie }
      )
    );
    expect(syncAfterExtraRes.status).toBe(200);
    expect(syncAfterExtraRes.headers.getSetCookie().length).toBeGreaterThan(0);

    // Student 2 joins, answers MCQ, Proctor force-submits
    const join2Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
        student_id: student2Id,
      })
    );
    expect(join2Res.status).toBe(200);
    const join2Body = (await join2Res.json()) as { data: { attempt_id: string } };
    const attempt2Id = join2Body.data.attempt_id;
    const student2Cookie = extractSessionCookieHeader(join2Res.headers.getSetCookie());

    await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: student2Cookie }
      )
    );

    const forceSubRes = await forceSubmitPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/attempts/${attempt2Id}/force-submit`,
        "POST",
        { note: "Waktu habis untuk peserta 2" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId, attemptId: attempt2Id }) }
    );
    expect(forceSubRes.status).toBe(200);
    const forceSubBody = (await forceSubRes.json()) as {
      data: { status: string; submission_reason: string; auto_score: number };
    };
    expect(forceSubBody.data.status).toBe("SUBMITTED");
    expect(forceSubBody.data.submission_reason).toBe("PROCTOR_FORCE");
    expect(forceSubBody.data.auto_score).toBe(2);

    // Proctor marks Student 3 absent
    const markAbsRes = await markAbsentPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/students/${student3Id}/mark-absent`,
        "POST",
        { note: "Sakit dengan surat keterangan" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId, studentId: student3Id }) }
    );
    expect(markAbsRes.status).toBe(200);

    const absentJoinRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "4821",
        active_token: pubData.active_token,
        student_id: student3Id,
      })
    );
    expect(absentJoinRes.status).toBe(403);

    // 8. Server-authoritative Grace Window & LATE_CUTOFF verification on Student 1
    // Move server_ends_at to 20s ago (within 30s grace window -> accepted)
    const now = Date.now();
    await withTenantContext(tenantId, async (tx) => {
      await tx
        .update(examAttempts)
        .set({ server_ends_at: new Date(now - 20_000) })
        .where(eq(examAttempts.id, attempt1Id));
    });

    const withinGraceSyncRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 6,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(withinGraceSyncRes.status).toBe(200);

    // Move server_ends_at to 35s ago (past 30s grace window -> 422 LATE_CUTOFF)
    await withTenantContext(tenantId, async (tx) => {
      await tx
        .update(examAttempts)
        .set({ server_ends_at: new Date(now - 35_000) })
        .where(eq(examAttempts.id, attempt1Id));
    });

    const lateSyncRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 7,
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: device1Cookie }
      )
    );
    expect(lateSyncRes.status).toBe(422);
    expect(((await lateSyncRes.json()) as { error: { code: string } }).error.code).toBe(
      "LATE_CUTOFF"
    );

    const lateSubmitWithAnswersRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: [
            {
              session_question_id: mcqQ.session_question_id,
              client_seq: 8,
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: false,
            },
          ],
        },
        { cookie: device1Cookie }
      )
    );
    expect(lateSubmitWithAnswersRes.status).toBe(422);
    expect(
      ((await lateSubmitWithAnswersRes.json()) as { error: { code: string } }).error.code
    ).toBe("LATE_CUTOFF");

    // Move server_ends_at back to +5 min, then submit Student 1 cleanly
    await withTenantContext(tenantId, async (tx) => {
      await tx
        .update(examAttempts)
        .set({ server_ends_at: new Date(Date.now() + 300_000) })
        .where(eq(examAttempts.id, attempt1Id));
    });

    const finalSubmitRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {},
        { cookie: device1Cookie }
      )
    );
    expect(finalSubmitRes.status).toBe(200);
    const finalSubmitBody = (await finalSubmitRes.json()) as {
      data: {
        status: string;
        submission_reason: string;
        auto_score: number | null;
        final_score_100: number | null;
        essay_review_status: string;
      };
    };
    expect(finalSubmitBody.data.status).toBe("SUBMITTED");
    expect(finalSubmitBody.data.submission_reason).toBe("STUDENT");
    expect(finalSubmitBody.data.auto_score).toBe(10); // 2 (MCQ) + 3 (SHORT) + 5 (MATCHING)
    expect(finalSubmitBody.data.final_score_100).toBeNull(); // Essay still PENDING
    expect(finalSubmitBody.data.essay_review_status).toBe("PENDING");

    // Duplicate submit rejected with 409 DUPLICATE_CONFLICT
    const dupSubmitRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {},
        { cookie: device1Cookie }
      )
    );
    expect(dupSubmitRes.status).toBe(409);

    // Verify all proctor log event types recorded cleanly
    const proctorLogs = await withTenantContext(tenantId, async (tx) =>
      tx
        .select({ event_type: examProctorLogs.event_type })
        .from(examProctorLogs)
        .where(eq(examProctorLogs.exam_session_id, sessionId))
    );
    const loggedTypes = new Set(proctorLogs.map((l) => l.event_type));
    for (const expectedType of [
      "PAGE_EXIT",
      "LOCKED",
      "UNLOCKED",
      "DEVICE_RESET",
      "EXTRA_TIME",
      "FORCE_SUBMIT",
      "MARKED_ABSENT",
      "LATE_CUTOFF",
    ]) {
      expect(loggedTypes.has(expectedType as (typeof proctorLogs)[number]["event_type"])).toBe(
        true
      );
    }

    // Monitor reflects submitted: 2, absent: 1
    const finalMonitorRes = await monitorGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${sessionId}/monitor`,
        "GET",
        undefined,
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(finalMonitorRes.status).toBe(200);
    const finalMonitorBody = (await finalMonitorRes.json()) as {
      data: { metrics: { submitted: number; absent: number } };
    };
    expect(finalMonitorBody.data.metrics.submitted).toBe(2);
    expect(finalMonitorBody.data.metrics.absent).toBe(1);

    // 9. Objective-only session with show_score_to_student=false and 60s grace window
    const mcqOnlyListRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomId,
          subject_id: subjectId,
          title: "Ulangan Harian Tertutup",
          pin: "7788",
          duration_minutes: 15,
          grace_window_sec: 60,
          strict_mode: false,
          show_score_to_student: false,
        },
        { cookie: staffCookie }
      )
    );
    expect(mcqOnlyListRes.status).toBe(201);
    const hiddenScoreSessionId = (
      (await mcqOnlyListRes.json()) as { data: { exam_session: { id: string } } }
    ).data.exam_session.id;

    // Fetch MCQ ID from bank and publish only that 1 question
    const { questions: questionsTable } = await import("@/db/schema");
    const bankQuestions = await withTenantContext(tenantId, async (tx) =>
      tx
        .select({ id: questionsTable.id, question_type: questionsTable.question_type })
        .from(questionsTable)
        .where(eq(questionsTable.bank_id, bankId))
    );
    const bankMcqId = bankQuestions.find((q) => q.question_type === "MCQ")!.id;

    const pubHiddenRes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${hiddenScoreSessionId}/publish`,
        "POST",
        { question_ids: [bankMcqId] },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: hiddenScoreSessionId }) }
    );
    expect(pubHiddenRes.status).toBe(200);
    const hiddenPubData = (
      (await pubHiddenRes.json()) as {
        data: { exam_session: { session_code: string; active_token: string | null } };
      }
    ).data.exam_session;
    // Non-PTS/PAS classroom quiz does not require active_token
    expect(hiddenPubData.active_token).toBeNull();

    const joinHiddenRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: hiddenPubData.session_code,
        pin: "7788",
        student_id: student1Id,
      })
    );
    expect(joinHiddenRes.status).toBe(200);
    const joinHiddenBody = (await joinHiddenRes.json()) as {
      data: {
        attempt_id: string;
        grace_window_sec: number;
        questions: Array<{ session_question_id: string }>;
      };
    };
    expect(joinHiddenBody.data.grace_window_sec).toBe(60);
    const hiddenAttemptId = joinHiddenBody.data.attempt_id;
    const hiddenSnapQId = joinHiddenBody.data.questions[0]!.session_question_id;
    const hiddenCookie = extractSessionCookieHeader(joinHiddenRes.headers.getSetCookie());

    // Place server_ends_at 45s in the past (accepted inside 60s grace window, submission_reason=TIMEOUT)
    await withTenantContext(tenantId, async (tx) => {
      await tx
        .update(examAttempts)
        .set({ server_ends_at: new Date(Date.now() - 45_000) })
        .where(eq(examAttempts.id, hiddenAttemptId));
    });

    const submitHiddenRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: [
            {
              session_question_id: hiddenSnapQId,
              client_seq: 1,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
          ],
        },
        { cookie: hiddenCookie }
      )
    );
    expect(submitHiddenRes.status).toBe(200);
    const submitHiddenBody = (await submitHiddenRes.json()) as {
      data: {
        status: string;
        submission_reason: string;
        show_score_to_student: boolean;
        auto_score: number | null;
        final_score_100: number | null;
      };
    };
    expect(submitHiddenBody.data.status).toBe("SUBMITTED");
    expect(submitHiddenBody.data.submission_reason).toBe("TIMEOUT");
    expect(submitHiddenBody.data.show_score_to_student).toBe(false);
    expect(submitHiddenBody.data.auto_score).toBeNull();
    expect(submitHiddenBody.data.final_score_100).toBeNull();

    // Verify backend actually computed and stored 100.00 in exam_attempts even though hidden from student
    const [storedHiddenAttempt] = await withTenantContext(tenantId, async (tx) =>
      tx
        .select({ final_score_100: examAttempts.final_score_100 })
        .from(examAttempts)
        .where(eq(examAttempts.id, hiddenAttemptId))
    );
    expect(Number(storedHiddenAttempt?.final_score_100)).toBe(100);
  }, 60_000);

  it("rejects student exam sync and submit with 409 DUPLICATE_CONFLICT after the exam session is closed or archived", async () => {
    const createRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomId,
          subject_id: subjectId,
          question_bank_id: bankId,
          title: "Ujian Penutupan Sesi M4",
          pin: "6123",
          duration_minutes: 30,
          grace_window_sec: 30,
          shuffle_questions: false,
        },
        { cookie: staffCookie }
      )
    );
    expect(createRes.status).toBe(201);
    const closedSessionId = ((await createRes.json()) as { data: { exam_session: { id: string } } })
      .data.exam_session.id;

    const pubRes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${closedSessionId}/publish`,
        "POST",
        {},
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: closedSessionId }) }
    );
    expect(pubRes.status).toBe(200);
    const pubData = (
      (await pubRes.json()) as {
        data: { exam_session: { session_code: string; active_token: string | null } };
      }
    ).data.exam_session;

    const joinRes = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "6123",
        ...(pubData.active_token ? { active_token: pubData.active_token } : {}),
        student_id: student1Id,
      })
    );
    expect(joinRes.status).toBe(200);
    const studentCookie = extractSessionCookieHeader(joinRes.headers.getSetCookie());
    const joinBody = (await joinRes.json()) as {
      data: {
        questions: Array<{ session_question_id: string; question_type: string }>;
      };
    };
    const mcqSnap = joinBody.data.questions.find((q) => q.question_type === "MCQ")!;

    // Close the exam session via PATCH
    const closeRes = await examSessionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${closedSessionId}`,
        "PATCH",
        { status: "CLOSED" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: closedSessionId }) }
    );
    expect(closeRes.status).toBe(200);

    const syncAfterCloseRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcqSnap.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: studentCookie }
      )
    );
    expect(syncAfterCloseRes.status).toBe(409);
    expect(((await syncAfterCloseRes.json()) as { error: { code: string } }).error.code).toBe(
      "DUPLICATE_CONFLICT"
    );

    const submitAfterCloseRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {},
        { cookie: studentCookie }
      )
    );
    expect(submitAfterCloseRes.status).toBe(409);
    expect(((await submitAfterCloseRes.json()) as { error: { code: string } }).error.code).toBe(
      "DUPLICATE_CONFLICT"
    );

    // Archive the exam session via PATCH and verify both endpoints still reject with 409 DUPLICATE_CONFLICT
    const archiveRes = await examSessionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${closedSessionId}`,
        "PATCH",
        { status: "ARCHIVED" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: closedSessionId }) }
    );
    expect(archiveRes.status).toBe(200);

    const syncAfterArchiveRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { answers: [], proctor_events: [] },
        { cookie: studentCookie }
      )
    );
    expect(syncAfterArchiveRes.status).toBe(409);
    expect(((await syncAfterArchiveRes.json()) as { error: { code: string } }).error.code).toBe(
      "DUPLICATE_CONFLICT"
    );

    const submitAfterArchiveRes = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {},
        { cookie: studentCookie }
      )
    );
    expect(submitAfterArchiveRes.status).toBe(409);
    expect(((await submitAfterArchiveRes.json()) as { error: { code: string } }).error.code).toBe(
      "DUPLICATE_CONFLICT"
    );
  }, 30_000);

  it("enforces SEC-004 rate limiting (429 + Retry-After) on lookup and sync endpoints", async () => {
    const { signExamSessionJwt, EXAM_SESSION_COOKIE_NAME } =
      await import("@/modules/exam-engine/jwt");
    resetRateLimitStore();

    for (let i = 0; i < 15; i += 1) {
      const res = await studentExamLookupPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/exam/lookup",
          "POST",
          { session_code: "NONEXIST", pin: "1234" },
          { "x-forwarded-for": "198.51.100.42" }
        )
      );
      expect(res.status).not.toBe(429);
    }

    const limitedRes = await studentExamLookupPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/lookup",
        "POST",
        { session_code: "NONEXIST", pin: "1234" },
        { "x-forwarded-for": "198.51.100.42" }
      )
    );
    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limitedRes.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );

    // Sync rate limit: 12 req / min per attempt_id
    const nowSec = Math.floor(Date.now() / 1000);
    const dummyAttemptId = generateUuidV7();
    const syncJwt = signExamSessionJwt({
      attempt_id: dummyAttemptId,
      exam_session_id: generateUuidV7(),
      tenant_id: tenantId,
      device_token_hash: "a".repeat(64),
      iat: nowSec,
      exp: nowSec + 300,
    });
    const syncCookie = `${EXAM_SESSION_COOKIE_NAME}=${encodeURIComponent(syncJwt)}`;

    for (let i = 0; i < 12; i += 1) {
      const res = await studentExamSyncPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/exam/sync",
          "POST",
          { answers: [], proctor_events: [] },
          { cookie: syncCookie }
        )
      );
      expect(res.status).not.toBe(429);
    }

    const syncLimitedRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { answers: [], proctor_events: [] },
        { cookie: syncCookie }
      )
    );
    expect(syncLimitedRes.status).toBe(429);
    expect(Number(syncLimitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await syncLimitedRes.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );
  }, 30_000);

  it("handles batched multi-answer sync with mixed stale/fresh client_seq and bulk-grades mixed MCQ/SHORT_ANSWER/MATCHING/ESSAY on both submit and force-submit", async () => {
    resetRateLimitStore();

    const createRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomId,
          subject_id: subjectId,
          question_bank_id: bankId,
          title: "Ujian Batch Sync & Bulk Grading",
          pin: "5291",
          duration_minutes: 30,
          grace_window_sec: 30,
          strict_mode: false,
          shuffle_questions: false,
          show_score_to_student: true,
        },
        { cookie: staffCookie }
      )
    );
    expect(createRes.status).toBe(201);
    const batchSessionId = ((await createRes.json()) as { data: { exam_session: { id: string } } })
      .data.exam_session.id;

    const pubRes = await publishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${batchSessionId}/publish`,
        "POST",
        {},
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: batchSessionId }) }
    );
    expect(pubRes.status).toBe(200);
    const pubSession = (
      (await pubRes.json()) as {
        data: { exam_session: { session_code: string } };
      }
    ).data.exam_session;

    // Student 1 joins and establishes initial monotonic sequences across all 4 question types
    const join1Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubSession.session_code,
        pin: "5291",
        student_id: student1Id,
      })
    );
    expect(join1Res.status).toBe(200);
    const cookie1 = extractSessionCookieHeader(join1Res.headers.getSetCookie());
    const join1Data = (
      (await join1Res.json()) as {
        data: {
          attempt_id: string;
          questions: Array<{
            session_question_id: string;
            question_type: string;
            options: unknown;
          }>;
        };
      }
    ).data;

    const mcq1 = join1Data.questions.find((q) => q.question_type === "MCQ")!;
    const short1 = join1Data.questions.find((q) => q.question_type === "SHORT_ANSWER")!;
    const match1 = join1Data.questions.find((q) => q.question_type === "MATCHING")!;
    const essay1 = join1Data.questions.find((q) => q.question_type === "ESSAY")!;

    const match1Opts = match1.options as {
      responses: Array<{ response_key: string; response_html: string }>;
    };
    const ginjal1 = match1Opts.responses.find((r) => r.response_html.includes("Menyaring darah"))!;
    const hati1 = match1Opts.responses.find((r) => r.response_html.includes("Menawarkan racun"))!;

    const initialSync1 = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcq1.session_question_id,
              client_seq: 5,
              answer_payload: { selected_key: "B" },
              is_flagged_unsure: false,
            },
            {
              session_question_id: short1.session_question_id,
              client_seq: 4,
              answer_payload: { text: "kloroplas" },
              is_flagged_unsure: false,
            },
            {
              session_question_id: match1.session_question_id,
              client_seq: 1,
              answer_payload: {
                pairs: [
                  { pair_id: "p1", response_key: hati1.response_key },
                  { pair_id: "p2", response_key: ginjal1.response_key },
                ],
              },
              is_flagged_unsure: true,
            },
            {
              session_question_id: essay1.session_question_id,
              client_seq: 2,
              answer_payload: { text: "Draf awal jawaban esai." },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: cookie1 }
      )
    );
    expect(initialSync1.status).toBe(200);

    // Single batched sync mixing stale (< and ==) and fresh (>) client_seq across all 4 items
    const mixedBatchSync = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcq1.session_question_id,
              client_seq: 3, // stale (< 5) -> must NOT overwrite "B"
              answer_payload: { selected_key: "A" },
              is_flagged_unsure: true,
            },
            {
              session_question_id: short1.session_question_id,
              client_seq: 4, // stale (== 4) -> must NOT overwrite "kloroplas"
              answer_payload: { text: "mitokondria" },
              is_flagged_unsure: true,
            },
            {
              session_question_id: match1.session_question_id,
              client_seq: 2, // fresh (> 1) -> must update to correct pairs
              answer_payload: {
                pairs: [
                  { pair_id: "p1", response_key: ginjal1.response_key },
                  { pair_id: "p2", response_key: hati1.response_key },
                ],
              },
              is_flagged_unsure: false,
            },
            {
              session_question_id: essay1.session_question_id,
              client_seq: 3, // fresh (> 2) -> must update essay text
              answer_payload: { text: "Pencemaran air menurunkan oksigen terlarut." },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: cookie1 }
      )
    );
    expect(mixedBatchSync.status).toBe(200);
    const mixedBatchBody = (await mixedBatchSync.json()) as {
      data: { acked_sequences: Record<string, number> };
    };
    expect(mixedBatchBody.data.acked_sequences).toEqual({
      [mcq1.session_question_id]: 5,
      [short1.session_question_id]: 4,
      [match1.session_question_id]: 2,
      [essay1.session_question_id]: 3,
    });

    // Submit Student 1 and verify bulk-updated grades across all 4 types (including NULL for ESSAY)
    const submit1Res = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {},
        { cookie: cookie1 }
      )
    );
    expect(submit1Res.status).toBe(200);
    const submit1Body = (await submit1Res.json()) as {
      data: {
        auto_score: number | null;
        final_score_100: number | null;
        essay_review_status: string;
      };
    };
    expect(submit1Body.data.auto_score).toBe(10);
    expect(submit1Body.data.final_score_100).toBeNull();
    expect(submit1Body.data.essay_review_status).toBe("PENDING");

    const student1Answers = await withTenantContext(tenantId, async (tx) =>
      tx.select().from(examAnswers).where(eq(examAnswers.attempt_id, join1Data.attempt_id))
    );
    const s1ByQ = new Map(student1Answers.map((a) => [a.session_question_id, a]));
    expect(s1ByQ.get(mcq1.session_question_id)?.answer_payload).toEqual({ selected_key: "B" });
    expect(s1ByQ.get(mcq1.session_question_id)?.is_correct).toBe(true);
    expect(Number(s1ByQ.get(mcq1.session_question_id)?.score_awarded)).toBe(2);
    expect(s1ByQ.get(short1.session_question_id)?.answer_payload).toEqual({ text: "kloroplas" });
    expect(s1ByQ.get(short1.session_question_id)?.is_correct).toBe(true);
    expect(Number(s1ByQ.get(short1.session_question_id)?.score_awarded)).toBe(3);
    expect(s1ByQ.get(match1.session_question_id)?.is_correct).toBe(true);
    expect(Number(s1ByQ.get(match1.session_question_id)?.score_awarded)).toBe(5);
    expect(s1ByQ.get(essay1.session_question_id)?.answer_payload).toEqual({
      text: "Pencemaran air menurunkan oksigen terlarut.",
    });
    expect(s1ByQ.get(essay1.session_question_id)?.is_correct).toBeNull();
    expect(s1ByQ.get(essay1.session_question_id)?.score_awarded).toBeNull();

    // Student 2 joins, syncs mixed correct/incorrect objective + essay answers, and is force-submitted
    const join2Res = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubSession.session_code,
        pin: "5291",
        student_id: student2Id,
      })
    );
    expect(join2Res.status).toBe(200);
    const cookie2 = extractSessionCookieHeader(join2Res.headers.getSetCookie());
    const join2Data = (
      (await join2Res.json()) as {
        data: {
          attempt_id: string;
          questions: Array<{
            session_question_id: string;
            question_type: string;
            options: unknown;
          }>;
        };
      }
    ).data;

    const mcq2 = join2Data.questions.find((q) => q.question_type === "MCQ")!;
    const short2 = join2Data.questions.find((q) => q.question_type === "SHORT_ANSWER")!;
    const match2 = join2Data.questions.find((q) => q.question_type === "MATCHING")!;
    const essay2 = join2Data.questions.find((q) => q.question_type === "ESSAY")!;

    const match2Opts = match2.options as {
      responses: Array<{ response_key: string; response_html: string }>;
    };
    const ginjal2 = match2Opts.responses.find((r) => r.response_html.includes("Menyaring darah"))!;
    const hati2 = match2Opts.responses.find((r) => r.response_html.includes("Menawarkan racun"))!;

    const sync2Res = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        {
          answers: [
            {
              session_question_id: mcq2.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: "A" }, // incorrect
              is_flagged_unsure: false,
            },
            {
              session_question_id: short2.session_question_id,
              client_seq: 1,
              answer_payload: { text: "Kloroplas" }, // correct
              is_flagged_unsure: false,
            },
            {
              session_question_id: match2.session_question_id,
              client_seq: 1,
              answer_payload: {
                pairs: [
                  { pair_id: "p1", response_key: hati2.response_key },
                  { pair_id: "p2", response_key: ginjal2.response_key },
                ],
              }, // incorrect
              is_flagged_unsure: false,
            },
            {
              session_question_id: essay2.session_question_id,
              client_seq: 1,
              answer_payload: { text: "Jawaban esai peserta kedua." },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        { cookie: cookie2 }
      )
    );
    expect(sync2Res.status).toBe(200);

    const forceSubmitRes = await forceSubmitPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${batchSessionId}/attempts/${join2Data.attempt_id}/force-submit`,
        "POST",
        { note: "Pengumpulan paksa batch grading" },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: batchSessionId, attemptId: join2Data.attempt_id }) }
    );
    expect(forceSubmitRes.status).toBe(200);
    const forceBody = (await forceSubmitRes.json()) as {
      data: {
        status: string;
        submission_reason: string;
        auto_score: number;
        final_score_100: number | null;
        essay_review_status: string;
      };
    };
    expect(forceBody.data.status).toBe("SUBMITTED");
    expect(forceBody.data.submission_reason).toBe("PROCTOR_FORCE");
    expect(forceBody.data.auto_score).toBe(3);
    expect(forceBody.data.final_score_100).toBeNull();
    expect(forceBody.data.essay_review_status).toBe("PENDING");

    const student2Answers = await withTenantContext(tenantId, async (tx) =>
      tx.select().from(examAnswers).where(eq(examAnswers.attempt_id, join2Data.attempt_id))
    );
    const s2ByQ = new Map(student2Answers.map((a) => [a.session_question_id, a]));
    expect(s2ByQ.get(mcq2.session_question_id)?.is_correct).toBe(false);
    expect(Number(s2ByQ.get(mcq2.session_question_id)?.score_awarded)).toBe(0);
    expect(s2ByQ.get(short2.session_question_id)?.is_correct).toBe(true);
    expect(Number(s2ByQ.get(short2.session_question_id)?.score_awarded)).toBe(3);
    expect(s2ByQ.get(match2.session_question_id)?.is_correct).toBe(false);
    expect(Number(s2ByQ.get(match2.session_question_id)?.score_awarded)).toBe(0);
    expect(s2ByQ.get(essay2.session_question_id)?.is_correct).toBeNull();
    expect(s2ByQ.get(essay2.session_question_id)?.score_awarded).toBeNull();
  }, 45_000);
});
