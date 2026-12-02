import { describe, expect, it } from "vitest";
import type { ExamQuestionSnapshotJson } from "@/db/schema/types";
import {
  buildExamSessionSetCookieHeader,
  computeExamJwtExpiryEpochSec,
  EXAM_JWT_BUFFER_SECONDS,
  EXAM_SESSION_COOKIE_NAME,
  generateDeviceTokenPair,
  readExamSessionCookie,
  signExamSessionJwt,
  verifyDeviceTokenHashMatch,
  verifyExamSessionJwt,
} from "@/modules/exam-engine/jwt";
import {
  createExamSessionSchema,
  studentExamLookupSchema,
  studentExamSyncSchema,
  updateExamSessionSchema,
} from "@/modules/exam-engine/schemas";
import {
  deriveMatchingResponseKey,
  deterministicShuffle,
  serializeStudentExamPayload,
} from "@/modules/exam-engine/serializer";
import {
  applyProctorStrikes,
  classifyMonitorParticipantState,
  computeAttemptScores,
  evaluateGraceWindowCutoff,
  gradeObjectiveQuestion,
  POOR_SIGNAL_THRESHOLD_MS,
  selectHighestSeqAnswers,
  type GradedQuestionResult,
} from "@/modules/exam-engine/state-machine";

describe("M4A Unit: Exam Engine State Machine, Zero-Key Serializer, JWT, Grace Window & Grading", () => {
  it("enforces 3-strike state machine transitions, respects strict_mode=false, and does not re-lock on 0-strike heartbeats after unlock", () => {
    // Strike 1
    const s1 = applyProctorStrikes({
      currentStatus: "IN_PROGRESS",
      currentStrikeCount: 0,
      currentTotalAwaySeconds: 0,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "evt-1", event_type: "PAGE_EXIT", duration_seconds: 4 },
      ],
    });
    expect(s1).toEqual({
      nextStatus: "IN_PROGRESS",
      nextStrikeCount: 1,
      nextTotalAwaySeconds: 4,
      newlyLocked: false,
      addedStrikes: 1,
      addedAwaySeconds: 4,
    });

    // Strike 2
    const s2 = applyProctorStrikes({
      currentStatus: s1.nextStatus,
      currentStrikeCount: s1.nextStrikeCount,
      currentTotalAwaySeconds: s1.nextTotalAwaySeconds,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "evt-2", event_type: "PAGE_EXIT", duration_seconds: 7 },
      ],
    });
    expect(s2.nextStatus).toBe("IN_PROGRESS");
    expect(s2.nextStrikeCount).toBe(2);
    expect(s2.nextTotalAwaySeconds).toBe(11);
    expect(s2.newlyLocked).toBe(false);

    // Strike 3 -> LOCKED
    const s3 = applyProctorStrikes({
      currentStatus: s2.nextStatus,
      currentStrikeCount: s2.nextStrikeCount,
      currentTotalAwaySeconds: s2.nextTotalAwaySeconds,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "evt-3", event_type: "PAGE_EXIT", duration_seconds: 2 },
      ],
    });
    expect(s3.nextStatus).toBe("LOCKED");
    expect(s3.nextStrikeCount).toBe(3);
    expect(s3.nextTotalAwaySeconds).toBe(13);
    expect(s3.newlyLocked).toBe(true);

    // Already LOCKED ignores incoming events
    const whileLocked = applyProctorStrikes({
      currentStatus: "LOCKED",
      currentStrikeCount: 3,
      currentTotalAwaySeconds: 13,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "evt-4", event_type: "PAGE_EXIT", duration_seconds: 10 },
      ],
    });
    expect(whileLocked.nextStatus).toBe("LOCKED");
    expect(whileLocked.nextStrikeCount).toBe(3);
    expect(whileLocked.addedStrikes).toBe(0);
    expect(whileLocked.newlyLocked).toBe(false);

    // After proctor UNLOCK (status=IN_PROGRESS, strike_count=3), normal sync with 0 new strikes stays IN_PROGRESS
    const afterUnlockHeartbeat = applyProctorStrikes({
      currentStatus: "IN_PROGRESS",
      currentStrikeCount: 3,
      currentTotalAwaySeconds: 13,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [],
    });
    expect(afterUnlockHeartbeat.nextStatus).toBe("IN_PROGRESS");
    expect(afterUnlockHeartbeat.newlyLocked).toBe(false);
    expect(afterUnlockHeartbeat.nextStrikeCount).toBe(3);

    // Next violation after unlock (strike 4) re-locks immediately
    const strike4AfterUnlock = applyProctorStrikes({
      currentStatus: "IN_PROGRESS",
      currentStrikeCount: 3,
      currentTotalAwaySeconds: 13,
      strictMode: true,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "evt-5", event_type: "PAGE_EXIT", duration_seconds: 5 },
      ],
    });
    expect(strike4AfterUnlock.nextStatus).toBe("LOCKED");
    expect(strike4AfterUnlock.nextStrikeCount).toBe(4);
    expect(strike4AfterUnlock.newlyLocked).toBe(true);

    // Relaxed mode (strictMode = false) tracks away seconds without incrementing strikes or locking
    const relaxed = applyProctorStrikes({
      currentStatus: "IN_PROGRESS",
      currentStrikeCount: 0,
      currentTotalAwaySeconds: 0,
      strictMode: false,
      maxStrikes: 3,
      newlyInsertedEvents: [
        { client_event_id: "r1", event_type: "PAGE_EXIT", duration_seconds: 5.9 },
        { client_event_id: "r2", event_type: "PAGE_EXIT", duration_seconds: -3 },
        { client_event_id: "r3", event_type: "PAGE_EXIT", duration_seconds: 10 },
      ],
    });
    expect(relaxed.nextStatus).toBe("IN_PROGRESS");
    expect(relaxed.nextStrikeCount).toBe(0);
    expect(relaxed.nextTotalAwaySeconds).toBe(15);
    expect(relaxed.newlyLocked).toBe(false);
  });

  it("never leaks answer_key_json, rubric_text, is_correct, or score_awarded in serializeStudentExamPayload", () => {
    const responseKeySecret = "unit-test-matching-secret-32-chars-min";
    const qMcqId = "01937c8a-0000-7000-8000-000000000001";
    const qShortId = "01937c8a-0000-7000-8000-000000000002";
    const qMatchId = "01937c8a-0000-7000-8000-000000000003";
    const qEssayId = "01937c8a-0000-7000-8000-000000000004";

    const mcqSnapshot: ExamQuestionSnapshotJson = {
      source_question_id: "01937c8a-0000-7000-8000-000000000101",
      question_type: "MCQ",
      topic_tag: "SECRET_TOPIC_TAG",
      difficulty_label: "HARD",
      stem_html: "<p>Ibu kota Indonesia?</p>",
      media_path: null,
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Bandung</p>" },
          { key: "B", label_html: "<p>Jakarta</p>" },
          { key: "C", label_html: "<p>Surabaya</p>" },
          { key: "D", label_html: "<p>Medan</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
      rubric_text: "SECRET_MCQ_RUBRIC",
    };

    const shortSnapshot: ExamQuestionSnapshotJson = {
      source_question_id: "01937c8a-0000-7000-8000-000000000102",
      question_type: "SHORT_ANSWER",
      topic_tag: "Fotosintesis",
      difficulty_label: "MEDIUM",
      stem_html: "<p>Zat hijau daun disebut?</p>",
      media_path: null,
      options_json: { type: "SHORT_ANSWER", case_sensitive: false },
      answer_key_json: {
        type: "SHORT_ANSWER",
        accepted_answers: ["SECRET_KLOROFIL"],
        case_sensitive: false,
      },
      rubric_text: "SECRET_SHORT_RUBRIC",
    };

    const matchingSnapshot: ExamQuestionSnapshotJson = {
      source_question_id: "01937c8a-0000-7000-8000-000000000103",
      question_type: "MATCHING",
      topic_tag: "Organ",
      difficulty_label: "MEDIUM",
      stem_html: "<p>Jodohkan organ dan fungsinya.</p>",
      media_path: null,
      options_json: {
        type: "MATCHING",
        pairs: [
          {
            pair_id: "pair-1",
            premise_html: "<p>Jantung</p>",
            response_html: "<p>Memompa darah</p>",
          },
          {
            pair_id: "pair-2",
            premise_html: "<p>Paru</p>",
            response_html: "<p>Pertukaran gas</p>",
          },
        ],
      },
      answer_key_json: {
        type: "MATCHING",
        correct_pairs: [
          {
            pair_id: "pair-1",
            premise_html: "<p>Jantung</p>",
            response_html: "<p>Memompa darah</p>",
          },
          {
            pair_id: "pair-2",
            premise_html: "<p>Paru</p>",
            response_html: "<p>Pertukaran gas</p>",
          },
        ],
      },
      rubric_text: "SECRET_MATCHING_RUBRIC",
    };

    const essaySnapshot: ExamQuestionSnapshotJson = {
      source_question_id: "01937c8a-0000-7000-8000-000000000104",
      question_type: "ESSAY",
      topic_tag: "Ekosistem",
      difficulty_label: "HARD",
      stem_html: "<p>Jelaskan rantai makanan!</p>",
      media_path: null,
      options_json: { type: "ESSAY", max_words: 150 },
      answer_key_json: { type: "ESSAY", sample_answer: "SECRET_SAMPLE_ESSAY_ANSWER" },
      rubric_text: "SECRET_ESSAY_RUBRIC",
    };

    const payload = serializeStudentExamPayload({
      attempt: {
        id: "01937c8a-0000-7000-8000-000000000201",
        exam_session_id: "01937c8a-0000-7000-8000-000000000301",
        status: "IN_PROGRESS",
        question_order_seed: 424242,
        server_started_at: new Date("2026-12-01T01:00:00.000Z"),
        server_ends_at: new Date("2026-12-01T02:00:00.000Z"),
        strike_count: 1,
        total_away_seconds: 5,
      },
      session: {
        title: "UH Biologi",
        room_label: "Ruang 1",
        classroom_name: "VIII A",
        subject_name: "IPA",
        grace_window_sec: 30,
        strict_mode: true,
        max_strikes: 3,
        shuffle_questions: true,
        shuffle_options: true,
      },
      questions: [
        { id: qMcqId, order_index: 1, weight: "2.00", question_snapshot_json: mcqSnapshot },
        { id: qShortId, order_index: 2, weight: "2.00", question_snapshot_json: shortSnapshot },
        { id: qMatchId, order_index: 3, weight: "3.00", question_snapshot_json: matchingSnapshot },
        { id: qEssayId, order_index: 4, weight: "5.00", question_snapshot_json: essaySnapshot },
      ],
      restoredAnswers: [
        {
          session_question_id: qMcqId,
          client_seq: 3,
          answer_payload: { selected_key: "B" },
          is_flagged_unsure: false,
          synced_at: new Date("2026-12-01T01:05:00.000Z"),
          is_correct: true,
          score_awarded: "2.00",
        },
      ],
      serverTimeUtc: new Date("2026-12-01T01:10:00.000Z"),
      responseKeySecret,
    });

    const serialized = JSON.stringify(payload);
    for (const forbiddenNeedle of [
      "answer_key_json",
      "correct_key",
      "accepted_answers",
      "correct_pairs",
      "sample_answer",
      "rubric_text",
      "is_correct",
      "score_awarded",
      "topic_tag",
      "difficulty_label",
      "source_question_id",
      "SECRET_TOPIC_TAG",
      "SECRET_MCQ_RUBRIC",
      "SECRET_KLOROFIL",
      "SECRET_SHORT_RUBRIC",
      "SECRET_MATCHING_RUBRIC",
      "SECRET_SAMPLE_ESSAY_ANSWER",
      "SECRET_ESSAY_RUBRIC",
    ]) {
      expect(serialized).not.toContain(forbiddenNeedle);
    }

    expect(payload.questions).toHaveLength(4);
    expect(payload.restored_answers).toHaveLength(1);
    expect(Object.keys(payload.restored_answers[0]!)).toEqual([
      "session_question_id",
      "client_seq",
      "answer_payload",
      "is_flagged_unsure",
      "synced_at",
    ]);

    // MATCHING response keys are opaque rk_* strings, never pair_id
    const matchingQ = payload.questions.find((q) => q.question_type === "MATCHING");
    expect(matchingQ).toBeDefined();
    const matchingOpts = matchingQ!.options as {
      premises: Array<{ pair_id: string }>;
      responses: Array<{ response_key: string }>;
    };
    expect(matchingOpts.responses.every((r) => r.response_key.startsWith("rk_"))).toBe(true);
    expect(matchingOpts.responses.some((r) => r.response_key.includes("pair-1"))).toBe(false);

    // Deterministic shuffling: same seed gives identical order; different seeds can differ
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(deterministicShuffle(items, 12345)).toEqual(deterministicShuffle(items, 12345));
    expect(deterministicShuffle(items, 12345)).not.toEqual(deterministicShuffle(items, 67890));
  });

  it("deduplicates incoming answer batch by highest monotonic client_seq", () => {
    const q1 = "01937c8a-0000-7000-8000-000000000001";
    const q2 = "01937c8a-0000-7000-8000-000000000002";

    const selected = selectHighestSeqAnswers([
      {
        session_question_id: q1,
        client_seq: 5,
        answer_payload: { selected_key: "C" },
        is_flagged_unsure: false,
      },
      {
        session_question_id: q1,
        client_seq: 2,
        answer_payload: { selected_key: "A" },
        is_flagged_unsure: true,
      },
      {
        session_question_id: q2,
        client_seq: 1,
        answer_payload: { text: "pertama" },
        is_flagged_unsure: false,
      },
      {
        session_question_id: q1,
        client_seq: 4,
        answer_payload: { selected_key: "B" },
        is_flagged_unsure: false,
      },
      {
        session_question_id: q2,
        client_seq: 3,
        answer_payload: { text: "terbaru" },
        is_flagged_unsure: true,
      },
    ]);

    expect(selected).toHaveLength(2);
    const byQ = new Map(selected.map((s) => [s.session_question_id, s]));
    expect(byQ.get(q1)?.client_seq).toBe(5);
    expect(byQ.get(q1)?.answer_payload).toEqual({ selected_key: "C" });
    expect(byQ.get(q2)?.client_seq).toBe(3);
    expect(byQ.get(q2)?.answer_payload).toEqual({ text: "terbaru" });
    expect(selectHighestSeqAnswers([])).toEqual([]);
  });

  it("evaluates UTC server_ends_at and 30-60s grace window cutoff deterministically", () => {
    const endsAtMs = Date.parse("2026-12-01T02:00:00.000Z");

    const beforeEnd = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs - 1000,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 30,
    });
    expect(beforeEnd.withinExamTime).toBe(true);
    expect(beforeEnd.withinGraceWindow).toBe(false);
    expect(beforeEnd.isLateCutoff).toBe(false);

    const exactEnd = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 30,
    });
    expect(exactEnd.withinExamTime).toBe(true);
    expect(exactEnd.isLateCutoff).toBe(false);

    const withinGrace = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs + 20_000,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 30,
    });
    expect(withinGrace.withinExamTime).toBe(false);
    expect(withinGrace.withinGraceWindow).toBe(true);
    expect(withinGrace.isLateCutoff).toBe(false);

    const exactGraceCutoff = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs + 30_000,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 30,
    });
    expect(exactGraceCutoff.withinGraceWindow).toBe(true);
    expect(exactGraceCutoff.isLateCutoff).toBe(false);

    const pastGrace30 = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs + 30_001,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 30,
    });
    expect(pastGrace30.isLateCutoff).toBe(true);

    // Configurable 60s grace window accepts +45s and rejects +61s
    const withinGrace60 = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs + 45_000,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 60,
    });
    expect(withinGrace60.withinGraceWindow).toBe(true);
    expect(withinGrace60.isLateCutoff).toBe(false);

    const pastGrace60 = evaluateGraceWindowCutoff({
      serverNowMs: endsAtMs + 61_000,
      serverEndsAtMs: endsAtMs,
      graceWindowSec: 60,
    });
    expect(pastGrace60.isLateCutoff).toBe(true);
  });

  it("signs, verifies, and expires Scoped Exam Session JWTs and device token hashes securely", () => {
    const secret = "exam-jwt-secret-distinct-and-at-least-32-chars";
    const otherSecret = "other-secret-must-fail-verification-32-chars";
    const { deviceToken, deviceTokenHash } = generateDeviceTokenPair();
    expect(deviceToken.length).toBe(64);
    expect(deviceTokenHash.length).toBe(64);
    expect(verifyDeviceTokenHashMatch(deviceTokenHash, deviceTokenHash)).toBe(true);
    expect(verifyDeviceTokenHashMatch(deviceTokenHash, "0".repeat(64))).toBe(false);
    expect(verifyDeviceTokenHashMatch(null, deviceTokenHash)).toBe(false);

    const serverEndsAt = new Date("2026-12-01T02:00:00.000Z");
    const exp = computeExamJwtExpiryEpochSec(serverEndsAt, 45);
    expect(exp).toBe(Math.floor(serverEndsAt.getTime() / 1000) + 45 + EXAM_JWT_BUFFER_SECONDS);

    const nowSec = Math.floor(serverEndsAt.getTime() / 1000) - 600;
    const jwt = signExamSessionJwt(
      {
        attempt_id: "01937c8a-0000-7000-8000-000000000011",
        exam_session_id: "01937c8a-0000-7000-8000-000000000022",
        tenant_id: "01937c8a-0000-7000-8000-000000000033",
        device_token_hash: deviceTokenHash,
        iat: nowSec,
        exp,
      },
      { secret }
    );

    const verified = verifyExamSessionJwt(jwt, { secret, nowSec: nowSec + 10 });
    expect(verified).not.toBeNull();
    expect(verified?.scope).toBe("exam_student");
    expect(verified?.device_token_hash).toBe(deviceTokenHash);

    expect(verifyExamSessionJwt(jwt, { secret: otherSecret, nowSec: nowSec + 10 })).toBeNull();
    expect(verifyExamSessionJwt(jwt, { secret, nowSec: exp })).toBeNull();
    expect(verifyExamSessionJwt(`${jwt}tamper`, { secret, nowSec: nowSec + 10 })).toBeNull();

    const setCookie = buildExamSessionSetCookieHeader(jwt, exp, {
      forceSecure: true,
      nowSec,
    });
    expect(setCookie).toContain(`${EXAM_SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");

    const mockReq = new Request("https://lokaajar.id/api/v1/student/exam/sync", {
      headers: { cookie: `other=1; ${EXAM_SESSION_COOKIE_NAME}=${encodeURIComponent(jwt)}` },
    });
    expect(readExamSessionCookie(mockReq)).toBe(jwt);
  });

  it("grades MCQ, SHORT_ANSWER, MATCHING, and ESSAY deterministically and classifies monitor states", () => {
    const secret = "test-matching-secret-32chars-minimum";
    const seed = 98765;
    const qMatchId = "01937c8a-0000-7000-8000-000000000503";

    const r1 = gradeObjectiveQuestion({
      snapshot: {
        source_question_id: null,
        question_type: "MCQ",
        topic_tag: "T1",
        difficulty_label: "EASY",
        stem_html: "<p>Q1</p>",
        media_path: null,
        options_json: {
          type: "MCQ",
          options: [
            { key: "A", label_html: "1" },
            { key: "B", label_html: "2" },
          ],
        },
        answer_key_json: { type: "MCQ", correct_key: "B" },
        rubric_text: null,
      },
      weight: 2,
      answerPayload: { selected_key: "B" },
      questionOrderSeed: seed,
      sessionQuestionId: "q1",
      responseKeySecret: secret,
    });
    expect(r1).toEqual({ isCorrect: true, scoreAwarded: 2 });

    const r2 = gradeObjectiveQuestion({
      snapshot: {
        source_question_id: null,
        question_type: "SHORT_ANSWER",
        topic_tag: "T2",
        difficulty_label: "MEDIUM",
        stem_html: "<p>Q2</p>",
        media_path: null,
        options_json: { type: "SHORT_ANSWER", case_sensitive: false },
        answer_key_json: {
          type: "SHORT_ANSWER",
          accepted_answers: ["Klorofil Hijau", "Zat Hijau Daun"],
          case_sensitive: false,
        },
        rubric_text: null,
      },
      weight: 3,
      answerPayload: { text: "  klorofil   hijau  " },
      questionOrderSeed: seed,
      sessionQuestionId: "q2",
      responseKeySecret: secret,
    });
    expect(r2).toEqual({ isCorrect: true, scoreAwarded: 3 });

    const rk1 = deriveMatchingResponseKey(seed, qMatchId, "p1", secret);
    const rk2 = deriveMatchingResponseKey(seed, qMatchId, "p2", secret);
    const r3 = gradeObjectiveQuestion({
      snapshot: {
        source_question_id: null,
        question_type: "MATCHING",
        topic_tag: "T3",
        difficulty_label: "MEDIUM",
        stem_html: "<p>Q3</p>",
        media_path: null,
        options_json: {
          type: "MATCHING",
          pairs: [
            { pair_id: "p1", premise_html: "A", response_html: "1" },
            { pair_id: "p2", premise_html: "B", response_html: "2" },
          ],
        },
        answer_key_json: {
          type: "MATCHING",
          correct_pairs: [
            { pair_id: "p1", premise_html: "A", response_html: "1" },
            { pair_id: "p2", premise_html: "B", response_html: "2" },
          ],
        },
        rubric_text: null,
      },
      weight: 5,
      answerPayload: {
        pairs: [
          { pair_id: "p2", response_key: rk2 },
          { pair_id: "p1", response_key: rk1 },
        ],
      },
      questionOrderSeed: seed,
      sessionQuestionId: qMatchId,
      responseKeySecret: secret,
    });
    expect(r3).toEqual({ isCorrect: true, scoreAwarded: 5 });

    const objectiveOnly = computeAttemptScores({
      questions: [
        { id: "q1", question_type: "MCQ", weight: 2 },
        { id: "q2", question_type: "SHORT_ANSWER", weight: 3 },
        { id: qMatchId, question_type: "MATCHING", weight: 5 },
      ],
      gradedByQuestionId: new Map<string, GradedQuestionResult>([
        ["q1", r1],
        ["q2", r2],
        [qMatchId, r3],
      ]),
    });
    expect(objectiveOnly).toEqual({
      autoScore: 10,
      manualEssayScore: null,
      finalScore100: 100,
      essayReviewStatus: "NOT_REQUIRED",
    });

    const withEssay = computeAttemptScores({
      questions: [
        { id: "q1", question_type: "MCQ", weight: 2 },
        { id: "q4", question_type: "ESSAY", weight: 8 },
      ],
      gradedByQuestionId: new Map<string, GradedQuestionResult>([
        ["q1", r1],
        ["q4", { isCorrect: null, scoreAwarded: null }],
      ]),
    });
    expect(withEssay).toEqual({
      autoScore: 2,
      manualEssayScore: null,
      finalScore100: null,
      essayReviewStatus: "PENDING",
    });

    const nowMs = Date.parse("2026-12-01T01:10:00.000Z");
    expect(
      classifyMonitorParticipantState({
        status: "IN_PROGRESS",
        isAway: false,
        lastHeartbeatAt: new Date(nowMs - 10_000),
        nowMs,
      })
    ).toBe("working");
    expect(
      classifyMonitorParticipantState({
        status: "IN_PROGRESS",
        isAway: true,
        lastHeartbeatAt: new Date(nowMs - 5_000),
        nowMs,
      })
    ).toBe("away");
    expect(
      classifyMonitorParticipantState({
        status: "IN_PROGRESS",
        isAway: false,
        lastHeartbeatAt: new Date(nowMs - POOR_SIGNAL_THRESHOLD_MS - 1000),
        nowMs,
      })
    ).toBe("poor_signal");
    expect(
      classifyMonitorParticipantState({
        status: "LOCKED",
        isAway: false,
        lastHeartbeatAt: new Date(nowMs),
        nowMs,
      })
    ).toBe("locked");
    expect(
      classifyMonitorParticipantState({
        status: "SUBMITTED",
        isAway: false,
        lastHeartbeatAt: new Date(nowMs),
        nowMs,
      })
    ).toBe("submitted");
    expect(
      classifyMonitorParticipantState({
        status: "ABSENT",
        isAway: false,
        lastHeartbeatAt: null,
        nowMs,
      })
    ).toBe("absent");
    expect(
      classifyMonitorParticipantState({
        status: "NOT_STARTED",
        isAway: false,
        lastHeartbeatAt: null,
        nowMs,
      })
    ).toBe("not_started");
  });

  it("enforces Zod .strict() and boundary validation on M4 exam schemas", () => {
    const validCreate = createExamSessionSchema.safeParse({
      classroom_id: "01937c8a-0000-7000-8000-000000000001",
      subject_id: "01937c8a-0000-7000-8000-000000000002",
      title: "PTS Matematika VIII A",
      pin: "4821",
      duration_minutes: 60,
      grace_window_sec: 45,
    });
    expect(validCreate.success).toBe(true);

    const injectedTenant = createExamSessionSchema.safeParse({
      classroom_id: "01937c8a-0000-7000-8000-000000000001",
      subject_id: "01937c8a-0000-7000-8000-000000000002",
      title: "PTS",
      pin: "4821",
      duration_minutes: 60,
      tenant_id: "01937c8a-0000-7000-8000-000000000099",
    });
    expect(injectedTenant.success).toBe(false);

    const badGrace = createExamSessionSchema.safeParse({
      classroom_id: "01937c8a-0000-7000-8000-000000000001",
      subject_id: "01937c8a-0000-7000-8000-000000000002",
      title: "PTS",
      pin: "4821",
      duration_minutes: 60,
      grace_window_sec: 15,
    });
    expect(badGrace.success).toBe(false);

    const badUpdateSchedule = updateExamSessionSchema.safeParse({
      scheduled_start_at: "2026-12-01T08:00:00.000Z",
      scheduled_end_at: "2026-12-01T07:00:00.000Z",
    });
    expect(badUpdateSchedule.success).toBe(false);

    const nullTokenLookup = studentExamLookupSchema.safeParse({
      session_code: "ipa894k2",
      pin: "4821",
      active_token: null,
    });
    expect(nullTokenLookup.success).toBe(true);
    if (nullTokenLookup.success) {
      expect(nullTokenLookup.data.session_code).toBe("IPA894K2");
      expect(nullTokenLookup.data.active_token).toBeUndefined();
    }

    const negSeqSync = studentExamSyncSchema.safeParse({
      answers: [
        {
          session_question_id: "01937c8a-0000-7000-8000-000000000001",
          client_seq: -1,
          answer_payload: { selected_key: "A" },
          is_flagged_unsure: false,
        },
      ],
    });
    expect(negSeqSync.success).toBe(false);
  });
});
