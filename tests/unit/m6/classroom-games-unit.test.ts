import { describe, expect, it } from "vitest";
import type { GameQuestionSnapshot } from "@/db/schema/types";
import {
  applyCoopParticipantScaleOnJoin,
  assignBalancedTeamSide,
  computeBossDamage,
  computeLiveQuizPoints,
  computePostGameSummary,
  computeScaledBossMaxHp,
  computeTugOfWarState,
  gradeGameMcqAnswer,
  serializeGameQuestionForClient,
} from "@/modules/classroom-games/engine";
import {
  buildGameSessionSetCookieHeader,
  computeGameJwtExpiryEpochSec,
  GAME_SESSION_COOKIE_NAME,
  readGameParticipantToken,
  signGameParticipantJwt,
  verifyGameParticipantJwt,
} from "@/modules/classroom-games/jwt";
import {
  assertGameRealtimeChannelNamespace,
  buildGameRealtimeChannelName,
  GAME_REALTIME_EVENTS,
  subscribeToGameRealtimeChannel,
  type SubscribableRealtimeClient,
} from "@/modules/classroom-games/realtime";
import {
  controlGameSessionSchema,
  createGameSessionSchema,
  studentGameAnswerSchema,
  studentGameJoinSchema,
} from "@/modules/classroom-games/schemas";

const VALID_BANK_ID = "01937c8a-0000-7000-8000-000000000001";
const VALID_SESSION_ID = "01937c8a-0000-7000-8000-000000000010";
const VALID_PARTICIPANT_ID = "01937c8a-0000-7000-8000-000000000020";
const VALID_TENANT_ID = "01937c8a-0000-7000-8000-000000000030";
const VALID_QUESTION_ID = "01937c8a-0000-7000-8000-000000000040";

function makeSnapshot(overrides: Partial<GameQuestionSnapshot> = {}): GameQuestionSnapshot {
  return {
    question_id: overrides.question_id ?? VALID_QUESTION_ID,
    order_index: overrides.order_index ?? 1,
    topic_tag: overrides.topic_tag ?? "Fotosintesis",
    stem_html: overrides.stem_html ?? "<p>Organel tempat fotosintesis adalah...</p>",
    media_path: overrides.media_path ?? null,
    options: overrides.options ?? [
      { key: "A", label_html: "<p>Mitokondria</p>" },
      { key: "B", label_html: "<p>Kloroplas</p>" },
      { key: "C", label_html: "<p>Ribosom</p>" },
      { key: "D", label_html: "<p>Lisosom</p>" },
    ],
    correct_key: overrides.correct_key ?? "B",
  };
}

