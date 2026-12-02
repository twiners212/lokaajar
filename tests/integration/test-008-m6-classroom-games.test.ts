import "./helpers/test-env";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import { POST as gamesJoinPost } from "@/app/api/v1/games/join/route";
import {
  DELETE as gameSessionDelete,
  GET as gameSessionGet,
} from "@/app/api/v1/games/sessions/[id]/route";
import { POST as gameSessionAnswerPost } from "@/app/api/v1/games/sessions/[id]/answer/route";
import { POST as gameSessionControlPost } from "@/app/api/v1/games/sessions/[id]/control/route";
import { GET as gameSessionSummaryGet } from "@/app/api/v1/games/sessions/[id]/summary/route";
import {
  GET as gameSessionsGet,
  POST as gameSessionsPost,
} from "@/app/api/v1/games/sessions/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as studentGameAnswerPost } from "@/app/api/v1/student/game/answer/route";
import { POST as studentGameJoinPost } from "@/app/api/v1/student/game/join/route";
import { POST as studentGameLookupPost } from "@/app/api/v1/student/game/lookup/route";
import { GET as studentGameStateGet } from "@/app/api/v1/student/game/state/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, withTenantContext } from "@/db";
import { students } from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
import {
  GAME_REALTIME_EVENTS,
  resetGameRealtimeAdapterForTests,
  setGameRealtimeAdapterForTests,
  type GameRealtimeEventName,
} from "@/modules/classroom-games/realtime";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

interface BroadcastCapture {
  channelName: string;
  event: GameRealtimeEventName;
  payload: Record<string, unknown>;
}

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

