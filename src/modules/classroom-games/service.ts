import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  classrooms,
  gameParticipants,
  gameResponses,
  gameSessions,
  questionBanks,
  questions,
  students,
} from "../../db/schema";
import { getDbSchemaName } from "../../db/schema/schema-base";
import type {
  GameMode,
  GamePlayMode,
  GameQuestionSnapshot,
  GameSessionConfigJson,
  GameSessionStatus,
  GameTeamSide,
} from "../../db/schema/types";
import { logger } from "../../lib/logger";
import { sanitizePlainText } from "../../lib/sanitize";
import { createTenantSignedUrl, MAX_SIGNED_URL_TTL_SECONDS } from "../../lib/storage";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  applyCoopParticipantScaleOnJoin,
  assignBalancedTeamSide,
  BASE_PULL_FORCE,
  computeBossDamage,
  computeLiveQuizPoints,
  computePostGameSummary,
  computeScaledBossMaxHp,
  computeTugOfWarState,
  DEFAULT_COOP_BASE_DAMAGE,
  DEFAULT_COOP_CRITICAL_MULTIPLIER,
  DEFAULT_QUIZ_BASE_POINTS,
  DEFAULT_TUG_WIN_THRESHOLD,
  deterministicGameShuffle,
  gradeGameMcqAnswer,
  round2,
  serializeGameQuestionForClient,
  type ClientGameQuestionPayload,
} from "./engine";
import {
  buildGameSessionSetCookieHeader,
  computeGameJwtExpiryEpochSec,
  readGameParticipantToken,
  signGameParticipantJwt,
  verifyGameParticipantJwt,
  type GameParticipantJwtClaims,
} from "./jwt";
import {
  buildGameRealtimeChannelName,
  GAME_REALTIME_EVENTS,
  publishGameRealtimeEvent,
  type GameFinishedPayload,
  type GameStateChangedPayload,
  type ScoreDeltaUpdatePayload,
} from "./realtime";
import type {
  ControlGameSessionInput,
  CreateGameSessionInput,
  ListGameSessionsQueryInput,
  StudentGameAnswerInput,
  StudentGameJoinInput,
  StudentGameLookupInput,
} from "./schemas";

const ROOM_CODE_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_BOSS_NAME = "Penjaga Puncak Ilmu";
const LIVE_ROUND_GRACE_MS = 2000;

interface ResolvedGameSessionRow {
  game_session_id: string;
  tenant_id: string;
  status: string;
  game_mode: GameMode;
  play_mode: GamePlayMode;
}

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
}

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === "string") {
      return nested;
    }
  }
  return undefined;
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ROOM_CODE_CHARSET[b % ROOM_CODE_CHARSET.length] ?? "A").join("");
}

function formatGameModeTitleSuffix(mode: GameMode): string {
  switch (mode) {
    case "KUIS_SERENTAK":
      return "Kuis Serentak";
    case "TARIK_TAMBANG_TIM":
      return "Tarik Tambang Tim";
    case "TANTANGAN_KELAS":
      return "Tantangan Kelas";
  }
}

function assertGameHostAccess(
  session: { host_user_id: string },
  staff: VerifiedStaffContext
): void {
  if (staff.activeRole === "SCHOOL_ADMIN" || session.host_user_id === staff.userId) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki izin untuk mengelola sesi permainan ini.",
    403
  );
}

function assertQuestionBankReadable(
  bank: { author_id: string; visibility: string },
  staff: VerifiedStaffContext
): void {
  if (
    staff.activeRole === "SCHOOL_ADMIN" ||
    bank.author_id === staff.userId ||
    bank.visibility === "SHARED_LIBRARY"
  ) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki akses ke bank soal pribadi ini.",
    403
  );
}

async function resolveGameMediaSignedUrl(
  tenantId: string,
  mediaPath: string | null
): Promise<string | null> {
  if (!mediaPath) {
    return null;
  }
  try {
    const { signedUrl } = await createTenantSignedUrl(
      tenantId,
      mediaPath,
      MAX_SIGNED_URL_TTL_SECONDS
    );
    return signedUrl;
  } catch {
    return null;
  }
}

async function serializeClientQuestionWithSignedMedia(
  tenantId: string,
  config: GameSessionConfigJson,
  questionIndex: number
): Promise<ClientGameQuestionPayload | null> {
  if (questionIndex < 0 || questionIndex >= config.question_snapshots.length) {
    return null;
  }
  const snapshot = config.question_snapshots[questionIndex];
  if (!snapshot) {
    return null;
  }
  const mediaSignedUrl = await resolveGameMediaSignedUrl(tenantId, snapshot.media_path);
  return serializeGameQuestionForClient(snapshot, {
    orderIndex: questionIndex + 1,
    shuffleSeed: config.shuffle_seed,
    shuffleOptions: config.shuffle_options,
    mediaSignedUrl,
  });
}

