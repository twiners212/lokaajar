import "./helpers/test-env";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { ErrorEvent } from "@sentry/nextjs";
import { eq, inArray, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyVersionedMigrations } from "../../scripts/run-migrations";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import {
  GET as cronTenantDeletionsGet,
  POST as cronTenantDeletionsPost,
} from "@/app/api/internal/cron/tenant-deletions/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import { POST as publishExamPost } from "@/app/api/v1/exam-sessions/[id]/publish/route";
import { POST as examSessionsPost } from "@/app/api/v1/exam-sessions/route";
import { POST as gameSessionsPost } from "@/app/api/v1/games/sessions/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as studentExamJoinPost } from "@/app/api/v1/student/exam/join/route";
import { POST as studentExamLookupPost } from "@/app/api/v1/student/exam/lookup/route";
import { POST as studentExamSyncPost } from "@/app/api/v1/student/exam/sync/route";
import { POST as studentGameJoinPost } from "@/app/api/v1/student/game/join/route";
import { POST as studentGameLookupPost } from "@/app/api/v1/student/game/lookup/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, withTenantContext } from "@/db";
import {
  authUsers,
  curriculumCpReferences,
  examAttempts,
  examSessions,
  gameSessions,
  students,
  subscriptionPlans,
  tenantMemberships,
  tenants,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { seedSystemData } from "@/db/seeds/system-seed";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetEnvCache } from "@/lib/env";
import { logger } from "@/lib/logger";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { redactSentryEvent } from "@/lib/sentry";
import { generateUuidV7 } from "@/lib/uuid";
import { middleware } from "@/middleware";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

const execFileAsync = promisify(execFile);

function expectNumericRetryAfter(res: Response): void {
  const retryAfter = res.headers.get("retry-after");
  expect(retryAfter).toBeTruthy();
  expect(retryAfter).toMatch(/^\d+$/);
  expect(Number(retryAfter)).toBeGreaterThan(0);
}