describe("TEST-008 M6A: 3 Official Classroom Game Modes, Server-Authoritative Scoring, Realtime Namespace & Rate Limiting (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const broadcasts: BroadcastCapture[] = [];

  let tenantAId = "";
  let teacherACookie = "";
  let classroomAId = "";
  let bankAId = "";
  let q1Id = "";
  let q2Id = "";
  let student1Id = "";
  let student2Id = "";

  let tenantBId = "";
  let teacherBCookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailA = `m6-game-a-${runSuffix}@test.lokaajar.id`;
    const emailB = `m6-game-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA, emailB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Game Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Game Alpha",
        admin_email: emailA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string }; academic_year: { id: string } };
    };
    tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    teacherACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const clsRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        {
          academic_year_id: regABody.data.academic_year.id,
          name: "VIII Game",
          grade_level: "8",
          phase: "D",
        },
        { cookie: teacherACookie }
      )
    );
    expect(clsRes.status).toBe(201);
    classroomAId = ((await clsRes.json()) as { data: { classroom: { id: string } } }).data.classroom
      .id;

    const subRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "Ilmu Pengetahuan Alam", default_kktp: 75 },
        { cookie: teacherACookie }
      )
    );
    expect(subRes.status).toBe(201);
    const subjectAId = ((await subRes.json()) as { data: { subject: { id: string } } }).data.subject
      .id;

    student1Id = generateUuidV7();
    student2Id = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(students).values([
        {
          id: student1Id,
          tenant_id: tenantAId,
          classroom_id: classroomAId,
          full_name: "Alya Game",
          student_number: `NIS-GAME-1-${runSuffix}`,
          gender: "P",
        },
        {
          id: student2Id,
          tenant_id: tenantAId,
          classroom_id: classroomAId,
          full_name: "Bagas Game",
          student_number: `NIS-GAME-2-${runSuffix}`,
          gender: "L",
        },
      ]);
    });

    await switchRole(teacherACookie, "TEACHER");

    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectAId, title: "Bank Soal Game IPA", grade_phase: "D" },
        { cookie: teacherACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    bankAId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    const q1Res = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankAId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Fotosintesis",
          difficulty_label: "EASY",
          stem_html: "<p>Gas yang dilepaskan saat fotosintesis adalah?</p>",
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>Nitrogen</p>" },
              { key: "B", label_html: "<p>Oksigen</p>" },
              { key: "C", label_html: "<p>Karbon monoksida</p>" },
              { key: "D", label_html: "<p>Metana</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "B" },
        },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ bankId: bankAId }) }
    );
    expect(q1Res.status).toBe(201);
    q1Id = ((await q1Res.json()) as { data: { question: { id: string } } }).data.question.id;

    const q2Res = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankAId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Hukum Newton",
          difficulty_label: "MEDIUM",
          stem_html: "<p>Satuan SI untuk gaya adalah?</p>",
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>Joule</p>" },
              { key: "B", label_html: "<p>Watt</p>" },
              { key: "C", label_html: "<p>Newton</p>" },
              { key: "D", label_html: "<p>Pascal</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "C" },
        },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ bankId: bankAId }) }
    );
    expect(q2Res.status).toBe(201);
    q2Id = ((await q2Res.json()) as { data: { question: { id: string } } }).data.question.id;

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Game Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Game Beta",
        admin_email: emailB,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    teacherBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
    await switchRole(teacherBCookie, "TEACHER");
  }, 45_000);

  beforeEach(() => {
    resetRateLimitStore();
    broadcasts.length = 0;
    setGameRealtimeAdapterForTests({
      async sendBroadcast(params) {
        broadcasts.push(params);
      },
    });
  });

  afterAll(async () => {
    resetGameRealtimeAdapterForTests();
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("rejects Jelajah Ilmu and executes KUIS_SERENTAK Live & Homework with server-authoritative scoring and wrong-topic summary", async () => {
    const invalidModeRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          game_mode: "JELAJAH_ILMU",
        },
        { cookie: teacherACookie }
      )
    );
    expect(invalidModeRes.status).toBe(400);

    // 1. Create KUIS_SERENTAK (LIVE)
    const createRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          classroom_id: classroomAId,
          title: "Kuis Serentak IPA",
          game_mode: "KUIS_SERENTAK",
          play_mode: "LIVE",
          time_per_question_sec: 30,
        },
        { cookie: teacherACookie }
      )
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as {
      data: {
        game_session: {
          id: string;
          room_code: string;
          realtime_channel: string;
          game_mode: string;
          play_mode: string;
          status: string;
        };
      };
    };
    const sessionId = createBody.data.game_session.id;
    const roomCode = createBody.data.game_session.room_code;
    expect(createBody.data.game_session.realtime_channel).toBe(`lokaajar:game:${sessionId}`);
    expect(createBody.data.game_session.status).toBe("LOBBY");

    // 2. Student lookup (zero NIS/PII, zero answer keys)
    const lookupRes = await studentGameLookupPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/lookup", "POST", {
        room_code: roomCode,
      })
    );
    expect(lookupRes.status).toBe(200);
    const lookupRaw = await lookupRes.text();
    expect(lookupRaw).not.toContain("correct_key");
    expect(lookupRaw).not.toContain("NIS-GAME-");
    const lookupBody = JSON.parse(lookupRaw) as {
      data: { game_session_id: string; students: Array<{ id: string; full_name: string }> };
    };
    expect(lookupBody.data.game_session_id).toBe(sessionId);
    expect(lookupBody.data.students).toHaveLength(2);

    // 3. Two students join without permanent account (student_id + nickname)
    const join1Res = await gamesJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
        room_code: roomCode,
        student_id: student1Id,
      })
    );
    expect(join1Res.status).toBe(200);
    const join1Cookie = extractSessionCookieHeader(join1Res.headers.getSetCookie());
    const join1Body = (await join1Res.json()) as {
      data: { game_participant_token: string; participant: { id: string } };
    };
    expect(join1Cookie).toContain("lokaajar_game_session=");
    expect(join1Body.data.game_participant_token.length).toBeGreaterThan(20);

    const join2Res = await studentGameJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/join", "POST", {
        room_code: roomCode,
        display_name: "Peserta Tamu",
      })
    );
    expect(join2Res.status).toBe(200);
    const join2Body = (await join2Res.json()) as {
      data: { game_participant_token: string };
    };

    // 4. Host START -> emits GAME_STATE_CHANGED without correct_key
    const startRes = await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/control`,
        "POST",
        { action: "START" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(startRes.status).toBe(200);
    const stateChangeBroadcast = broadcasts.find(
      (b) => b.event === GAME_REALTIME_EVENTS.GAME_STATE_CHANGED
    );
    expect(stateChangeBroadcast?.channelName).toBe(`lokaajar:game:${sessionId}`);
    expect(JSON.stringify(stateChangeBroadcast?.payload)).not.toContain("correct_key");

    // 5. Rejects client score tampering via Zod .strict()
    const tamperRes = await gameSessionAnswerPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/answer`,
        "POST",
        {
          question_id: q1Id,
          selected_key: "B",
          score: 999999,
        },
        { cookie: join1Cookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(tamperRes.status).toBe(400);

    // 6. Student 1 answers Q1 correctly, Student 2 answers Q1 wrongly
    const ans1Res = await gameSessionAnswerPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/answer`,
        "POST",
        { question_id: q1Id, selected_key: "B" },
        { cookie: join1Cookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(ans1Res.status).toBe(200);
    const ans1Body = (await ans1Res.json()) as {
      data: { is_correct: boolean; score_awarded: number; participant: { total_score: number } };
    };
    expect(ans1Body.data.is_correct).toBe(true);
    expect(ans1Body.data.score_awarded).toBeGreaterThanOrEqual(100);
    expect(ans1Body.data.score_awarded).toBeLessThanOrEqual(150);

    // Duplicate answer rejected with 409
    const dupAns1Res = await gameSessionAnswerPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/answer`,
        "POST",
        { question_id: q1Id, selected_key: "B" },
        { cookie: join1Cookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(dupAns1Res.status).toBe(409);

    const ans2Res = await studentGameAnswerPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/answer",
        "POST",
        { question_id: q1Id, selected_key: "A" },
        { authorization: `Bearer ${join2Body.data.game_participant_token}` }
      )
    );
    expect(ans2Res.status).toBe(200);
    expect(
      ((await ans2Res.json()) as { data: { is_correct: boolean; score_awarded: number } }).data
    ).toMatchObject({ is_correct: false, score_awarded: 0 });

    // 7. Pause -> Resume -> Next Question -> Students answer Q2 wrongly -> Finish
    expect(
      (
        await gameSessionControlPost(
          createJsonRequest(
            `http://localhost:3000/api/v1/games/sessions/${sessionId}/control`,
            "POST",
            { action: "PAUSE" },
            { cookie: teacherACookie }
          ),
          { params: Promise.resolve({ id: sessionId }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await gameSessionControlPost(
          createJsonRequest(
            `http://localhost:3000/api/v1/games/sessions/${sessionId}/control`,
            "POST",
            { action: "RESUME" },
            { cookie: teacherACookie }
          ),
          { params: Promise.resolve({ id: sessionId }) }
        )
      ).status
    ).toBe(200);

    expect(
      (
        await gameSessionControlPost(
          createJsonRequest(
            `http://localhost:3000/api/v1/games/sessions/${sessionId}/control`,
            "POST",
            { action: "NEXT_QUESTION" },
            { cookie: teacherACookie }
          ),
          { params: Promise.resolve({ id: sessionId }) }
        )
      ).status
    ).toBe(200);

    // Both students get Q2 ("Hukum Newton") wrong
    expect(
      (
        await studentGameAnswerPost(
          createJsonRequest(
            "http://localhost:3000/api/v1/student/game/answer",
            "POST",
            { question_id: q2Id, selected_key: "A" },
            { cookie: join1Cookie }
          )
        )
      ).status
    ).toBe(200);
    expect(
      (
        await studentGameAnswerPost(
          createJsonRequest(
            "http://localhost:3000/api/v1/student/game/answer",
            "POST",
            { question_id: q2Id, selected_key: "B" },
            { authorization: `Bearer ${join2Body.data.game_participant_token}` }
          )
        )
      ).status
    ).toBe(200);

    const finishRes = await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/control`,
        "POST",
        { action: "FINISH" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(finishRes.status).toBe(200);
    expect(broadcasts.some((b) => b.event === GAME_REALTIME_EVENTS.GAME_FINISHED)).toBe(true);

    // 8. Post-game summary highlights "Hukum Newton" as Topik Paling Banyak Salah
    const summaryRes = await gameSessionSummaryGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/summary`,
        "GET",
        undefined,
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as {
      data: {
        leaderboard: Array<{ display_name: string; rank: number }>;
        wrong_topics_summary: Array<{
          topic_tag: string;
          wrong_count: number;
          wrong_rate_pct: number;
        }>;
        hardest_question_ids: string[];
      };
    };
    expect(summaryBody.data.leaderboard[0]?.display_name).toBe("Alya Game");
    expect(summaryBody.data.wrong_topics_summary[0]?.topic_tag).toBe("Hukum Newton");
    expect(summaryBody.data.wrong_topics_summary[0]?.wrong_count).toBe(2);
    expect(summaryBody.data.wrong_topics_summary[0]?.wrong_rate_pct).toBe(100);
    expect(summaryBody.data.hardest_question_ids[0]).toBe(q2Id);

    // 9. Cross-tenant host blocked (404) & student token cross-session blocked (403)
    const crossSummaryRes = await gameSessionSummaryGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${sessionId}/summary`,
        "GET",
        undefined,
        { cookie: teacherBCookie }
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(crossSummaryRes.status).toBe(404);

    // 10. KUIS_SERENTAK HOMEWORK mode (no projector, self-paced all questions)
    const hwRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          game_mode: "QUIZ_HOMEWORK",
          homework_deadline_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        },
        { cookie: teacherACookie }
      )
    );
    expect(hwRes.status).toBe(201);
    const hwSession = (
      (await hwRes.json()) as { data: { game_session: { id: string; room_code: string } } }
    ).data.game_session;

    await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${hwSession.id}/control`,
        "POST",
        { action: "START" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: hwSession.id }) }
    );

    const hwJoinRes = await gamesJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
        room_code: hwSession.room_code,
        display_name: "Siswa PR Mandiri",
      })
    );
    expect(hwJoinRes.status).toBe(200);
    const hwCookie = extractSessionCookieHeader(hwJoinRes.headers.getSetCookie());

    const hwStateRes = await studentGameStateGet(
      createJsonRequest("http://localhost:3000/api/v1/student/game/state", "GET", undefined, {
        cookie: hwCookie,
      })
    );
    expect(hwStateRes.status).toBe(200);
    const hwStateText = await hwStateRes.text();
    expect(hwStateText).not.toContain("correct_key");
    const hwStateBody = JSON.parse(hwStateText) as { data: { questions: unknown[] } };
    expect(hwStateBody.data.questions).toHaveLength(2);

    // Answering Q2 first (self-paced out-of-order) succeeds in HOMEWORK mode
    const hwAnsRes = await studentGameAnswerPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/answer",
        "POST",
        { question_id: q2Id, selected_key: "C" },
        { cookie: hwCookie }
      )
    );
    expect(hwAnsRes.status).toBe(200);
    expect(
      ((await hwAnsRes.json()) as { data: { score_awarded: number } }).data.score_awarded
    ).toBe(100);

    // Token from Session 1 cannot submit to Homework Session 2 (403 FORBIDDEN_ROLE)
    const crossSessionAns = await gameSessionAnswerPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${hwSession.id}/answer`,
        "POST",
        { question_id: q1Id, selected_key: "B" },
        { cookie: join1Cookie }
      ),
      { params: Promise.resolve({ id: hwSession.id }) }
    );
    expect(crossSessionAns.status).toBe(403);
  }, 45_000);

  it("executes TARIK_TAMBANG_TIM (average-pull fairness + Split-Screen) and TANTANGAN_KELAS (co-op HP scaling) + rate limiting", async () => {
    // 1. TARIK_TAMBANG_TIM Live with 3 students (2 on Team A, 1 on Team B)
    const tugCreateRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          game_mode: "TARIK_TAMBANG_TIM",
          play_mode: "LIVE",
        },
        { cookie: teacherACookie }
      )
    );
    expect(tugCreateRes.status).toBe(201);
    const tugSession = (
      (await tugCreateRes.json()) as { data: { game_session: { id: string; room_code: string } } }
    ).data.game_session;

    const p1 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: tugSession.room_code,
          display_name: "Tarik A1",
        })
      )
    ).json()) as { data: { game_participant_token: string; participant: { team_side: string } } };
    const p2 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: tugSession.room_code,
          display_name: "Tarik B1",
        })
      )
    ).json()) as { data: { game_participant_token: string; participant: { team_side: string } } };
    const p3 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: tugSession.room_code,
          display_name: "Tarik A2",
        })
      )
    ).json()) as { data: { game_participant_token: string; participant: { team_side: string } } };

    expect(p1.data.participant.team_side).toBe("A");
    expect(p2.data.participant.team_side).toBe("B");
    expect(p3.data.participant.team_side).toBe("A");

    await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${tugSession.id}/control`,
        "POST",
        { action: "START" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: tugSession.id }) }
    );

    // All 3 answer Q1 correctly -> Team A avg = (100+100)/2 = 100, Team B avg = 100/1 = 100 -> DRAW (rope = 0)!
    for (const tok of [
      p1.data.game_participant_token,
      p2.data.game_participant_token,
      p3.data.game_participant_token,
    ]) {
      const r = await studentGameAnswerPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/game/answer",
          "POST",
          { question_id: q1Id, selected_key: "B" },
          { authorization: `Bearer ${tok}` }
        )
      );
      expect(r.status).toBe(200);
    }

    const tugHostView = (await (
      await gameSessionGet(
        createJsonRequest(
          `http://localhost:3000/api/v1/games/sessions/${tugSession.id}`,
          "GET",
          undefined,
          { cookie: teacherACookie }
        ),
        { params: Promise.resolve({ id: tugSession.id }) }
      )
    ).json()) as {
      data: {
        tug_of_war: {
          team_a_count: number;
          team_b_count: number;
          team_a_avg_pull: number;
          team_b_avg_pull: number;
          rope_position: number;
          winner_team: string;
        };
      };
    };
    expect(tugHostView.data.tug_of_war).toMatchObject({
      team_a_count: 2,
      team_b_count: 1,
      team_a_avg_pull: 100,
      team_b_avg_pull: 100,
      rope_position: 0,
      winner_team: "DRAW",
    });

    // 2. TARIK_TAMBANG_TIM SPLIT_SCREEN (no student phones)
    const splitRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          game_mode: "TARIK_TAMBANG_TIM",
          play_mode: "SPLIT_SCREEN",
        },
        { cookie: teacherACookie }
      )
    );
    expect(splitRes.status).toBe(201);
    const splitSession = (
      (await splitRes.json()) as { data: { game_session: { id: string; room_code: string } } }
    ).data.game_session;

    // Phone join blocked for SPLIT_SCREEN
    const splitPhoneJoin = await gamesJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
        room_code: splitSession.room_code,
        display_name: "HP Nyasar",
      })
    );
    expect(splitPhoneJoin.status).toBe(409);

    await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${splitSession.id}/control`,
        "POST",
        { action: "START" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: splitSession.id }) }
    );

    const splitAnsA = await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${splitSession.id}/control`,
        "POST",
        {
          action: "SPLIT_SCREEN_ANSWER",
          team_side: "A",
          question_id: q1Id,
          selected_key: "B",
        },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: splitSession.id }) }
    );
    expect(splitAnsA.status).toBe(200);
    const splitAnsABody = (await splitAnsA.json()) as {
      data: { split_screen_result: { is_correct: boolean; tug_of_war: { rope_position: number } } };
    };
    expect(splitAnsABody.data.split_screen_result.is_correct).toBe(true);
    expect(splitAnsABody.data.split_screen_result.tug_of_war.rope_position).toBeGreaterThan(0);

    // 3. TANTANGAN_KELAS (Co-op Boss HP scales with participant count)
    const coopRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          game_mode: "TANTANGAN_KELAS",
          boss_name: "Naga Aljabar",
          hp_per_question_per_participant: 70,
        },
        { cookie: teacherACookie }
      )
    );
    expect(coopRes.status).toBe(201);
    const coopSession = (
      (await coopRes.json()) as {
        data: {
          game_session: {
            id: string;
            room_code: string;
            coop_boss: { boss_hp_max: number; boss_hp_current: number };
          };
        };
      }
    ).data.game_session;
    // Initially 1 * 2 questions * 70 = 140
    expect(coopSession.coop_boss.boss_hp_max).toBe(140);

    const coopP1 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: coopSession.room_code,
          display_name: "Coop 1",
        })
      )
    ).json()) as { data: { game_participant_token: string; coop_boss: { boss_hp_max: number } } };
    const coopP2 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: coopSession.room_code,
          display_name: "Coop 2",
        })
      )
    ).json()) as { data: { game_participant_token: string; coop_boss: { boss_hp_max: number } } };
    const coopP3 = (await (
      await gamesJoinPost(
        createJsonRequest("http://localhost:3000/api/v1/games/join", "POST", {
          room_code: coopSession.room_code,
          display_name: "Coop 3",
        })
      )
    ).json()) as { data: { game_participant_token: string; coop_boss: { boss_hp_max: number } } };

    // Scaled to 3 * 2 * 70 = 420
    expect(coopP1.data.coop_boss.boss_hp_max).toBe(140);
    expect(coopP2.data.coop_boss.boss_hp_max).toBe(280);
    expect(coopP3.data.coop_boss.boss_hp_max).toBe(420);

    await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${coopSession.id}/control`,
        "POST",
        { action: "START" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: coopSession.id }) }
    );

    const hitRes = await studentGameAnswerPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/answer",
        "POST",
        { question_id: q1Id, selected_key: "B" },
        { authorization: `Bearer ${coopP1.data.game_participant_token}` }
      )
    );
    expect(hitRes.status).toBe(200);
    const hitBody = (await hitRes.json()) as {
      data: { score_awarded: number; coop_boss: { boss_hp_current: number; boss_hp_max: number } };
    };
    expect(hitBody.data.score_awarded).toBeGreaterThanOrEqual(100);
    expect(hitBody.data.coop_boss.boss_hp_current).toBe(420 - hitBody.data.score_awarded);

    // Finish coop session and verify list + delete
    await gameSessionControlPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${coopSession.id}/control`,
        "POST",
        { action: "FINISH" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: coopSession.id }) }
    );

    const listRes = await gameSessionsGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions?game_mode=TANTANGAN_KELAS",
        "GET",
        undefined,
        { cookie: teacherACookie }
      )
    );
    expect(listRes.status).toBe(200);
    expect(
      (
        (await listRes.json()) as { data: { game_sessions: Array<{ id: string }> } }
      ).data.game_sessions.some((g) => g.id === coopSession.id)
    ).toBe(true);

    const delRes = await gameSessionDelete(
      createJsonRequest(
        `http://localhost:3000/api/v1/games/sessions/${coopSession.id}`,
        "DELETE",
        undefined,
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: coopSession.id }) }
    );
    expect(delRes.status).toBe(200);

    // 4. Rate limit on public game join returns 429 + Retry-After
    resetRateLimitStore();
    for (let i = 0; i < 30; i += 1) {
      const okProbe = await gamesJoinPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/games/join",
          "POST",
          { room_code: "ZZZZ99", display_name: `Probe-${i}` },
          { "x-forwarded-for": "203.0.113.77" }
        )
      );
      expect(okProbe.status).toBe(404);
    }
    const rateLimited = await gamesJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/join",
        "POST",
        { room_code: "ZZZZ99", display_name: "Probe-30" },
        { "x-forwarded-for": "203.0.113.77" }
      )
    );
    expect(rateLimited.status).toBe(429);
    expect(Number(rateLimited.headers.get("retry-after"))).toBeGreaterThan(0);
  }, 45_000);

  it("enforces game participant device-cookie binding on student_id re-join and rejects student_id when classroom_id is null", async () => {
    // 1. Session tied to classroomAId
    const classGameRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          classroom_id: classroomAId,
          title: "Kuis Pengikatan Perangkat Game",
          game_mode: "KUIS_SERENTAK",
          play_mode: "LIVE",
          allow_nickname: false,
        },
        { cookie: teacherACookie }
      )
    );
    expect(classGameRes.status).toBe(201);
    const classSession = (
      (await classGameRes.json()) as {
        data: { game_session: { id: string; room_code: string } };
      }
    ).data.game_session;

    // Student 1 joins for the first time
    const firstJoinRes = await studentGameJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/join", "POST", {
        room_code: classSession.room_code,
        student_id: student1Id,
      })
    );
    expect(firstJoinRes.status).toBe(200);
    const student1Cookie = extractSessionCookieHeader(firstJoinRes.headers.getSetCookie());
    expect(student1Cookie).toContain("lokaajar_game_session=");
    const firstJoinBody = (await firstJoinRes.json()) as {
      data: { participant: { id: string; student_id: string | null } };
    };
    expect(firstJoinBody.data.participant.student_id).toBe(student1Id);

    // (a) Same student re-joining by student_id WITH their lokaajar_game_session cookie succeeds (200)
    const rejoinSameDeviceRes = await studentGameJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/join",
        "POST",
        {
          room_code: classSession.room_code,
          student_id: student1Id,
        },
        { cookie: student1Cookie }
      )
    );
    expect(rejoinSameDeviceRes.status).toBe(200);
    const rejoinBody = (await rejoinSameDeviceRes.json()) as {
      data: { participant: { id: string; student_id: string | null } };
    };
    expect(rejoinBody.data.participant.id).toBe(firstJoinBody.data.participant.id);
    expect(rejoinBody.data.participant.student_id).toBe(student1Id);

    // (b) Second device calling join with the same student_id WITHOUT that cookie is rejected (409 DEVICE_MISMATCH)
    const secondDeviceNoCookieRes = await studentGameJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/join", "POST", {
        room_code: classSession.room_code,
        student_id: student1Id,
      })
    );
    expect(secondDeviceNoCookieRes.status).toBe(409);
    expect(((await secondDeviceNoCookieRes.json()) as { error: { code: string } }).error.code).toBe(
      "DEVICE_MISMATCH"
    );

    // Also verify another student's valid cookie cannot hijack student1Id
    const student2JoinRes = await studentGameJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/join", "POST", {
        room_code: classSession.room_code,
        student_id: student2Id,
      })
    );
    expect(student2JoinRes.status).toBe(200);
    const student2Cookie = extractSessionCookieHeader(student2JoinRes.headers.getSetCookie());

    const hijackAttemptRes = await gamesJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/join",
        "POST",
        {
          room_code: classSession.room_code,
          student_id: student1Id,
        },
        { cookie: student2Cookie }
      )
    );
    expect(hijackAttemptRes.status).toBe(409);
    expect(((await hijackAttemptRes.json()) as { error: { code: string } }).error.code).toBe(
      "DEVICE_MISMATCH"
    );

    // 2. Session with classroom_id === null (open room)
    const openGameRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankAId,
          title: "Kuis Terbuka Tanpa Kelas",
          game_mode: "KUIS_SERENTAK",
          play_mode: "LIVE",
          allow_nickname: true,
        },
        { cookie: teacherACookie }
      )
    );
    expect(openGameRes.status).toBe(201);
    const openSession = (
      (await openGameRes.json()) as {
        data: { game_session: { id: string; room_code: string; classroom_id: string | null } };
      }
    ).data.game_session;
    expect(openSession.classroom_id).toBeNull();

    // (c) Calling join with student_id on a session with classroom_id === null is rejected (400 VALIDATION_ERROR)
    const invalidStudentIdJoinRes = await studentGameJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/game/join", "POST", {
        room_code: openSession.room_code,
        student_id: student1Id,
      })
    );
    expect(invalidStudentIdJoinRes.status).toBe(400);
    expect(((await invalidStudentIdJoinRes.json()) as { error: { code: string } }).error.code).toBe(
      "VALIDATION_ERROR"
    );
  }, 30_000);
});