function serializeGameSessionSummaryRow(
  row: typeof gameSessions.$inferSelect,
  participantCount?: number
) {
  const config = row.config_json;
  return {
    id: row.id,
    host_user_id: row.host_user_id,
    bank_id: row.bank_id,
    classroom_id: row.classroom_id,
    title: row.title,
    game_mode: row.game_mode,
    play_mode: row.play_mode,
    room_code: row.room_code,
    realtime_channel: row.realtime_channel,
    status: row.status,
    current_question_index: row.current_question_index,
    question_count: config.question_snapshots.length,
    time_per_question_sec: config.time_per_question_sec,
    max_participants: config.max_participants,
    allow_nickname: config.allow_nickname,
    shuffle_questions: config.shuffle_questions,
    shuffle_options: config.shuffle_options,
    round_started_at_utc: config.round_started_at_utc,
    round_ends_at_utc: config.round_ends_at_utc,
    tug_of_war: config.tug_of_war ?? null,
    coop_boss: config.coop_boss ?? null,
    participant_count: participantCount ?? null,
    homework_deadline_at: row.homework_deadline_at?.toISOString() ?? null,
    started_at: row.started_at?.toISOString() ?? null,
    finished_at: row.finished_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

function serializeParticipantRow(row: typeof gameParticipants.$inferSelect) {
  return {
    id: row.id,
    game_session_id: row.game_session_id,
    student_id: row.student_id,
    display_name: row.display_name,
    team_side: row.team_side,
    total_score: row.total_score,
    correct_count: row.correct_count,
    answered_count: row.answered_count,
    pull_force_total: round2(Number(row.pull_force_total)),
    is_connected: row.is_connected,
    joined_at: row.joined_at.toISOString(),
  };
}

async function resolveGameSessionByRoomCode(roomCode: string): Promise<ResolvedGameSessionRow> {
  const db = getDb();
  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."resolve_game_session_by_code"`);
  const result = await db.execute(
    sql`SELECT game_session_id, tenant_id, status, game_mode, play_mode FROM ${fnIdentifier}(${roomCode})`
  );
  const rows = result as unknown as ResolvedGameSessionRow[];
  const resolved = rows[0];
  if (!resolved) {
    throw new IdentityTenantError(
      "NOT_FOUND",
      "Kode permainan tidak ditemukan atau sekolah tidak aktif.",
      404
    );
  }
  return resolved;
}

export async function listGameSessions(
  staff: VerifiedStaffContext,
  query: ListGameSessionsQueryInput
) {
  return withTenantContext(staff.tenantId, async (tx) => {
    const conditions = [eq(gameSessions.tenant_id, staff.tenantId)];
    if (staff.activeRole !== "SCHOOL_ADMIN") {
      conditions.push(eq(gameSessions.host_user_id, staff.userId));
    }
    if (query.game_mode) {
      conditions.push(eq(gameSessions.game_mode, query.game_mode));
    }
    if (query.status) {
      conditions.push(eq(gameSessions.status, query.status));
    }
    if (query.bank_id) {
      conditions.push(eq(gameSessions.bank_id, query.bank_id));
    }
    if (query.cursor) {
      conditions.push(lt(gameSessions.id, query.cursor));
    }

    const rows = await tx
      .select()
      .from(gameSessions)
      .where(and(...conditions))
      .orderBy(desc(gameSessions.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (sliced[sliced.length - 1]?.id ?? null) : null;

    const sessionIds = sliced.map((r) => r.id);
    const participantCounts = new Map<string, number>();
    if (sessionIds.length > 0) {
      const pRows = await tx
        .select({ game_session_id: gameParticipants.game_session_id })
        .from(gameParticipants)
        .where(
          and(
            eq(gameParticipants.tenant_id, staff.tenantId),
            inArray(gameParticipants.game_session_id, sessionIds)
          )
        );
      for (const row of pRows) {
        participantCounts.set(
          row.game_session_id,
          (participantCounts.get(row.game_session_id) ?? 0) + 1
        );
      }
    }

    return {
      game_sessions: sliced.map((row) =>
        serializeGameSessionSummaryRow(row, participantCounts.get(row.id) ?? 0)
      ),
      pagination: {
        next_cursor: nextCursor,
        limit: query.limit,
      },
    };
  });
}

export async function createGameSession(
  staff: VerifiedStaffContext,
  input: CreateGameSessionInput
) {
  const homeworkDeadline = input.homework_deadline_at ? new Date(input.homework_deadline_at) : null;
  if (
    homeworkDeadline &&
    (Number.isNaN(homeworkDeadline.getTime()) || homeworkDeadline.getTime() <= Date.now())
  ) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Batas waktu mode PR harus berada di masa mendatang.",
      400,
      [{ field: "homework_deadline_at", issue: "Tanggal tidak valid atau sudah lewat" }]
    );
  }

  return withTenantContext(staff.tenantId, async (tx) => {
    const [bank] = await tx
      .select({
        id: questionBanks.id,
        title: questionBanks.title,
        author_id: questionBanks.author_id,
        visibility: questionBanks.visibility,
      })
      .from(questionBanks)
      .where(and(eq(questionBanks.id, input.bank_id), eq(questionBanks.tenant_id, staff.tenantId)))
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }
    assertQuestionBankReadable(bank, staff);

    if (input.classroom_id) {
      const [classroom] = await tx
        .select({ id: classrooms.id })
        .from(classrooms)
        .where(and(eq(classrooms.id, input.classroom_id), eq(classrooms.tenant_id, staff.tenantId)))
        .limit(1);

      if (!classroom) {
        throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
      }
    }

    const questionConditions = [
      eq(questions.tenant_id, staff.tenantId),
      eq(questions.bank_id, bank.id),
    ];
    if (input.question_ids && input.question_ids.length > 0) {
      questionConditions.push(inArray(questions.id, input.question_ids));
    } else {
      questionConditions.push(eq(questions.question_type, "MCQ"));
    }

    const rawQuestions = await tx
      .select()
      .from(questions)
      .where(and(...questionConditions))
      .orderBy(asc(questions.created_at), asc(questions.id));

    if (input.question_ids && input.question_ids.length > 0) {
      const uniqueRequestedIds = Array.from(new Set(input.question_ids));
      const foundMap = new Map(rawQuestions.map((q) => [q.id, q]));
      for (const requestedId of uniqueRequestedIds) {
        const found = foundMap.get(requestedId);
        if (!found) {
          throw new IdentityTenantError(
            "NOT_FOUND",
            "Sebagian soal yang dipilih tidak ditemukan pada bank soal ini.",
            404
          );
        }
        if (found.question_type !== "MCQ") {
          throw new IdentityTenantError(
            "VALIDATION_ERROR",
            "Permainan kelas hanya mendukung soal bertipe Pilihan Ganda (MCQ).",
            400,
            [{ field: "question_ids", issue: `Soal ${found.id} bukan tipe MCQ` }]
          );
        }
      }
    }

    const mcqRows = (
      input.question_ids
        ? input.question_ids
            .map((id) => rawQuestions.find((q) => q.id === id))
            .filter((q): q is typeof questions.$inferSelect => Boolean(q))
        : rawQuestions
    ).slice(0, 50);

    if (mcqRows.length === 0) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Bank soal harus memiliki minimal 1 soal Pilihan Ganda (MCQ) untuk memulai permainan.",
        400,
        [{ field: "bank_id", issue: "Tidak ada soal MCQ yang tersedia" }]
      );
    }

    const shuffleSeed = crypto.randomInt(1, 2_147_483_647);
    const orderedRows = input.shuffle_questions
      ? deterministicGameShuffle(mcqRows, shuffleSeed)
      : mcqRows;

    const snapshots: GameQuestionSnapshot[] = orderedRows.map((q, index) => {
      if (q.options_json.type !== "MCQ" || q.answer_key_json.type !== "MCQ") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Struktur opsi atau kunci jawaban soal MCQ tidak valid.",
          400
        );
      }
      return {
        question_id: q.id,
        order_index: index + 1,
        topic_tag: q.topic_tag,
        stem_html: q.stem_html,
        media_path: q.media_path,
        options: q.options_json.options.map((opt) => ({
          key: opt.key,
          label_html: opt.label_html,
        })),
        correct_key: q.answer_key_json.correct_key,
      };
    });

    const cleanTitle = sanitizePlainText(
      input.title ?? `${bank.title} — ${formatGameModeTitleSuffix(input.game_mode)}`
    ).slice(0, 160);
    if (cleanTitle.length < 2) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Judul sesi permainan minimal 2 karakter.",
        400,
        [{ field: "title", issue: "Judul terlalu pendek" }]
      );
    }

    const cleanBossName = sanitizePlainText(input.boss_name ?? DEFAULT_BOSS_NAME).slice(0, 80);

    const configJson: GameSessionConfigJson = {
      question_snapshots: snapshots,
      time_per_question_sec: input.time_per_question_sec,
      max_participants: input.max_participants,
      allow_nickname: input.allow_nickname,
      shuffle_questions: input.shuffle_questions,
      shuffle_options: input.shuffle_options,
      shuffle_seed: shuffleSeed,
      points_per_correct: DEFAULT_QUIZ_BASE_POINTS,
      round_started_at_utc: null,
      round_ends_at_utc: null,
      paused_remaining_ms: null,
      ...(input.game_mode === "TARIK_TAMBANG_TIM"
        ? {
            tug_of_war: {
              rope_position: 0,
              base_pull_force: BASE_PULL_FORCE,
              win_threshold: DEFAULT_TUG_WIN_THRESHOLD,
              winner_team: null,
            },
          }
        : {}),
      ...(input.game_mode === "TANTANGAN_KELAS"
        ? {
            coop_boss: {
              boss_name: cleanBossName || DEFAULT_BOSS_NAME,
              hp_per_question_per_participant: input.hp_per_question_per_participant,
              damage_per_correct: DEFAULT_COOP_BASE_DAMAGE,
              critical_multiplier: DEFAULT_COOP_CRITICAL_MULTIPLIER,
              boss_hp_max: computeScaledBossMaxHp({
                participantCount: 1,
                questionCount: snapshots.length,
                hpPerQuestionPerParticipant: input.hp_per_question_per_participant,
              }),
              boss_hp_current: computeScaledBossMaxHp({
                participantCount: 1,
                questionCount: snapshots.length,
                hpPerQuestionPerParticipant: input.hp_per_question_per_participant,
              }),
              boss_defeated: false,
            },
          }
        : {}),
    };

    const sessionId = generateUuidV7();
    const realtimeChannel = buildGameRealtimeChannelName(sessionId);

    let created: typeof gameSessions.$inferSelect | undefined;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const roomCode = generateRoomCode();
      try {
        const [inserted] = await tx
          .insert(gameSessions)
          .values({
            id: sessionId,
            tenant_id: staff.tenantId,
            host_user_id: staff.userId,
            bank_id: bank.id,
            classroom_id: input.classroom_id,
            title: cleanTitle,
            game_mode: input.game_mode,
            play_mode: input.play_mode,
            room_code: roomCode,
            realtime_channel: realtimeChannel,
            config_json: configJson,
            status: "LOBBY",
            current_question_index: -1,
            homework_deadline_at: input.play_mode === "HOMEWORK" ? homeworkDeadline : null,
          })
          .returning();
        created = inserted;
        break;
      } catch (error) {
        if (extractPgErrorCode(error) === "23505" && attempt < 5) {
          continue;
        }
        throw error;
      }
    }

    if (!created) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat sesi permainan.", 500);
    }

    if (created.game_mode === "TARIK_TAMBANG_TIM" && created.play_mode === "SPLIT_SCREEN") {
      await ensureSplitScreenTeamParticipants(tx, {
        tenantId: staff.tenantId,
        gameSessionId: created.id,
      });
    }

    return {
      game_session: serializeGameSessionSummaryRow(
        created,
        created.play_mode === "SPLIT_SCREEN" ? 2 : 0
      ),
    };
  });
}

async function ensureSplitScreenTeamParticipants(
  tx: LokaAjarDbTransaction,
  params: { tenantId: string; gameSessionId: string }
): Promise<{
  teamA: typeof gameParticipants.$inferSelect;
  teamB: typeof gameParticipants.$inferSelect;
}> {
  const existing = await tx
    .select()
    .from(gameParticipants)
    .where(
      and(
        eq(gameParticipants.tenant_id, params.tenantId),
        eq(gameParticipants.game_session_id, params.gameSessionId)
      )
    );

  let teamA = existing.find((p) => p.team_side === "A");
  let teamB = existing.find((p) => p.team_side === "B");

  if (!teamA) {
    const [insertedA] = await tx
      .insert(gameParticipants)
      .values({
        id: generateUuidV7(),
        tenant_id: params.tenantId,
        game_session_id: params.gameSessionId,
        student_id: null,
        display_name: "Tim A (Layar Terbagi)",
        team_side: "A",
      })
      .returning();
    teamA = insertedA;
  }

  if (!teamB) {
    const [insertedB] = await tx
      .insert(gameParticipants)
      .values({
        id: generateUuidV7(),
        tenant_id: params.tenantId,
        game_session_id: params.gameSessionId,
        student_id: null,
        display_name: "Tim B (Layar Terbagi)",
        team_side: "B",
      })
      .returning();
    teamB = insertedB;
  }

  if (!teamA || !teamB) {
    throw new IdentityTenantError(
      "INTERNAL_ERROR",
      "Gagal menyiapkan peserta mode layar terbagi.",
      500
    );
  }

  return { teamA, teamB };
}

export async function getGameSessionForHost(staff: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi permainan");

  return withTenantContext(staff.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.tenant_id, staff.tenantId)))
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }
    assertGameHostAccess(session, staff);

    const participants = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.tenant_id, staff.tenantId),
          eq(gameParticipants.game_session_id, session.id)
        )
      )
      .orderBy(desc(gameParticipants.total_score), asc(gameParticipants.joined_at));

    const currentQuestion = await serializeClientQuestionWithSignedMedia(
      staff.tenantId,
      session.config_json,
      session.current_question_index
    );

    const tugOfWar =
      session.game_mode === "TARIK_TAMBANG_TIM"
        ? computeTugOfWarState({
            participants: participants.map((p) => ({
              id: p.id,
              display_name: p.display_name,
              team_side: p.team_side,
              pull_force_total: Number(p.pull_force_total),
              total_score: p.total_score,
            })),
            questionCount: session.config_json.question_snapshots.length,
            basePullForce: session.config_json.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
            winThreshold:
              session.config_json.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
          })
        : null;

    return {
      game_session: serializeGameSessionSummaryRow(session, participants.length),
      current_question: currentQuestion,
      participants: participants.map(serializeParticipantRow),
      tug_of_war: tugOfWar,
      coop_boss: session.config_json.coop_boss ?? null,
    };
  });
}

export async function deleteGameSession(staff: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi permainan");

  return withTenantContext(staff.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.tenant_id, staff.tenantId)))
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }
    assertGameHostAccess(session, staff);

    if (session.status === "RUNNING") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Hentikan (FINISH) sesi permainan yang sedang berlangsung sebelum menghapusnya.",
        409
      );
    }

    await tx
      .delete(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.tenant_id, staff.tenantId)));

    return { deleted_id: sessionId };
  });
}

function buildPostGameSummaryFromRows(
  session: typeof gameSessions.$inferSelect,
  participants: readonly (typeof gameParticipants.$inferSelect)[],
  responses: readonly (typeof gameResponses.$inferSelect)[]
) {
  return computePostGameSummary({
    questions: session.config_json.question_snapshots,
    participants: participants.map((p) => ({
      id: p.id,
      display_name: p.display_name,
      team_side: p.team_side,
      total_score: p.total_score,
      correct_count: p.correct_count,
      answered_count: p.answered_count,
      pull_force_total: Number(p.pull_force_total),
      joined_at: p.joined_at,
    })),
    responses: responses.map((r) => ({
      question_id: r.question_id,
      is_correct: r.is_correct,
      response_time_ms: r.response_time_ms,
    })),
  });
}

export async function controlGameSession(
  staff: VerifiedStaffContext,
  sessionId: string,
  input: ControlGameSessionInput
) {
  assertUuidParam(sessionId, "id", "ID sesi permainan");
  const now = new Date();

  type PendingBroadcast =
    | { event: typeof GAME_REALTIME_EVENTS.GAME_STATE_CHANGED; payload: GameStateChangedPayload }
    | { event: typeof GAME_REALTIME_EVENTS.SCORE_DELTA_UPDATE; payload: ScoreDeltaUpdatePayload }
    | { event: typeof GAME_REALTIME_EVENTS.GAME_FINISHED; payload: GameFinishedPayload };

  const txResult = await withTenantContext(staff.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.tenant_id, staff.tenantId)))
      .for("update")
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }
    assertGameHostAccess(session, staff);

    const config: GameSessionConfigJson = structuredClone(session.config_json);
    const totalQuestions = config.question_snapshots.length;
    if (totalQuestions === 0) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Sesi permainan tidak memiliki butir soal.",
        400
      );
    }

    if (input.action === "SPLIT_SCREEN_ANSWER") {
      if (session.game_mode !== "TARIK_TAMBANG_TIM" || session.play_mode !== "SPLIT_SCREEN") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "SPLIT_SCREEN_ANSWER hanya berlaku untuk Tarik Tambang Tim mode Layar Terbagi.",
          400
        );
      }
      if (session.status !== "RUNNING") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Sesi permainan harus berstatus RUNNING untuk menerima jawaban layar terbagi.",
          409
        );
      }

      const activeSnapshot = config.question_snapshots[session.current_question_index];
      if (!activeSnapshot || activeSnapshot.question_id !== input.question_id) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Soal yang dijawab bukan soal aktif saat ini.",
          409
        );
      }

      const { teamA, teamB } = await ensureSplitScreenTeamParticipants(tx, {
        tenantId: staff.tenantId,
        gameSessionId: session.id,
      });
      const teamParticipant = input.team_side === "A" ? teamA : teamB;

      const [existingResponse] = await tx
        .select({ id: gameResponses.id })
        .from(gameResponses)
        .where(
          and(
            eq(gameResponses.tenant_id, staff.tenantId),
            eq(gameResponses.participant_id, teamParticipant.id),
            eq(gameResponses.question_id, activeSnapshot.question_id)
          )
        )
        .limit(1);

      if (existingResponse) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          `Tim ${input.team_side} sudah menjawab soal ini.`,
          409
        );
      }

      const { isCorrect } = gradeGameMcqAnswer(activeSnapshot, input.selected_key!);
      const roundDurationMs = config.time_per_question_sec * 1000;
      const roundStartMs = config.round_started_at_utc
        ? new Date(config.round_started_at_utc).getTime()
        : now.getTime();
      const responseTimeMs = Math.max(0, Math.min(roundDurationMs, now.getTime() - roundStartMs));
      const scoreAwarded = computeLiveQuizPoints({
        isCorrect,
        playMode: "LIVE",
        responseTimeMs,
        roundDurationMs,
        basePoints: config.points_per_correct,
      });
      const pullDelta = isCorrect ? (config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE) : 0;

      await tx.insert(gameResponses).values({
        id: generateUuidV7(),
        tenant_id: staff.tenantId,
        game_session_id: session.id,
        participant_id: teamParticipant.id,
        question_id: activeSnapshot.question_id,
        selected_key: input.selected_key!,
        is_correct: isCorrect,
        score_awarded: scoreAwarded,
        response_time_ms: responseTimeMs,
        answered_at: now,
      });

      const nextPullTotal = round2(Number(teamParticipant.pull_force_total) + pullDelta);
      await tx
        .update(gameParticipants)
        .set({
          total_score: teamParticipant.total_score + scoreAwarded,
          correct_count: teamParticipant.correct_count + (isCorrect ? 1 : 0),
          answered_count: teamParticipant.answered_count + 1,
          pull_force_total: nextPullTotal.toFixed(2),
          updated_at: now,
        })
        .where(
          and(
            eq(gameParticipants.id, teamParticipant.id),
            eq(gameParticipants.tenant_id, staff.tenantId)
          )
        );

      const allParticipants = await tx
        .select()
        .from(gameParticipants)
        .where(
          and(
            eq(gameParticipants.tenant_id, staff.tenantId),
            eq(gameParticipants.game_session_id, session.id)
          )
        );

      const tugState = computeTugOfWarState({
        participants: allParticipants.map((p) => ({
          id: p.id,
          display_name: p.display_name,
          team_side: p.team_side,
          pull_force_total: Number(p.pull_force_total),
          total_score: p.total_score,
        })),
        questionCount: totalQuestions,
        basePullForce: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        winThreshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
      });

      config.tug_of_war = {
        rope_position: tugState.rope_position,
        base_pull_force: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        win_threshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
        winner_team: tugState.winner_team,
      };

      const [updatedSession] = await tx
        .update(gameSessions)
        .set({
          config_json: config,
          updated_at: now,
        })
        .where(and(eq(gameSessions.id, session.id), eq(gameSessions.tenant_id, staff.tenantId)))
        .returning();

      const broadcast: PendingBroadcast = {
        event: GAME_REALTIME_EVENTS.SCORE_DELTA_UPDATE,
        payload: {
          game_mode: "TARIK_TAMBANG_TIM",
          rope_position: tugState.rope_position,
          team_a_avg_pull: tugState.team_a_avg_pull,
          team_b_avg_pull: tugState.team_b_avg_pull,
          team_a_count: tugState.team_a_count,
          team_b_count: tugState.team_b_count,
          strongest_puller: tugState.strongest_puller,
        },
      };

      return {
        responseData: {
          game_session: serializeGameSessionSummaryRow(
            updatedSession ?? session,
            allParticipants.length
          ),
          split_screen_result: {
            team_side: input.team_side,
            question_id: activeSnapshot.question_id,
            is_correct: isCorrect,
            score_awarded: scoreAwarded,
            pull_delta: pullDelta,
            tug_of_war: tugState,
          },
        },
        broadcast,
      };
    }

    if (session.status === "FINISHED") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Sesi permainan sudah selesai (FINISHED).",
        409
      );
    }

    let nextStatus: GameSessionStatus = session.status;
    let nextQuestionIndex = session.current_question_index;
    let startedAt = session.started_at;
    let finishedAt = session.finished_at;

    if (input.action === "START") {
      if (session.status !== "LOBBY") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Permainan hanya dapat dimulai dari status LOBBY.",
          409
        );
      }
      nextStatus = "RUNNING";
      nextQuestionIndex = 0;
      startedAt = now;
      config.round_started_at_utc = now.toISOString();
      config.round_ends_at_utc =
        session.play_mode === "HOMEWORK"
          ? (session.homework_deadline_at?.toISOString() ?? null)
          : new Date(now.getTime() + config.time_per_question_sec * 1000).toISOString();
      config.paused_remaining_ms = null;
    } else if (input.action === "NEXT_QUESTION") {
      if (session.status !== "RUNNING" && session.status !== "PAUSED") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Mulai permainan terlebih dahulu sebelum berpindah soal.",
          409
        );
      }
      if (session.play_mode === "HOMEWORK") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Mode PR tidak menggunakan perpindahan soal manual dari host.",
          400
        );
      }
      const candidateIndex = session.current_question_index + 1;
      if (candidateIndex >= totalQuestions) {
        nextStatus = "FINISHED";
        finishedAt = now;
        config.round_ends_at_utc = null;
        config.paused_remaining_ms = null;
      } else {
        nextStatus = "RUNNING";
        nextQuestionIndex = candidateIndex;
        config.round_started_at_utc = now.toISOString();
        config.round_ends_at_utc = new Date(
          now.getTime() + config.time_per_question_sec * 1000
        ).toISOString();
        config.paused_remaining_ms = null;
      }
    } else if (input.action === "PAUSE") {
      if (session.status !== "RUNNING") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Hanya permainan berstatus RUNNING yang dapat dijeda.",
          409
        );
      }
      nextStatus = "PAUSED";
      config.paused_remaining_ms = config.round_ends_at_utc
        ? Math.max(0, new Date(config.round_ends_at_utc).getTime() - now.getTime())
        : null;
      config.round_ends_at_utc = null;
    } else if (input.action === "RESUME") {
      if (session.status !== "PAUSED") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Hanya permainan berstatus PAUSED yang dapat dilanjutkan.",
          409
        );
      }
      nextStatus = "RUNNING";
      config.round_started_at_utc = now.toISOString();
      if (session.play_mode === "HOMEWORK") {
        config.round_ends_at_utc = session.homework_deadline_at?.toISOString() ?? null;
      } else {
        const remainingMs = config.paused_remaining_ms ?? config.time_per_question_sec * 1000;
        config.round_ends_at_utc = new Date(now.getTime() + remainingMs).toISOString();
      }
      config.paused_remaining_ms = null;
    } else if (input.action === "FINISH") {
      nextStatus = "FINISHED";
      finishedAt = now;
      config.round_ends_at_utc = null;
      config.paused_remaining_ms = null;
    }

    const participants = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.tenant_id, staff.tenantId),
          eq(gameParticipants.game_session_id, session.id)
        )
      );

    if (nextStatus === "FINISHED" && session.game_mode === "TARIK_TAMBANG_TIM") {
      const tugState = computeTugOfWarState({
        participants: participants.map((p) => ({
          id: p.id,
          display_name: p.display_name,
          team_side: p.team_side,
          pull_force_total: Number(p.pull_force_total),
          total_score: p.total_score,
        })),
        questionCount: totalQuestions,
        basePullForce: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        winThreshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
      });
      config.tug_of_war = {
        rope_position: tugState.rope_position,
        base_pull_force: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        win_threshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
        winner_team: tugState.winner_team,
      };
    }

    const [updatedSession] = await tx
      .update(gameSessions)
      .set({
        status: nextStatus,
        current_question_index: nextQuestionIndex,
        started_at: startedAt,
        finished_at: finishedAt,
        config_json: config,
        updated_at: now,
      })
      .where(and(eq(gameSessions.id, session.id), eq(gameSessions.tenant_id, staff.tenantId)))
      .returning();

    const finalSession = updatedSession ?? session;

    if (nextStatus === "FINISHED") {
      const responses = await tx
        .select()
        .from(gameResponses)
        .where(
          and(
            eq(gameResponses.tenant_id, staff.tenantId),
            eq(gameResponses.game_session_id, session.id)
          )
        );
      const summary = buildPostGameSummaryFromRows(finalSession, participants, responses);
      const broadcast: PendingBroadcast = {
        event: GAME_REALTIME_EVENTS.GAME_FINISHED,
        payload: {
          game_session_id: finalSession.id,
          final_leaderboard: summary.leaderboard,
          hardest_question_ids: summary.hardest_question_ids,
          wrong_topics_summary: summary.wrong_topics_summary,
        },
      };

      return {
        responseData: {
          game_session: serializeGameSessionSummaryRow(finalSession, participants.length),
          current_question: null,
          summary,
        },
        broadcast,
      };
    }

    const questionPayload = await serializeClientQuestionWithSignedMedia(
      staff.tenantId,
      config,
      nextQuestionIndex
    );

    const broadcast: PendingBroadcast = {
      event: GAME_REALTIME_EVENTS.GAME_STATE_CHANGED,
      payload: {
        game_session_id: finalSession.id,
        game_mode: finalSession.game_mode,
        play_mode: finalSession.play_mode,
        status: finalSession.status,
        current_question_index: finalSession.current_question_index,
        question_payload_without_key: questionPayload,
        round_started_at_utc: config.round_started_at_utc,
        round_ends_at_utc: config.round_ends_at_utc,
      },
    };

    return {
      responseData: {
        game_session: serializeGameSessionSummaryRow(finalSession, participants.length),
        current_question: questionPayload,
      },
      broadcast,
    };
  });

  await publishGameRealtimeEvent({
    sessionId,
    tenantId: staff.tenantId,
    event: txResult.broadcast.event,
    payload: txResult.broadcast.payload,
  });

  return txResult.responseData;
}

export async function lookupGameSessionForStudent(input: StudentGameLookupInput) {
  const resolved = await resolveGameSessionByRoomCode(input.room_code);

  return withTenantContext(resolved.tenant_id, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.id, resolved.game_session_id),
          eq(gameSessions.tenant_id, resolved.tenant_id)
        )
      )
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }

    if (session.status === "FINISHED") {
      throw new IdentityTenantError("DUPLICATE_CONFLICT", "Sesi permainan sudah berakhir.", 409);
    }

    if (
      session.play_mode === "HOMEWORK" &&
      session.homework_deadline_at &&
      Date.now() > session.homework_deadline_at.getTime()
    ) {
      throw new IdentityTenantError(
        "LATE_CUTOFF",
        "Batas waktu pengerjaan permainan mode PR telah berakhir.",
        422
      );
    }

    const studentOptions = session.classroom_id
      ? await tx
          .select({
            id: students.id,
            full_name: students.full_name,
          })
          .from(students)
          .where(
            and(
              eq(students.tenant_id, resolved.tenant_id),
              eq(students.classroom_id, session.classroom_id),
              eq(students.is_active, true)
            )
          )
          .orderBy(asc(students.full_name))
      : [];

    return {
      game_session_id: session.id,
      title: session.title,
      game_mode: session.game_mode,
      play_mode: session.play_mode,
      status: session.status,
      room_code: session.room_code,
      realtime_channel: session.realtime_channel,
      allow_nickname: session.config_json.allow_nickname,
      requires_student_pick: Boolean(session.classroom_id && !session.config_json.allow_nickname),
      question_count: session.config_json.question_snapshots.length,
      homework_deadline_at: session.homework_deadline_at?.toISOString() ?? null,
      students: studentOptions,
    };
  });
}

export async function joinGameSession(input: StudentGameJoinInput, request: Request) {
  const existingToken = readGameParticipantToken(request);
  const existingClaims = existingToken ? verifyGameParticipantJwt(existingToken) : null;
  const resolved = await resolveGameSessionByRoomCode(input.room_code);
  const now = new Date();

  const txResult = await withTenantContext(resolved.tenant_id, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.id, resolved.game_session_id),
          eq(gameSessions.tenant_id, resolved.tenant_id)
        )
      )
      .for("update")
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }

    if (session.status === "FINISHED") {
      throw new IdentityTenantError("DUPLICATE_CONFLICT", "Sesi permainan sudah berakhir.", 409);
    }

    if (session.play_mode === "SPLIT_SCREEN") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Mode layar terbagi dimainkan langsung pada layar guru tanpa ponsel siswa.",
        409
      );
    }

    if (
      session.play_mode === "HOMEWORK" &&
      session.homework_deadline_at &&
      now.getTime() > session.homework_deadline_at.getTime()
    ) {
      throw new IdentityTenantError(
        "LATE_CUTOFF",
        "Batas waktu pengerjaan permainan mode PR telah berakhir.",
        422
      );
    }

    const config: GameSessionConfigJson = structuredClone(session.config_json);
    const existingParticipants = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.tenant_id, resolved.tenant_id),
          eq(gameParticipants.game_session_id, session.id)
        )
      );

    let participantRow: typeof gameParticipants.$inferSelect | undefined;
    let resolvedDisplayName = "";
    let resolvedStudentId: string | null = null;

    if (input.student_id) {
      if (!session.classroom_id) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Sesi permainan ini tidak terhubung ke kelas sehingga tidak mendukung pemilihan siswa.",
          400,
          [{ field: "student_id", issue: "Sesi permainan tidak memiliki classroom_id" }]
        );
      }

      const [student] = await tx
        .select({ id: students.id, full_name: students.full_name })
        .from(students)
        .where(
          and(
            eq(students.id, input.student_id),
            eq(students.tenant_id, resolved.tenant_id),
            eq(students.classroom_id, session.classroom_id),
            eq(students.is_active, true)
          )
        )
        .limit(1);

      if (!student) {
        throw new IdentityTenantError(
          "NOT_FOUND",
          "Siswa tidak ditemukan pada daftar kelas sesi ini.",
          404
        );
      }

      resolvedStudentId = student.id;
      const existingByStudent = existingParticipants.find((p) => p.student_id === student.id);
      if (existingByStudent) {
        const isSameBoundParticipant =
          existingClaims !== null &&
          existingClaims.game_session_id === session.id &&
          existingClaims.tenant_id === resolved.tenant_id &&
          existingClaims.participant_id === existingByStudent.id;

        if (!isSameBoundParticipant) {
          throw new IdentityTenantError(
            "DEVICE_MISMATCH",
            "Nama siswa tersebut sudah bergabung dari perangkat lain.",
            409
          );
        }

        participantRow = existingByStudent;
      } else {
        const candidateName =
          config.allow_nickname && input.display_name
            ? sanitizePlainText(input.display_name).slice(0, 60)
            : sanitizePlainText(student.full_name).slice(0, 60);
        resolvedDisplayName = candidateName || student.full_name;
      }
    } else {
      if (!config.allow_nickname) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Sesi ini mewajibkan memilih nama siswa dari daftar kelas.",
          400,
          [{ field: "student_id", issue: "Pilih siswa dari daftar kelas" }]
        );
      }

      const cleanNickname = sanitizePlainText(input.display_name ?? "").slice(0, 60);
      if (cleanNickname.length === 0) {
        throw new IdentityTenantError("VALIDATION_ERROR", "Nama panggilan wajib diisi.", 400, [
          { field: "display_name", issue: "Nama panggilan tidak valid" },
        ]);
      }
      resolvedDisplayName = cleanNickname;
    }

    let coopScaledPayload: ScoreDeltaUpdatePayload | null = null;

    if (!participantRow) {
      if (existingParticipants.length >= config.max_participants) {
        throw new IdentityTenantError(
          "TENANT_QUOTA_EXCEEDED",
          `Kapasitas maksimal ruang permainan (${config.max_participants} peserta) telah penuh.`,
          422
        );
      }

      const duplicateName = existingParticipants.find(
        (p) => p.display_name.toLowerCase() === resolvedDisplayName.toLowerCase()
      );
      if (duplicateName) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Nama tampilan tersebut sudah digunakan di ruang ini. Gunakan nama lain.",
          409
        );
      }

      let teamSide: GameTeamSide | null = null;
      if (session.game_mode === "TARIK_TAMBANG_TIM") {
        const teamACount = existingParticipants.filter((p) => p.team_side === "A").length;
        const teamBCount = existingParticipants.filter((p) => p.team_side === "B").length;
        teamSide = assignBalancedTeamSide(teamACount, teamBCount);
      } else if (session.game_mode === "TANTANGAN_KELAS") {
        teamSide = "COOP";
      }

      try {
        const [inserted] = await tx
          .insert(gameParticipants)
          .values({
            id: generateUuidV7(),
            tenant_id: resolved.tenant_id,
            game_session_id: session.id,
            student_id: resolvedStudentId,
            display_name: resolvedDisplayName,
            team_side: teamSide,
          })
          .returning();
        participantRow = inserted;
      } catch (error) {
        if (extractPgErrorCode(error) === "23505") {
          throw new IdentityTenantError(
            "DUPLICATE_CONFLICT",
            "Peserta dengan nama atau identitas tersebut sudah bergabung.",
            409
          );
        }
        throw error;
      }

      if (session.game_mode === "TANTANGAN_KELAS" && config.coop_boss) {
        const nextScale = applyCoopParticipantScaleOnJoin({
          currentMaxHp: config.coop_boss.boss_hp_max,
          currentHp: config.coop_boss.boss_hp_current,
          newParticipantCount: existingParticipants.length + 1,
          questionCount: config.question_snapshots.length,
          hpPerQuestionPerParticipant: config.coop_boss.hp_per_question_per_participant,
        });
        config.coop_boss = {
          ...config.coop_boss,
          ...nextScale,
        };
        await tx
          .update(gameSessions)
          .set({
            config_json: config,
            updated_at: now,
          })
          .where(
            and(eq(gameSessions.id, session.id), eq(gameSessions.tenant_id, resolved.tenant_id))
          );

        if (session.status === "RUNNING") {
          coopScaledPayload = {
            game_mode: "TANTANGAN_KELAS",
            boss_hp_current: config.coop_boss.boss_hp_current,
            boss_hp_max: config.coop_boss.boss_hp_max,
            last_hit_damage: 0,
            is_critical: false,
            boss_defeated: config.coop_boss.boss_defeated,
          };
        }
      }
    }

    if (!participantRow) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal mendaftarkan peserta game.", 500);
    }

    const expEpochSec = computeGameJwtExpiryEpochSec({
      homeworkDeadlineAt: session.homework_deadline_at,
      nowMs: now.getTime(),
    });
    const token = signGameParticipantJwt({
      game_session_id: session.id,
      participant_id: participantRow.id,
      tenant_id: session.tenant_id,
      exp: expEpochSec,
    });
    const setCookieHeader = buildGameSessionSetCookieHeader(token, expEpochSec, {
      request,
      nowSec: Math.floor(now.getTime() / 1000),
    });

    const studentState = await buildStudentGameStatePayload(tx, {
      session,
      config,
      participant: participantRow,
    });

    return {
      payload: {
        game_participant_token: token,
        realtime_channel: session.realtime_channel,
        participant: serializeParticipantRow(participantRow),
        ...studentState,
      },
      setCookieHeader,
      coopScaledPayload,
      sessionId: session.id,
      tenantId: session.tenant_id,
    };
  });

  if (txResult.coopScaledPayload) {
    await publishGameRealtimeEvent({
      sessionId: txResult.sessionId,
      tenantId: txResult.tenantId,
      event: GAME_REALTIME_EVENTS.SCORE_DELTA_UPDATE,
      payload: txResult.coopScaledPayload,
    });
  }

  return {
    payload: txResult.payload,
    setCookieHeader: txResult.setCookieHeader,
  };
}

async function buildStudentGameStatePayload(
  tx: LokaAjarDbTransaction,
  params: {
    session: typeof gameSessions.$inferSelect;
    config: GameSessionConfigJson;
    participant: typeof gameParticipants.$inferSelect;
  }
) {
  const { session, config, participant } = params;
  const responses = await tx
    .select({
      question_id: gameResponses.question_id,
      score_awarded: gameResponses.score_awarded,
    })
    .from(gameResponses)
    .where(
      and(
        eq(gameResponses.tenant_id, session.tenant_id),
        eq(gameResponses.participant_id, participant.id)
      )
    );
  const answeredIds = new Set(responses.map((r) => r.question_id));

  let currentQuestion: ClientGameQuestionPayload | null = null;
  let questionsForHomework: ClientGameQuestionPayload[] | undefined;

  if (session.status === "RUNNING" || session.status === "PAUSED") {
    if (session.play_mode === "HOMEWORK") {
      const serializedList: ClientGameQuestionPayload[] = [];
      for (let i = 0; i < config.question_snapshots.length; i += 1) {
        const serialized = await serializeClientQuestionWithSignedMedia(
          session.tenant_id,
          config,
          i
        );
        if (serialized) {
          serializedList.push(serialized);
        }
      }
      questionsForHomework = serializedList;
    } else {
      currentQuestion = await serializeClientQuestionWithSignedMedia(
        session.tenant_id,
        config,
        session.current_question_index
      );
    }
  }

  return {
    session: {
      id: session.id,
      title: session.title,
      game_mode: session.game_mode,
      play_mode: session.play_mode,
      room_code: session.room_code,
      realtime_channel: session.realtime_channel,
      status: session.status,
      current_question_index: session.current_question_index,
      question_count: config.question_snapshots.length,
      time_per_question_sec: config.time_per_question_sec,
      round_started_at_utc: config.round_started_at_utc,
      round_ends_at_utc: config.round_ends_at_utc,
      homework_deadline_at: session.homework_deadline_at?.toISOString() ?? null,
    },
    current_question: currentQuestion,
    ...(questionsForHomework ? { questions: questionsForHomework } : {}),
    answered_question_ids: Array.from(answeredIds),
    has_answered_current: currentQuestion ? answeredIds.has(currentQuestion.question_id) : false,
    tug_of_war: config.tug_of_war ?? null,
    coop_boss: config.coop_boss ?? null,
  };
}

export async function getStudentGameState(claims: GameParticipantJwtClaims) {
  return withTenantContext(claims.tenant_id, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.id, claims.game_session_id),
          eq(gameSessions.tenant_id, claims.tenant_id)
        )
      )
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }

    const [participant] = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.id, claims.participant_id),
          eq(gameParticipants.game_session_id, session.id),
          eq(gameParticipants.tenant_id, claims.tenant_id)
        )
      )
      .limit(1);

    if (!participant) {
      throw new IdentityTenantError("UNAUTHORIZED", "Peserta permainan tidak ditemukan.", 401);
    }

    const state = await buildStudentGameStatePayload(tx, {
      session,
      config: session.config_json,
      participant,
    });

    return {
      participant: serializeParticipantRow(participant),
      ...state,
    };
  });
}

export async function submitStudentGameAnswer(
  claims: GameParticipantJwtClaims,
  sessionIdFromRoute: string | null,
  input: StudentGameAnswerInput
) {
  const targetSessionId = sessionIdFromRoute ?? claims.game_session_id;
  if (sessionIdFromRoute && sessionIdFromRoute !== claims.game_session_id) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Token peserta tidak berlaku untuk sesi permainan ini.",
      403
    );
  }
  if (input.game_session_id && input.game_session_id !== claims.game_session_id) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "ID sesi permainan pada payload tidak sesuai dengan token peserta.",
      403
    );
  }

  const now = new Date();

  const txResult = await withTenantContext(claims.tenant_id, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(
        and(eq(gameSessions.id, targetSessionId), eq(gameSessions.tenant_id, claims.tenant_id))
      )
      .for("update")
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }

    if (session.status !== "RUNNING") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        session.status === "FINISHED"
          ? "Sesi permainan sudah berakhir."
          : "Sesi permainan belum berjalan atau sedang dijeda.",
        409
      );
    }

    const config: GameSessionConfigJson = structuredClone(session.config_json);

    if (
      session.play_mode === "HOMEWORK" &&
      session.homework_deadline_at &&
      now.getTime() > session.homework_deadline_at.getTime()
    ) {
      throw new IdentityTenantError(
        "LATE_CUTOFF",
        "Batas waktu pengerjaan permainan mode PR telah berakhir.",
        422
      );
    }

    if (
      session.play_mode === "LIVE" &&
      config.round_ends_at_utc &&
      now.getTime() > new Date(config.round_ends_at_utc).getTime() + LIVE_ROUND_GRACE_MS
    ) {
      throw new IdentityTenantError(
        "LATE_CUTOFF",
        "Waktu menjawab untuk soal ini telah habis.",
        422
      );
    }

    const [participant] = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.id, claims.participant_id),
          eq(gameParticipants.game_session_id, session.id),
          eq(gameParticipants.tenant_id, claims.tenant_id)
        )
      )
      .for("update")
      .limit(1);

    if (!participant) {
      throw new IdentityTenantError("UNAUTHORIZED", "Peserta permainan tidak ditemukan.", 401);
    }

    let snapshot: GameQuestionSnapshot | undefined;
    if (session.play_mode === "HOMEWORK") {
      snapshot = config.question_snapshots.find((q) => q.question_id === input.question_id);
      if (!snapshot) {
        throw new IdentityTenantError(
          "NOT_FOUND",
          "Butir soal tidak ditemukan pada sesi permainan ini.",
          404
        );
      }
    } else {
      const activeSnapshot = config.question_snapshots[session.current_question_index];
      if (!activeSnapshot) {
        throw new IdentityTenantError("DUPLICATE_CONFLICT", "Tidak ada soal aktif saat ini.", 409);
      }
      if (activeSnapshot.question_id !== input.question_id) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Soal yang dikirim bukan soal aktif saat ini.",
          409
        );
      }
      snapshot = activeSnapshot;
    }

    const [existingResponse] = await tx
      .select({ id: gameResponses.id })
      .from(gameResponses)
      .where(
        and(
          eq(gameResponses.tenant_id, claims.tenant_id),
          eq(gameResponses.participant_id, participant.id),
          eq(gameResponses.question_id, snapshot.question_id)
        )
      )
      .limit(1);

    if (existingResponse) {
      throw new IdentityTenantError("DUPLICATE_CONFLICT", "Anda sudah menjawab soal ini.", 409);
    }

    const { isCorrect } = gradeGameMcqAnswer(snapshot, input.selected_key);

    const roundDurationMs = config.time_per_question_sec * 1000;
    const roundStartMs = config.round_started_at_utc
      ? new Date(config.round_started_at_utc).getTime()
      : now.getTime();
    const responseTimeMs = Math.max(0, Math.min(roundDurationMs, now.getTime() - roundStartMs));

    let scoreAwarded = 0;
    let pullDelta = 0;
    let damageResult = { damage: 0, isCritical: false };

    if (session.game_mode === "KUIS_SERENTAK") {
      scoreAwarded = computeLiveQuizPoints({
        isCorrect,
        playMode: session.play_mode,
        responseTimeMs,
        roundDurationMs,
        basePoints: config.points_per_correct,
      });
    } else if (session.game_mode === "TARIK_TAMBANG_TIM") {
      scoreAwarded = computeLiveQuizPoints({
        isCorrect,
        playMode: "LIVE",
        responseTimeMs,
        roundDurationMs,
        basePoints: config.points_per_correct,
      });
      pullDelta = isCorrect ? (config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE) : 0;
    } else if (session.game_mode === "TANTANGAN_KELAS") {
      damageResult = computeBossDamage({
        isCorrect,
        responseTimeMs,
        roundDurationMs,
        baseDamage: config.coop_boss?.damage_per_correct,
        criticalMultiplier: config.coop_boss?.critical_multiplier,
      });
      scoreAwarded = damageResult.damage;
    }

    try {
      await tx.insert(gameResponses).values({
        id: generateUuidV7(),
        tenant_id: claims.tenant_id,
        game_session_id: session.id,
        participant_id: participant.id,
        question_id: snapshot.question_id,
        selected_key: input.selected_key,
        is_correct: isCorrect,
        score_awarded: scoreAwarded,
        response_time_ms: responseTimeMs,
        answered_at: now,
      });
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError("DUPLICATE_CONFLICT", "Anda sudah menjawab soal ini.", 409);
      }
      throw error;
    }

    const nextTotalScore = participant.total_score + scoreAwarded;
    const nextCorrectCount = participant.correct_count + (isCorrect ? 1 : 0);
    const nextAnsweredCount = participant.answered_count + 1;
    const nextPullForceTotal = round2(Number(participant.pull_force_total) + pullDelta);

    const [updatedParticipant] = await tx
      .update(gameParticipants)
      .set({
        total_score: nextTotalScore,
        correct_count: nextCorrectCount,
        answered_count: nextAnsweredCount,
        pull_force_total: nextPullForceTotal.toFixed(2),
        updated_at: now,
      })
      .where(
        and(
          eq(gameParticipants.id, participant.id),
          eq(gameParticipants.tenant_id, claims.tenant_id)
        )
      )
      .returning();

    let deltaPayload: ScoreDeltaUpdatePayload;
    let modeState: Record<string, unknown> = {};

    if (session.game_mode === "TARIK_TAMBANG_TIM") {
      const allParticipants = await tx
        .select()
        .from(gameParticipants)
        .where(
          and(
            eq(gameParticipants.tenant_id, claims.tenant_id),
            eq(gameParticipants.game_session_id, session.id)
          )
        );

      const tugState = computeTugOfWarState({
        participants: allParticipants.map((p) => ({
          id: p.id,
          display_name: p.display_name,
          team_side: p.team_side,
          pull_force_total: Number(p.pull_force_total),
          total_score: p.total_score,
        })),
        questionCount: config.question_snapshots.length,
        basePullForce: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        winThreshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
      });

      config.tug_of_war = {
        rope_position: tugState.rope_position,
        base_pull_force: config.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
        win_threshold: config.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
        winner_team: tugState.winner_team,
      };

      await tx
        .update(gameSessions)
        .set({
          config_json: config,
          updated_at: now,
        })
        .where(and(eq(gameSessions.id, session.id), eq(gameSessions.tenant_id, claims.tenant_id)));

      deltaPayload = {
        game_mode: "TARIK_TAMBANG_TIM",
        rope_position: tugState.rope_position,
        team_a_avg_pull: tugState.team_a_avg_pull,
        team_b_avg_pull: tugState.team_b_avg_pull,
        team_a_count: tugState.team_a_count,
        team_b_count: tugState.team_b_count,
        strongest_puller: tugState.strongest_puller,
      };
      modeState = { tug_of_war: tugState };
    } else if (session.game_mode === "TANTANGAN_KELAS") {
      const existingBoss = config.coop_boss ?? {
        boss_name: DEFAULT_BOSS_NAME,
        hp_per_question_per_participant: 70,
        damage_per_correct: DEFAULT_COOP_BASE_DAMAGE,
        critical_multiplier: DEFAULT_COOP_CRITICAL_MULTIPLIER,
        boss_hp_max: computeScaledBossMaxHp({
          participantCount: 1,
          questionCount: config.question_snapshots.length,
        }),
        boss_hp_current: computeScaledBossMaxHp({
          participantCount: 1,
          questionCount: config.question_snapshots.length,
        }),
        boss_defeated: false,
      };

      const nextBossHp = Math.max(0, existingBoss.boss_hp_current - damageResult.damage);
      const nextBoss = {
        ...existingBoss,
        boss_hp_current: nextBossHp,
        boss_defeated: nextBossHp <= 0,
      };
      config.coop_boss = nextBoss;

      await tx
        .update(gameSessions)
        .set({
          config_json: config,
          updated_at: now,
        })
        .where(and(eq(gameSessions.id, session.id), eq(gameSessions.tenant_id, claims.tenant_id)));

      deltaPayload = {
        game_mode: "TANTANGAN_KELAS",
        boss_hp_current: nextBoss.boss_hp_current,
        boss_hp_max: nextBoss.boss_hp_max,
        last_hit_damage: damageResult.damage,
        is_critical: damageResult.isCritical,
        boss_defeated: nextBoss.boss_defeated,
      };
      modeState = {
        coop_boss: nextBoss,
        is_critical: damageResult.isCritical,
      };
    } else {
      const topParticipants = await tx
        .select({
          id: gameParticipants.id,
          display_name: gameParticipants.display_name,
          total_score: gameParticipants.total_score,
        })
        .from(gameParticipants)
        .where(
          and(
            eq(gameParticipants.tenant_id, claims.tenant_id),
            eq(gameParticipants.game_session_id, session.id)
          )
        )
        .orderBy(desc(gameParticipants.total_score), asc(gameParticipants.joined_at))
        .limit(10);

      const answeredRows = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(gameResponses)
        .where(
          and(
            eq(gameResponses.tenant_id, claims.tenant_id),
            eq(gameResponses.game_session_id, session.id),
            eq(gameResponses.question_id, snapshot.question_id)
          )
        );

      deltaPayload = {
        game_mode: "KUIS_SERENTAK",
        top_leaderboard: topParticipants.map((p) => ({
          participant_id: p.id,
          display_name: p.display_name,
          total_score: p.total_score,
        })),
        answered_count: answeredRows[0]?.total ?? 1,
      };
    }

    return {
      responseData: {
        accepted: true,
        question_id: snapshot.question_id,
        is_correct: isCorrect,
        score_awarded: scoreAwarded,
        pull_delta: pullDelta,
        participant: serializeParticipantRow(updatedParticipant ?? participant),
        ...modeState,
      },
      deltaPayload,
      sessionId: session.id,
      tenantId: claims.tenant_id,
    };
  });

  await publishGameRealtimeEvent({
    sessionId: txResult.sessionId,
    tenantId: txResult.tenantId,
    event: GAME_REALTIME_EVENTS.SCORE_DELTA_UPDATE,
    payload: txResult.deltaPayload,
  });

  logger.info({
    module: "classroom-games",
    event: "student_game_answer_recorded",
    tenant_id: claims.tenant_id,
    metadata: {
      game_session_id: txResult.sessionId,
      is_correct: txResult.responseData.is_correct,
    },
  });

  return txResult.responseData;
}

export async function getGameSessionSummary(staff: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi permainan");

  return withTenantContext(staff.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.tenant_id, staff.tenantId)))
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi permainan tidak ditemukan.", 404);
    }
    assertGameHostAccess(session, staff);

    const participants = await tx
      .select()
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.tenant_id, staff.tenantId),
          eq(gameParticipants.game_session_id, session.id)
        )
      );

    const responses = await tx
      .select()
      .from(gameResponses)
      .where(
        and(
          eq(gameResponses.tenant_id, staff.tenantId),
          eq(gameResponses.game_session_id, session.id)
        )
      );

    const summary = buildPostGameSummaryFromRows(session, participants, responses);
    const tugOfWar =
      session.game_mode === "TARIK_TAMBANG_TIM"
        ? computeTugOfWarState({
            participants: participants.map((p) => ({
              id: p.id,
              display_name: p.display_name,
              team_side: p.team_side,
              pull_force_total: Number(p.pull_force_total),
              total_score: p.total_score,
            })),
            questionCount: session.config_json.question_snapshots.length,
            basePullForce: session.config_json.tug_of_war?.base_pull_force ?? BASE_PULL_FORCE,
            winThreshold:
              session.config_json.tug_of_war?.win_threshold ?? DEFAULT_TUG_WIN_THRESHOLD,
          })
        : null;

    return {
      game_session: serializeGameSessionSummaryRow(session, participants.length),
      ...summary,
      ...(tugOfWar ? { tug_of_war: tugOfWar } : {}),
      ...(session.config_json.coop_boss ? { coop_boss: session.config_json.coop_boss } : {}),
    };
  });
}