describe("TEST-005 #5 & OPS-004/OPS-007/SEC-007: M7 Hardening, Rate Limiting, Security Headers, Log/Sentry Redaction & System Seed Cleanliness (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantId = "";
  let staffCookie = "";
  let student1Id = "";
  let student2Id = "";
  let examSessionCode = "";
  let examActiveToken = "";
  let gameRoomCode = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const adminEmail = `m7-hardening-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminEmail);

    const regRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M7 Hardening ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Hardening",
        admin_email: adminEmail,
        password: "StrongPassword!2026",
        initial_roles: ["SCHOOL_ADMIN", "TEACHER"],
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
          name: "VIII M7",
          grade_level: "8",
          phase: "D",
        },
        { cookie: staffCookie }
      )
    );
    expect(clsRes.status).toBe(201);
    const classroomId = ((await clsRes.json()) as { data: { classroom: { id: string } } }).data
      .classroom.id;

    const subRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "MTK8", name: "Matematika M7", default_kktp: 75 },
        { cookie: staffCookie }
      )
    );
    expect(subRes.status).toBe(201);
    const subjectId = ((await subRes.json()) as { data: { subject: { id: string } } }).data.subject
      .id;

    student1Id = generateUuidV7();
    student2Id = generateUuidV7();
    await withTenantContext(tenantId, async (tx) => {
      await tx.insert(students).values([
        {
          id: student1Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: "Siswa Hardening Satu",
          student_number: `NIS-M7-1-${runSuffix}`,
          gender: "L",
        },
        {
          id: student2Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: "Siswa Hardening Dua",
          student_number: `NIS-M7-2-${runSuffix}`,
          gender: "P",
        },
      ]);
    });

    const switchRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "TEACHER" },
        { cookie: staffCookie }
      )
    );
    expect(switchRes.status).toBe(200);

    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectId, title: `Bank M7 ${runSuffix}`, grade_phase: "D" },
        { cookie: staffCookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    const qRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Aljabar",
          difficulty_label: "EASY",
          weight: 1,
          stem_html: "<p>Hasil dari 2 + 3 adalah?</p>",
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: "<p>4</p>" },
              { key: "B", label_html: "<p>5</p>" },
              { key: "C", label_html: "<p>6</p>" },
              { key: "D", label_html: "<p>7</p>" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "B" },
        },
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(qRes.status).toBe(201);

    const sessionRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomId,
          subject_id: subjectId,
          question_bank_id: bankId,
          title: `Ujian M7 ${runSuffix}`,
          pin: "4821",
          duration_minutes: 30,
          grace_window_sec: 30,
          strict_mode: true,
          max_strikes: 3,
        },
        { cookie: staffCookie }
      )
    );
    expect(sessionRes.status).toBe(201);
    const examSessionId = ((await sessionRes.json()) as { data: { exam_session: { id: string } } })
      .data.exam_session.id;

    const pubRes = await publishExamPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionId}/publish`,
        "POST",
        {},
        { cookie: staffCookie }
      ),
      { params: Promise.resolve({ id: examSessionId }) }
    );
    expect(pubRes.status).toBe(200);
    const pubBody = (await pubRes.json()) as {
      data: { exam_session: { session_code: string; active_token: string | null } };
    };
    examSessionCode = pubBody.data.exam_session.session_code;
    examActiveToken = pubBody.data.exam_session.active_token ?? "";

    const gameRes = await gameSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/games/sessions",
        "POST",
        {
          bank_id: bankId,
          classroom_id: classroomId,
          title: `Kuis M7 ${runSuffix}`,
          game_mode: "KUIS_SERENTAK",
          play_mode: "LIVE",
          time_per_question_sec: 30,
          max_participants: 60,
        },
        { cookie: staffCookie }
      )
    );
    expect(gameRes.status).toBe(201);
    gameRoomCode = ((await gameRes.json()) as { data: { game_session: { room_code: string } } })
      .data.game_session.room_code;
  }, 60_000);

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
        const [remainingTenants] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(tenants)
          .where(inArray(tenants.id, createdTenantIds));
        const [remainingUsers] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(authUsers)
          .where(inArray(authUsers.email, createdUserEmails));
        const [remainingExamSessions] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(examSessions)
          .where(inArray(examSessions.tenant_id, createdTenantIds));
        const [remainingExamAttempts] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(examAttempts)
          .where(inArray(examAttempts.tenant_id, createdTenantIds));
        const [remainingGameSessions] = await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(gameSessions)
          .where(inArray(gameSessions.tenant_id, createdTenantIds));

        expect(remainingTenants?.count ?? 0).toBe(0);
        expect(remainingUsers?.count ?? 0).toBe(0);
        expect(remainingExamSessions?.count ?? 0).toBe(0);
        expect(remainingExamAttempts?.count ?? 0).toBe(0);
        expect(remainingGameSessions?.count ?? 0).toBe(0);
      } finally {
        await handle.close();
      }
    }

    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("enforces SEC-004 rate limiting (429 RATE_LIMIT_EXCEEDED + numeric Retry-After) on staff auth, student exam lookup/join/sync, and student game lookup/join", async () => {
    // 1. Staff Auth: POST /api/auth/sign-in/email (>10 req / 15m per IP + email)
    for (let i = 0; i < 10; i += 1) {
      const res = await authPost(
        createJsonRequest(
          "http://localhost:3000/api/auth/sign-in/email",
          "POST",
          {
            email: `auth-rl-${i}-${runSuffix}@test.lokaajar.id`,
            password: "WrongPassword!2026",
          },
          { "x-forwarded-for": "203.0.113.101" }
        )
      );
      expect(res.status).not.toBe(429);
    }

    const authBlocked = await authPost(
      createJsonRequest(
        "http://localhost:3000/api/auth/sign-in/email",
        "POST",
        {
          email: `auth-rl-11-${runSuffix}@test.lokaajar.id`,
          password: "WrongPassword!2026",
        },
        { "x-forwarded-for": "203.0.113.101" }
      )
    );
    expect(authBlocked.status).toBe(429);
    expectNumericRetryAfter(authBlocked);
    const authBlockedBody = (await authBlocked.json()) as {
      ok: boolean;
      error: { code: string };
    };
    expect(authBlockedBody.ok).toBe(false);
    expect(authBlockedBody.error.code).toBe("RATE_LIMIT_EXCEEDED");

    // 2a. Student Exam Lookup: 15 req / 5m per x-forwarded-for IP
    resetRateLimitStore();
    for (let i = 0; i < 15; i += 1) {
      const res = await studentExamLookupPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/exam/lookup",
          "POST",
          {
            session_code: examSessionCode,
            pin: "4821",
            ...(examActiveToken ? { active_token: examActiveToken } : {}),
          },
          { "x-forwarded-for": "198.51.100.11" }
        )
      );
      expect(res.status).toBe(200);
    }

    const examLookupBlocked = await studentExamLookupPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/lookup",
        "POST",
        {
          session_code: examSessionCode,
          pin: "4821",
          ...(examActiveToken ? { active_token: examActiveToken } : {}),
        },
        { "x-forwarded-for": "198.51.100.11" }
      )
    );
    expect(examLookupBlocked.status).toBe(429);
    expectNumericRetryAfter(examLookupBlocked);
    expect(((await examLookupBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );

    // 2b. Student Exam Join: 15 req / 5m per x-forwarded-for IP
    resetRateLimitStore();
    for (let i = 0; i < 15; i += 1) {
      const res = await studentExamJoinPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/exam/join",
          "POST",
          {
            session_code: "NONEXISTENT99",
            pin: "4821",
            student_id: student1Id,
          },
          { "x-forwarded-for": "198.51.100.12" }
        )
      );
      expect(res.status).not.toBe(429);
    }

    const examJoinBlocked = await studentExamJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/join",
        "POST",
        {
          session_code: examSessionCode,
          pin: "4821",
          ...(examActiveToken ? { active_token: examActiveToken } : {}),
          student_id: student1Id,
        },
        { "x-forwarded-for": "198.51.100.12" }
      )
    );
    expect(examJoinBlocked.status).toBe(429);
    expectNumericRetryAfter(examJoinBlocked);
    expect(((await examJoinBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );

    // 3. Student Exam Sync: 12 req / min per attempt_id (independent of IP)
    resetRateLimitStore();
    const join1Res = await studentExamJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/join",
        "POST",
        {
          session_code: examSessionCode,
          pin: "4821",
          ...(examActiveToken ? { active_token: examActiveToken } : {}),
          student_id: student1Id,
        },
        { "x-forwarded-for": "198.51.100.21" }
      )
    );
    expect(join1Res.status).toBe(200);
    const student1Cookie = extractSessionCookieHeader(join1Res.headers.getSetCookie());
    const join1Data = (
      (await join1Res.json()) as {
        data: { questions: Array<{ session_question_id: string }> };
      }
    ).data;
    const sessionQuestionId = join1Data.questions[0]!.session_question_id;

    const join2Res = await studentExamJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/join",
        "POST",
        {
          session_code: examSessionCode,
          pin: "4821",
          ...(examActiveToken ? { active_token: examActiveToken } : {}),
          student_id: student2Id,
        },
        { "x-forwarded-for": "198.51.100.22" }
      )
    );
    expect(join2Res.status).toBe(200);
    const student2Cookie = extractSessionCookieHeader(join2Res.headers.getSetCookie());

    for (let seq = 1; seq <= 12; seq += 1) {
      const syncRes = await studentExamSyncPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/exam/sync",
          "POST",
          {
            network_status: "ONLINE",
            answers: [
              {
                session_question_id: sessionQuestionId,
                client_seq: seq,
                answer_payload: { selected_key: "B" },
                is_flagged_unsure: false,
              },
            ],
          },
          {
            cookie: student1Cookie,
            // Vary IP across requests to confirm sync limiter keys on attempt_id
            "x-forwarded-for": `198.51.100.${30 + seq}`,
          }
        )
      );
      expect(syncRes.status).toBe(200);
    }

    const syncBlocked = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { network_status: "ONLINE", answers: [] },
        {
          cookie: student1Cookie,
          "x-forwarded-for": "198.51.100.99",
        }
      )
    );
    expect(syncBlocked.status).toBe(429);
    expectNumericRetryAfter(syncBlocked);
    expect(((await syncBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );

    // Student 2's attempt_id remains unaffected even behind same NAT IP
    const student2SyncRes = await studentExamSyncPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/sync",
        "POST",
        { network_status: "ONLINE", answers: [] },
        {
          cookie: student2Cookie,
          "x-forwarded-for": "198.51.100.99",
        }
      )
    );
    expect(student2SyncRes.status).toBe(200);

    // 4a. Student Game Lookup: 30 req / 5m per x-forwarded-for IP
    resetRateLimitStore();
    for (let i = 0; i < 30; i += 1) {
      const res = await studentGameLookupPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/game/lookup",
          "POST",
          { room_code: gameRoomCode },
          { "x-forwarded-for": "198.51.100.141" }
        )
      );
      expect(res.status).toBe(200);
    }

    const gameLookupBlocked = await studentGameLookupPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/lookup",
        "POST",
        { room_code: gameRoomCode },
        { "x-forwarded-for": "198.51.100.141" }
      )
    );
    expect(gameLookupBlocked.status).toBe(429);
    expectNumericRetryAfter(gameLookupBlocked);
    expect(((await gameLookupBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );

    // 4b. Student Game Join: 30 req / 5m per x-forwarded-for IP
    resetRateLimitStore();
    for (let i = 0; i < 30; i += 1) {
      const res = await studentGameJoinPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/student/game/join",
          "POST",
          {
            room_code: "NOPE99",
            display_name: `Pemain ${i}`,
          },
          { "x-forwarded-for": "198.51.100.142" }
        )
      );
      expect(res.status).not.toBe(429);
    }

    const gameJoinBlocked = await studentGameJoinPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/game/join",
        "POST",
        {
          room_code: gameRoomCode,
          display_name: "Pemain Ke-31",
        },
        { "x-forwarded-for": "198.51.100.142" }
      )
    );
    expect(gameJoinBlocked.status).toBe(429);
    expectNumericRetryAfter(gameJoinBlocked);
    expect(((await gameJoinBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "RATE_LIMIT_EXCEEDED"
    );
  }, 60_000);

  it("attaches mandatory OPS-007 HTTP security headers and valid x-request-id across public, auth, and API routes", () => {
    const routes = [
      "http://localhost:3000/",
      "http://localhost:3000/syarat-ketentuan",
      "http://localhost:3000/masuk",
      "http://localhost:3000/api/auth/sign-in/email",
      "http://localhost:3000/api/v1/student/exam/sync",
      "http://localhost:3000/api/health?probe=ready",
    ];

    for (const url of routes) {
      const req = new NextRequest(url);
      const res = middleware(req);

      expect(res.headers.get("Strict-Transport-Security")).toBe(
        "max-age=63072000; includeSubDomains; preload"
      );

      const csp = res.headers.get("Content-Security-Policy") ?? "";
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");

      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("Permissions-Policy")).toBe(
        "camera=(self), microphone=(), geolocation=()"
      );

      const generatedReqId = res.headers.get("x-request-id");
      expect(generatedReqId).toBeTruthy();
      expect(generatedReqId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    }

    // Preserves valid caller x-request-id and regenerates invalid/unsafe values
    const validReq = new NextRequest("http://localhost:3000/api/v1/student/exam/sync", {
      headers: { "x-request-id": "req_m7_valid_1234" },
    });
    expect(middleware(validReq).headers.get("x-request-id")).toBe("req_m7_valid_1234");

    const invalidReq = new NextRequest("http://localhost:3000/api/v1/student/exam/sync", {
      headers: { "x-request-id": "bad id!" },
    });
    const regenerated = middleware(invalidReq).headers.get("x-request-id");
    expect(regenerated).toBeTruthy();
    expect(regenerated).not.toBe("bad id!");
  });

  it("redacts all SEC-007 PII and secret patterns across logger.info/warn/error and Sentry redactSentryEvent", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // Dynamically construct synthetic tokens/credentials so static secret scanners never flag literals
    const syntheticJwt = [
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: "student-attempt-m7" })).toString("base64url"),
      "syntheticSigM7TestOnly",
    ].join(".");
    const dbCredSecret = "m7DbSecretPass99";
    const syntheticPgUrl = `postgresql://lokaajar_app:${dbCredSecret}@db.internal.example:5432/postgres`;
    const sensitiveNeedles = [
      "guru.m7@sekolah.example",
      "siswa.m7@sekolah.example",
      syntheticJwt,
      dbCredSecret,
      "session-cookie-secret-m7",
      "exam-cookie-jwt-secret-m7",
      "pin-rahasia-4821",
      "pin-hash-argon2-m7",
      "Budi Santoso Lengkap",
      "Ani Wijaya Siswa",
      "2026991100",
      "0088776655",
      "2026000188",
      "UltraSecretPassword!99",
    ];

    const payloadMetadata = {
      email: "guru.m7@sekolah.example",
      cookie: "session-cookie-secret-m7",
      cookies: "lokaajar.session_token=session-cookie-secret-m7",
      authorization: `Bearer ${syntheticJwt}`,
      pin: "pin-rahasia-4821",
      pin_hash: "pin-hash-argon2-m7",
      full_name: "Budi Santoso Lengkap",
      student_name: "Ani Wijaya Siswa",
      nis: "2026991100",
      nisn: "0088776655",
      student_number: "2026000188",
      password: "UltraSecretPassword!99",
      note: `Kontak siswa.m7@sekolah.example gagal di ${syntheticPgUrl} dengan lokaajar_exam_session=exam-cookie-jwt-secret-m7`,
    };

    logger.info({
      module: "m7-audit",
      event: "info_check",
      metadata: payloadMetadata,
    });
    logger.warn({
      module: "m7-audit",
      event: "warn_check",
      metadata: payloadMetadata,
    });
    logger.error({
      module: "m7-audit",
      event: "error_check",
      metadata: payloadMetadata,
      error: new Error(
        `Auth failed for siswa.m7@sekolah.example via Bearer ${syntheticJwt} on ${syntheticPgUrl} cookie lokaajar.session_token=session-cookie-secret-m7`
      ),
    });

    const emittedLogs = [
      String(logSpy.mock.calls[0]?.[0] ?? ""),
      String(warnSpy.mock.calls[0]?.[0] ?? ""),
      String(errorSpy.mock.calls[0]?.[0] ?? ""),
    ];

    for (const line of emittedLogs) {
      for (const needle of sensitiveNeedles) {
        expect(line).not.toContain(needle);
      }
      const parsed = JSON.parse(line) as { metadata: Record<string, unknown> };
      expect(parsed.metadata.email).toBe("[REDACTED]");
      expect(parsed.metadata.cookie).toBe("[REDACTED]");
      expect(parsed.metadata.cookies).toBe("[REDACTED]");
      expect(parsed.metadata.authorization).toBe("[REDACTED]");
      expect(parsed.metadata.pin).toBe("[REDACTED]");
      expect(parsed.metadata.pin_hash).toBe("[REDACTED]");
      expect(parsed.metadata.full_name).toBe("[REDACTED]");
      expect(parsed.metadata.student_name).toBe("[REDACTED]");
      expect(parsed.metadata.nis).toBe("[REDACTED]");
      expect(parsed.metadata.nisn).toBe("[REDACTED]");
      expect(parsed.metadata.student_number).toBe("[REDACTED]");
      expect(parsed.metadata.password).toBe("[REDACTED]");
      expect(parsed.metadata.note).toContain("[REDACTED_EMAIL]");
      expect(parsed.metadata.note).toContain("[REDACTED_DATABASE_URL]");
      expect(parsed.metadata.note).toContain("lokaajar_exam_session=[REDACTED]");
    }

    const mockSentryEvent: ErrorEvent = {
      type: undefined,
      message: `Error for siswa.m7@sekolah.example Bearer ${syntheticJwt} ${syntheticPgUrl}`,
      request: {
        url: "https://lokaajar.example/api/v1/student/exam/sync?email=guru.m7@sekolah.example",
        headers: {
          authorization: `Bearer ${syntheticJwt}`,
          cookie: "lokaajar.session_token=session-cookie-secret-m7",
          "set-cookie": "lokaajar_exam_session=exam-cookie-jwt-secret-m7",
        },
        cookies: { lokaajar_exam_session: "exam-cookie-jwt-secret-m7" },
        query_string: "email=siswa.m7@sekolah.example",
        data: { ...payloadMetadata },
      },
      user: {
        id: "user-uuid-m7",
        email: "guru.m7@sekolah.example",
        username: "Budi Santoso Lengkap",
        ip_address: "203.0.113.10",
      },
      extra: { ...payloadMetadata },
      contexts: {
        student_payload: {
          student_name: "Ani Wijaya Siswa",
          nis: "2026991100",
          nisn: "0088776655",
          pin_hash: "pin-hash-argon2-m7",
        },
      },
      tags: {
        email: "guru.m7@sekolah.example",
      },
      breadcrumbs: [
        {
          message: `Sync with Bearer ${syntheticJwt}`,
          data: {
            nisn: "0088776655",
            student_name: "Ani Wijaya Siswa",
            password: "UltraSecretPassword!99",
          },
        },
      ],
      exception: {
        values: [
          {
            type: "Error",
            value: `DB failure ${syntheticPgUrl} for guru.m7@sekolah.example`,
          },
        ],
      },
    };

    const sanitizedSentry = redactSentryEvent(mockSentryEvent);
    expect(sanitizedSentry).not.toBeNull();
    const serializedSentry = JSON.stringify(sanitizedSentry);

    for (const needle of sensitiveNeedles) {
      expect(serializedSentry).not.toContain(needle);
    }
    expect(sanitizedSentry?.user?.id).toBe("user-uuid-m7");
    expect(sanitizedSentry?.user?.email).toBe("[REDACTED]");
    expect(sanitizedSentry?.request?.cookies).toEqual({ redacted: "[REDACTED]" });
    expect((sanitizedSentry?.extra as Record<string, unknown>)?.student_name).toBe("[REDACTED]");
    expect((sanitizedSentry?.extra as Record<string, unknown>)?.nis).toBe("[REDACTED]");
    expect((sanitizedSentry?.extra as Record<string, unknown>)?.nisn).toBe("[REDACTED]");
  });

  it("verifies OPS-004 system seed cleanliness: populates 4 plans + 25 CP references with zero dummy fixtures in tenant/user/student/qbank/curriculum tables", async () => {
    const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
    expect(migrationUrl).toBeTruthy();

    // 1. Run seedSystemData() directly on lokaajar_test and verify idempotent reference counts
    const testHandle = createMigrationDb(migrationUrl);
    try {
      const summary = await seedSystemData(testHandle.db);
      expect(summary.schema).toBe("lokaajar_test");
      expect(summary.plansSeeded).toBe(4);
      expect(summary.cpReferencesSeeded).toBe(25);

      const plans = await testHandle.db.select().from(subscriptionPlans);
      const cpRefs = await testHandle.db.select().from(curriculumCpReferences);
      expect(plans).toHaveLength(4);
      expect(plans.map((p) => p.code).sort()).toEqual(["BESAR", "HEMAT", "STANDAR", "TRIAL"]);
      expect(cpRefs).toHaveLength(25);
      expect(cpRefs.every((cp) => cp.regulation_code === "PERMENDIKDASMEN_13_2025")).toBe(true);
    } finally {
      await testHandle.close();
    }

    // 2. Run migrations + system-seed CLI in a clean isolated ephemeral schema to prove
    // zero dummy fixtures (0 tenants, auth_users, students, question_banks, curriculum_documents)
    // without racing other integration test files running in parallel on lokaajar_test.
    const probeSchema = `lokaajar_ops004_${runSuffix}`;
    const probeHandle = createMigrationDb(migrationUrl);
    const tsxCliPath = path.resolve(process.cwd(), "node_modules/tsx/dist/cli.mjs");

    try {
      await applyVersionedMigrations({
        targetSchema: probeSchema,
        connectionString: migrationUrl!,
      });

      await execFileAsync(process.execPath, [tsxCliPath, "src/db/seeds/system-seed.ts"], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DB_SCHEMA: probeSchema,
          NODE_ENV: "test",
        },
      });

      const countsRows = await probeHandle.client<
        {
          plans_count: number;
          cp_count: number;
          tenants_count: number;
          auth_users_count: number;
          students_count: number;
          question_banks_count: number;
          curriculum_documents_count: number;
        }[]
      >`
        SELECT
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.subscription_plans) AS plans_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.curriculum_cp_references) AS cp_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.tenants) AS tenants_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.auth_users) AS auth_users_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.students) AS students_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.question_banks) AS question_banks_count,
          (SELECT count(*)::int FROM ${probeHandle.client(probeSchema)}.curriculum_documents) AS curriculum_documents_count
      `;

      const counts = countsRows[0];
      expect(counts?.plans_count).toBe(4);
      expect(counts?.cp_count).toBe(25);
      expect(counts?.tenants_count).toBe(0);
      expect(counts?.auth_users_count).toBe(0);
      expect(counts?.students_count).toBe(0);
      expect(counts?.question_banks_count).toBe(0);
      expect(counts?.curriculum_documents_count).toBe(0);
    } finally {
      await probeHandle.client.unsafe(`DROP SCHEMA IF EXISTS "${probeSchema}" CASCADE`);
      await probeHandle.close();
    }
  }, 60_000);

  it("enforces fail-closed 503/401 on /api/internal/cron/tenant-deletions and executes due DELETION_PENDING tenant deletions while sparing active/unexpired tenants", async () => {
    const previousCronSecret = process.env.CRON_SECRET;
    const validCronSecret = `cron-secret-m7-${runSuffix}-at-least-32-characters-long`;
    const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
    expect(migrationUrl).toBeTruthy();

    const expiredTenantId = generateUuidV7();
    const unexpiredTenantId = generateUuidV7();
    const activeTenantId = generateUuidV7();
    const expiredOnlyUserId = generateUuidV7();
    const expiredOnlyEmail = `cron-expired-${runSuffix}@test.lokaajar.id`;

    createdTenantIds.push(expiredTenantId, unexpiredTenantId, activeTenantId);
    createdUserEmails.push(expiredOnlyEmail);

    const now = new Date();
    const eightDaysAgo = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const sixDaysLater = new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000);

    const adminHandle = createMigrationDb(migrationUrl!);
    try {
      await adminHandle.db.insert(authUsers).values({
        id: expiredOnlyUserId,
        name: "Admin Expired Tenant",
        email: expiredOnlyEmail,
        email_verified: true,
      });

      await adminHandle.db.insert(tenants).values([
        {
          id: expiredTenantId,
          name: `Sekolah Kedaluwarsa ${runSuffix}`,
          institution_type: "SEKOLAH",
          levels: ["SMP"],
          status: "DELETION_PENDING",
          deletion_requested_at: eightDaysAgo,
          deletion_scheduled_for: oneHourAgo,
          deletion_requested_by: expiredOnlyUserId,
          deletion_reason: "Uji penghapusan cron otomatis",
        },
        {
          id: unexpiredTenantId,
          name: `Sekolah Belum Jatuh Tempo ${runSuffix}`,
          institution_type: "SEKOLAH",
          levels: ["SMA"],
          status: "DELETION_PENDING",
          deletion_requested_at: oneDayAgo,
          deletion_scheduled_for: sixDaysLater,
        },
        {
          id: activeTenantId,
          name: `Sekolah Aktif ${runSuffix}`,
          institution_type: "BIMBEL",
          levels: ["SD"],
          status: "ACTIVE",
        },
      ]);

      await adminHandle.db.insert(tenantMemberships).values({
        id: generateUuidV7(),
        tenant_id: expiredTenantId,
        user_id: expiredOnlyUserId,
        roles: ["SCHOOL_ADMIN"],
        is_active: true,
      });
    } finally {
      await adminHandle.close();
    }

    try {
      // 1. Fail-closed 503 when CRON_SECRET is missing or < 32 chars
      process.env.CRON_SECRET = "";
      resetEnvCache();

      const missingSecretRes = await cronTenantDeletionsGet(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "GET",
          headers: { authorization: "Bearer anything" },
        })
      );
      expect(missingSecretRes.status).toBe(503);
      expect(missingSecretRes.headers.get("cache-control")).toBe("no-store");
      expect(((await missingSecretRes.json()) as { error: { code: string } }).error.code).toBe(
        "SERVICE_UNAVAILABLE"
      );

      process.env.CRON_SECRET = "too-short-cron-secret";
      resetEnvCache();

      const shortSecretRes = await cronTenantDeletionsPost(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "POST",
          headers: { authorization: "Bearer too-short-cron-secret" },
        })
      );
      expect(shortSecretRes.status).toBe(503);
      expect(shortSecretRes.headers.get("cache-control")).toBe("no-store");
      expect(((await shortSecretRes.json()) as { error: { code: string } }).error.code).toBe(
        "SERVICE_UNAVAILABLE"
      );

      // 2. 401 UNAUTHORIZED when CRON_SECRET is configured but Bearer header is missing/invalid
      process.env.CRON_SECRET = validCronSecret;
      resetEnvCache();

      const noAuthRes = await cronTenantDeletionsPost(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "POST",
        })
      );
      expect(noAuthRes.status).toBe(401);
      expect(noAuthRes.headers.get("cache-control")).toBe("no-store");
      expect(((await noAuthRes.json()) as { error: { code: string } }).error.code).toBe(
        "UNAUTHORIZED"
      );

      const wrongTokenRes = await cronTenantDeletionsGet(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "GET",
          headers: { authorization: "Bearer wrong-cron-secret-value-at-least-32-chars" },
        })
      );
      expect(wrongTokenRes.status).toBe(401);
      expect(((await wrongTokenRes.json()) as { error: { code: string } }).error.code).toBe(
        "UNAUTHORIZED"
      );

      // 3. 200 OK executes ONLY expired DELETION_PENDING tenant while sparing active/unexpired tenants
      const execRes = await cronTenantDeletionsPost(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "POST",
          headers: { authorization: `Bearer ${validCronSecret}` },
        })
      );
      expect(execRes.status).toBe(200);
      expect(execRes.headers.get("cache-control")).toBe("no-store");
      const execBody = (await execRes.json()) as {
        ok: boolean;
        data: {
          due_count: number;
          executed_count: number;
          executed_tenant_ids: string[];
        };
      };
      expect(execBody.ok).toBe(true);
      expect(execBody.data.due_count).toBeGreaterThanOrEqual(1);
      expect(execBody.data.executed_count).toBe(execBody.data.executed_tenant_ids.length);
      expect(execBody.data.executed_tenant_ids).toContain(expiredTenantId);
      expect(execBody.data.executed_tenant_ids).not.toContain(unexpiredTenantId);
      expect(execBody.data.executed_tenant_ids).not.toContain(activeTenantId);

      // Verify DB state and GET handler idempotency
      const verifyHandle = createMigrationDb(migrationUrl!);
      try {
        const remainingTenants = await verifyHandle.db
          .select({ id: tenants.id, status: tenants.status })
          .from(tenants)
          .where(inArray(tenants.id, [expiredTenantId, unexpiredTenantId, activeTenantId]));
        expect(remainingTenants).toHaveLength(2);
        expect(remainingTenants.find((t) => t.id === expiredTenantId)).toBeUndefined();
        expect(remainingTenants.find((t) => t.id === unexpiredTenantId)?.status).toBe(
          "DELETION_PENDING"
        );
        expect(remainingTenants.find((t) => t.id === activeTenantId)?.status).toBe("ACTIVE");

        const purgedUsers = await verifyHandle.db
          .select({ id: authUsers.id })
          .from(authUsers)
          .where(eq(authUsers.id, expiredOnlyUserId));
        expect(purgedUsers).toHaveLength(0);
      } finally {
        await verifyHandle.close();
      }

      const secondGetRes = await cronTenantDeletionsGet(
        new Request("http://localhost:3000/api/internal/cron/tenant-deletions", {
          method: "GET",
          headers: { authorization: `Bearer ${validCronSecret}` },
        })
      );
      expect(secondGetRes.status).toBe(200);
      expect(secondGetRes.headers.get("cache-control")).toBe("no-store");
      const secondGetBody = (await secondGetRes.json()) as {
        ok: boolean;
        data: { due_count: number; executed_count: number; executed_tenant_ids: string[] };
      };
      expect(secondGetBody.ok).toBe(true);
      expect(secondGetBody.data.executed_tenant_ids).not.toContain(expiredTenantId);
      expect(secondGetBody.data.executed_tenant_ids).not.toContain(unexpiredTenantId);
      expect(secondGetBody.data.executed_tenant_ids).not.toContain(activeTenantId);
    } finally {
      if (previousCronSecret === undefined) {
        delete process.env.CRON_SECRET;
      } else {
        process.env.CRON_SECRET = previousCronSecret;
      }
      resetEnvCache();
    }
  }, 60_000);
});