describe("M6A Unit: 3 Official Classroom Game Modes, Math, Channel Isolation & Anti-Cheat", () => {
  it("enforces strictly the 3 official MVP game modes and rejects Jelajah Ilmu / unknown fields", () => {
    const liveQuiz = createGameSessionSchema.parse({
      bank_id: VALID_BANK_ID,
      game_mode: "QUIZ_LIVE",
    });
    expect(liveQuiz.game_mode).toBe("KUIS_SERENTAK");
    expect(liveQuiz.play_mode).toBe("LIVE");

    const hwQuiz = createGameSessionSchema.parse({
      bank_id: VALID_BANK_ID,
      game_mode: "QUIZ_HOMEWORK",
      homework_deadline_at: new Date(Date.now() + 3600_000).toISOString(),
    });
    expect(hwQuiz.game_mode).toBe("KUIS_SERENTAK");
    expect(hwQuiz.play_mode).toBe("HOMEWORK");

    const tugSplit = createGameSessionSchema.parse({
      bank_id: VALID_BANK_ID,
      game_mode: "TARIK_TAMBANG_TIM",
      play_mode: "SPLIT_SCREEN",
    });
    expect(tugSplit.game_mode).toBe("TARIK_TAMBANG_TIM");
    expect(tugSplit.play_mode).toBe("SPLIT_SCREEN");

    const coop = createGameSessionSchema.parse({
      bank_id: VALID_BANK_ID,
      game_mode: "COOP_CHALLENGE",
    });
    expect(coop.game_mode).toBe("TANTANGAN_KELAS");
    expect(coop.play_mode).toBe("LIVE");

    // Rejects forbidden brand/Phase 2 game names
    expect(() =>
      createGameSessionSchema.parse({
        bank_id: VALID_BANK_ID,
        game_mode: "JELAJAH_ILMU",
      })
    ).toThrow();

    // Rejects invalid mode + play_mode combination
    expect(() =>
      createGameSessionSchema.parse({
        bank_id: VALID_BANK_ID,
        game_mode: "TANTANGAN_KELAS",
        play_mode: "HOMEWORK",
      })
    ).toThrow();

    // Rejects unknown fields via .strict() on student answer (no client score tampering)
    expect(() =>
      studentGameAnswerSchema.parse({
        question_id: VALID_QUESTION_ID,
        selected_key: "B",
        score: 99999,
      })
    ).toThrow();

    expect(() =>
      studentGameJoinSchema.parse({
        room_code: "ABC123",
        display_name: "Budi",
        team_side: "A",
      })
    ).toThrow();

    expect(() =>
      controlGameSessionSchema.parse({
        action: "START",
        team_side: "A",
      })
    ).toThrow();
  });

  it("computes fair average-pull math for TARIK_TAMBANG_TIM even with uneven team sizes", () => {
    expect(assignBalancedTeamSide(0, 0)).toBe("A");
    expect(assignBalancedTeamSide(1, 0)).toBe("B");
    expect(assignBalancedTeamSide(1, 1)).toBe("A");
    expect(assignBalancedTeamSide(2, 1)).toBe("B");

    // Team A has 3 members (each gets 1 pull = 100 -> total 300, avg 100)
    // Team B has 1 member (gets 1 pull = 100 -> total 100, avg 100)
    // Fair average pull MUST result in rope_position === 0 (DRAW), NOT Team A winning by headcount
    const balancedDraw = computeTugOfWarState({
      participants: [
        { id: "p1", display_name: "A1", team_side: "A", pull_force_total: 100, total_score: 120 },
        { id: "p2", display_name: "A2", team_side: "A", pull_force_total: 100, total_score: 110 },
        { id: "p3", display_name: "A3", team_side: "A", pull_force_total: 100, total_score: 100 },
        { id: "p4", display_name: "B1", team_side: "B", pull_force_total: 100, total_score: 130 },
      ],
      questionCount: 5,
    });
    expect(balancedDraw.team_a_count).toBe(3);
    expect(balancedDraw.team_b_count).toBe(1);
    expect(balancedDraw.team_a_total_pull).toBe(300);
    expect(balancedDraw.team_b_total_pull).toBe(100);
    expect(balancedDraw.team_a_avg_pull).toBe(100);
    expect(balancedDraw.team_b_avg_pull).toBe(100);
    expect(balancedDraw.rope_position).toBe(0);
    expect(balancedDraw.winner_team).toBe("DRAW");
    expect(balancedDraw.strongest_puller?.participant_id).toBe("p4");

    // Smaller Team B pulls 2 questions each (avg 200) vs Team A (avg 100) across 2 questions -> Team B wins!
    const smallerTeamWins = computeTugOfWarState({
      participants: [
        { id: "p1", display_name: "A1", team_side: "A", pull_force_total: 100, total_score: 100 },
        { id: "p2", display_name: "A2", team_side: "A", pull_force_total: 100, total_score: 100 },
        { id: "p3", display_name: "B1", team_side: "B", pull_force_total: 200, total_score: 220 },
      ],
      questionCount: 2,
    });
    expect(smallerTeamWins.team_a_avg_pull).toBe(100);
    expect(smallerTeamWins.team_b_avg_pull).toBe(200);
    expect(smallerTeamWins.rope_position).toBe(-50);
    expect(smallerTeamWins.winner_team).toBe("B");

    // Empty edge case without NaN
    const emptyState = computeTugOfWarState({ participants: [], questionCount: 0 });
    expect(emptyState.rope_position).toBe(0);
    expect(emptyState.winner_team).toBe("DRAW");
    expect(emptyState.strongest_puller).toBeNull();
  });

  it("scales cooperative boss HP proportionally to participant count and calculates critical hits", () => {
    const hp5 = computeScaledBossMaxHp({
      participantCount: 5,
      questionCount: 4,
      hpPerQuestionPerParticipant: 70,
    });
    const hp25 = computeScaledBossMaxHp({
      participantCount: 25,
      questionCount: 4,
      hpPerQuestionPerParticipant: 70,
    });
    expect(hp5).toBe(1400);
    expect(hp25).toBe(7000);

    // After 250 damage dealt with 5 participants, a 6th participant joins -> scales max & current HP
    const scaledOnLateJoin = applyCoopParticipantScaleOnJoin({
      currentMaxHp: 1400,
      currentHp: 1150,
      newParticipantCount: 6,
      questionCount: 4,
      hpPerQuestionPerParticipant: 70,
    });
    expect(scaledOnLateJoin.boss_hp_max).toBe(1680);
    expect(scaledOnLateJoin.boss_hp_current).toBe(1430);
    expect(scaledOnLateJoin.boss_defeated).toBe(false);

    // Boss damage math
    const fastHit = computeBossDamage({
      isCorrect: true,
      responseTimeMs: 4000,
      roundDurationMs: 30000,
    });
    expect(fastHit).toEqual({ damage: 150, isCritical: true });

    const normalHit = computeBossDamage({
      isCorrect: true,
      responseTimeMs: 20000,
      roundDurationMs: 30000,
    });
    expect(normalHit).toEqual({ damage: 100, isCritical: false });

    const miss = computeBossDamage({
      isCorrect: false,
      responseTimeMs: 1000,
      roundDurationMs: 30000,
    });
    expect(miss).toEqual({ damage: 0, isCritical: false });
  });

  it("grades MCQ server-side, never leaks answer keys to clients, and summarizes wrong topics", () => {
    const q1 = makeSnapshot({
      question_id: "01937c8a-0000-7000-8000-000000000101",
      topic_tag: "Aljabar Linear",
      correct_key: "B",
    });
    const q2 = makeSnapshot({
      question_id: "01937c8a-0000-7000-8000-000000000102",
      topic_tag: "Geometri Segitiga",
      correct_key: "C",
    });

    expect(gradeGameMcqAnswer(q1, "B")).toEqual({ isCorrect: true });
    expect(gradeGameMcqAnswer(q1, "A")).toEqual({ isCorrect: false });
    expect(() => gradeGameMcqAnswer(q1, "E")).toThrow();

    expect(
      computeLiveQuizPoints({
        isCorrect: true,
        playMode: "LIVE",
        responseTimeMs: 0,
        roundDurationMs: 30000,
      })
    ).toBe(150);
    expect(
      computeLiveQuizPoints({
        isCorrect: true,
        playMode: "HOMEWORK",
        responseTimeMs: 0,
        roundDurationMs: 30000,
      })
    ).toBe(100);
    expect(
      computeLiveQuizPoints({
        isCorrect: false,
        playMode: "LIVE",
        responseTimeMs: 1000,
        roundDurationMs: 30000,
      })
    ).toBe(0);

    const clientQ = serializeGameQuestionForClient(q1, {
      orderIndex: 1,
      shuffleSeed: 42,
      shuffleOptions: true,
      mediaSignedUrl: null,
    });
    const rawJson = JSON.stringify(clientQ);
    expect(rawJson).not.toContain("correct_key");
    expect(rawJson).not.toContain("answer_key");
    expect(rawJson).not.toContain("topic_tag");
    expect(rawJson).not.toContain("rubric_text");
    expect(clientQ.options).toHaveLength(4);

    const summary = computePostGameSummary({
      questions: [q1, q2],
      participants: [
        {
          id: "p1",
          display_name: "Siti",
          team_side: null,
          total_score: 250,
          correct_count: 2,
          answered_count: 2,
          pull_force_total: 0,
          joined_at: new Date("2026-12-01T00:00:00Z"),
        },
        {
          id: "p2",
          display_name: "Budi",
          team_side: null,
          total_score: 100,
          correct_count: 1,
          answered_count: 2,
          pull_force_total: 0,
          joined_at: new Date("2026-12-01T00:01:00Z"),
        },
      ],
      responses: [
        { question_id: q1.question_id, is_correct: true, response_time_ms: 1000 },
        { question_id: q1.question_id, is_correct: true, response_time_ms: 2000 },
        { question_id: q2.question_id, is_correct: true, response_time_ms: 3000 },
        { question_id: q2.question_id, is_correct: false, response_time_ms: 4000 },
      ],
    });

    expect(summary.leaderboard[0]?.display_name).toBe("Siti");
    expect(summary.leaderboard[1]?.accuracy_pct).toBe(50);
    expect(summary.wrong_topics_summary[0]?.topic_tag).toBe("Geometri Segitiga");
    expect(summary.wrong_topics_summary[0]?.wrong_count).toBe(1);
    expect(summary.wrong_topics_summary[0]?.wrong_rate_pct).toBe(50);
    expect(summary.hardest_question_ids).toEqual([q2.question_id]);
  });

  it("enforces lokaajar:game:{sessionId} Realtime namespace and auto-unsubscribes on GAME_FINISHED", async () => {
    expect(buildGameRealtimeChannelName(VALID_SESSION_ID)).toBe(
      `lokaajar:game:${VALID_SESSION_ID}`
    );
    expect(() => buildGameRealtimeChannelName("not-a-uuid")).toThrow();
    expect(() => assertGameRealtimeChannelNamespace("public:game:" + VALID_SESSION_ID)).toThrow();
    expect(() => assertGameRealtimeChannelNamespace("auth:game:" + VALID_SESSION_ID)).toThrow();
    expect(() =>
      assertGameRealtimeChannelNamespace(`lokaajar:game:${VALID_BANK_ID}`, VALID_SESSION_ID)
    ).toThrow();

    const prevPrefix = process.env.REALTIME_CHANNEL_PREFIX;
    try {
      process.env.REALTIME_CHANNEL_PREFIX = "public";
      expect(() => buildGameRealtimeChannelName(VALID_SESSION_ID)).toThrow(/Forbidden/);
    } finally {
      if (prevPrefix === undefined) {
        delete process.env.REALTIME_CHANNEL_PREFIX;
      } else {
        process.env.REALTIME_CHANNEL_PREFIX = prevPrefix;
      }
    }

    const broadcastHandlers = new Map<string, (msg: unknown) => void>();
    const channelHooks: { onSubscribe: ((status: string) => void) | null } = {
      onSubscribe: null,
    };
    let trackedPresence: unknown = null;
    let untracked = 0;
    let unsubscribed = 0;
    let removed = 0;
    let autoUnsubscribedCalled = 0;
    let stateChangesReceived = 0;
    let finishedPayloadSessionId: string | null = null;

    const fakeChannel = {
      on(type: string, filter: { event: string }, cb: (msg: unknown) => void) {
        if (type === "broadcast") {
          broadcastHandlers.set(filter.event, cb);
        }
        return fakeChannel;
      },
      subscribe(cb: (status: string) => void) {
        channelHooks.onSubscribe = cb;
        return fakeChannel;
      },
      async track(payload: unknown) {
        trackedPresence = payload;
        return "ok";
      },
      async untrack() {
        untracked += 1;
        return "ok";
      },
      async unsubscribe() {
        unsubscribed += 1;
        return "ok";
      },
    };

    const fakeClient: SubscribableRealtimeClient = {
      channel(name: string) {
        expect(name).toBe(`lokaajar:game:${VALID_SESSION_ID}`);
        return fakeChannel as unknown as ReturnType<SubscribableRealtimeClient["channel"]>;
      },
      async removeChannel() {
        removed += 1;
        return "ok";
      },
    };

    const handle = subscribeToGameRealtimeChannel({
      client: fakeClient,
      sessionId: VALID_SESSION_ID,
      presence: {
        participant_id: VALID_PARTICIPANT_ID,
        display_name: "Siswa Uji",
        team_side: "A",
        is_host: false,
      },
      onStateChanged() {
        stateChangesReceived += 1;
      },
      onGameFinished(payload) {
        finishedPayloadSessionId = payload.game_session_id;
      },
      onAutoUnsubscribed() {
        autoUnsubscribedCalled += 1;
      },
    });

    expect(handle.channelName).toBe(`lokaajar:game:${VALID_SESSION_ID}`);
    expect(handle.isUnsubscribed()).toBe(false);

    channelHooks.onSubscribe?.("SUBSCRIBED");
    expect(trackedPresence).toEqual({
      participant_id: VALID_PARTICIPANT_ID,
      display_name: "Siswa Uji",
      team_side: "A",
      is_host: false,
    });

    broadcastHandlers.get(GAME_REALTIME_EVENTS.GAME_STATE_CHANGED)?.({
      payload: {
        game_session_id: VALID_SESSION_ID,
        game_mode: "KUIS_SERENTAK",
        play_mode: "LIVE",
        status: "RUNNING",
        current_question_index: 0,
        question_payload_without_key: null,
        round_started_at_utc: null,
        round_ends_at_utc: null,
      },
    });
    expect(stateChangesReceived).toBe(1);

    broadcastHandlers.get(GAME_REALTIME_EVENTS.GAME_FINISHED)?.({
      payload: {
        game_session_id: VALID_SESSION_ID,
        final_leaderboard: [],
        hardest_question_ids: [],
        wrong_topics_summary: [],
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(finishedPayloadSessionId).toBe(VALID_SESSION_ID);
    expect(handle.isUnsubscribed()).toBe(true);
    expect(untracked).toBe(1);
    expect(unsubscribed).toBe(1);
    expect(removed).toBe(1);
    expect(autoUnsubscribedCalled).toBe(1);

    // Subsequent events after GAME_FINISHED are ignored & manual unsubscribe is idempotent
    broadcastHandlers.get(GAME_REALTIME_EVENTS.GAME_STATE_CHANGED)?.({ payload: {} });
    expect(stateChangesReceived).toBe(1);
    await handle.unsubscribe();
    expect(unsubscribed).toBe(1);
  });

  it("signs, verifies, and extracts Game Participant JWT via Authorization header or HttpOnly cookie", () => {
    const secret = "unit-test-exam-jwt-secret-minimum-32-chars";
    const nowSec = 1_800_000_000;
    const exp = computeGameJwtExpiryEpochSec({ homeworkDeadlineAt: null, nowMs: nowSec * 1000 });

    const token = signGameParticipantJwt(
      {
        game_session_id: VALID_SESSION_ID,
        participant_id: VALID_PARTICIPANT_ID,
        tenant_id: VALID_TENANT_ID,
        iat: nowSec,
        exp,
      },
      { secret }
    );

    const verified = verifyGameParticipantJwt(token, { secret, nowSec: nowSec + 10 });
    expect(verified).toEqual({
      scope: "game_student",
      game_session_id: VALID_SESSION_ID,
      participant_id: VALID_PARTICIPANT_ID,
      tenant_id: VALID_TENANT_ID,
      iat: nowSec,
      exp,
    });

    expect(
      verifyGameParticipantJwt(token, { secret: "wrong-secret-at-least-32-characters" })
    ).toBeNull();
    expect(verifyGameParticipantJwt(token, { secret, nowSec: exp + 1 })).toBeNull();

    const reqFromCookie = new Request("http://localhost:3000/api/v1/student/game/state", {
      headers: {
        cookie: `${GAME_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      },
    });
    expect(readGameParticipantToken(reqFromCookie)).toBe(token);

    const reqFromBearer = new Request("http://localhost:3000/api/v1/student/game/state", {
      headers: {
        authorization: `Bearer ${token}`,
      },
    });
    expect(readGameParticipantToken(reqFromBearer)).toBe(token);

    const setCookie = buildGameSessionSetCookieHeader(token, exp, {
      forceSecure: true,
      nowSec,
    });
    expect(setCookie).toContain(`${GAME_SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
  });
});
