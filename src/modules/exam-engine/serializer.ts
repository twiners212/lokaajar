import crypto from "node:crypto";
import type {
  ExamAnswerPayload,
  ExamAttemptStatus,
  ExamQuestionSnapshotJson,
  McqOptionKey,
  QuestionType,
} from "../../db/schema/types";

export interface StudentExamMcqOptionDto {
  key: McqOptionKey;
  label_html: string;
}

export interface StudentExamMatchingOptionsDto {
  premises: Array<{
    pair_id: string;
    premise_html: string;
  }>;
  responses: Array<{
    response_key: string;
    response_html: string;
  }>;
}

export interface StudentExamEssayOptionsDto {
  max_words: number | null;
}

export type StudentExamQuestionOptionsDto =
  StudentExamMcqOptionDto[] | StudentExamMatchingOptionsDto | StudentExamEssayOptionsDto | null;

export interface StudentExamQuestionDto {
  session_question_id: string;
  order_index: number;
  question_type: QuestionType;
  stem_html: string;
  media_signed_url: string | null;
  options: StudentExamQuestionOptionsDto;
}

export interface StudentRestoredAnswerDto {
  session_question_id: string;
  client_seq: number;
  answer_payload: ExamAnswerPayload;
  is_flagged_unsure: boolean;
  synced_at: string;
}

export interface StudentExamPayloadDto {
  attempt_id: string;
  exam_session_id: string;
  title: string;
  room_label: string | null;
  classroom_name: string;
  subject_name: string;
  status: ExamAttemptStatus;
  server_time_utc: string;
  server_started_at: string;
  server_ends_at: string;
  grace_window_sec: number;
  strict_mode: boolean;
  max_strikes: number;
  strike_count: number;
  total_away_seconds: number;
  questions: StudentExamQuestionDto[];
  restored_answers: StudentRestoredAnswerDto[];
}

export interface RawSessionQuestionSnapshotRow {
  id: string;
  order_index: number;
  weight?: string | number;
  question_snapshot_json: ExamQuestionSnapshotJson;
  media_signed_url?: string | null;
}

export interface RawRestoredAnswerRow {
  session_question_id: string;
  client_seq: number;
  answer_payload: ExamAnswerPayload;
  is_flagged_unsure: boolean;
  synced_at: Date | string;
  is_correct?: boolean | null;
  score_awarded?: string | number | null;
}

export interface SerializeStudentExamPayloadInput {
  attempt: {
    id: string;
    exam_session_id: string;
    status: ExamAttemptStatus;
    question_order_seed: number;
    server_started_at: Date;
    server_ends_at: Date;
    strike_count: number;
    total_away_seconds: number;
  };
  session: {
    title: string;
    room_label: string | null;
    classroom_name: string;
    subject_name: string;
    grace_window_sec: number;
    strict_mode: boolean;
    max_strikes: number;
    shuffle_questions: boolean;
    shuffle_options: boolean;
  };
  questions: readonly RawSessionQuestionSnapshotRow[];
  restoredAnswers: readonly RawRestoredAnswerRow[];
  serverTimeUtc?: Date;
  responseKeySecret?: string;
}

const DEFAULT_MATCHING_SALT = "lokaajar-matching-response-key-v1";

/**
 * Deterministic 32-bit PRNG (Mulberry32) for reproducible per-student question/option ordering.
 */
export function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveSubSeed(baseSeed: number, scopeKey: string): number {
  const digest = crypto.createHash("sha256").update(`${baseSeed}:${scopeKey}`).digest();
  return digest.readUInt32BE(0) || 1;
}

export function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  if (copy.length <= 1) {
    return copy;
  }
  const rng = createDeterministicRng(seed);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const temp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = temp;
  }
  return copy;
}

/**
 * Derives an opaque deterministic `response_key` for MATCHING response options so
 * students cannot infer premise-to-response pair correspondence from `pair_id`.
 */
export function deriveMatchingResponseKey(
  questionOrderSeed: number,
  sessionQuestionId: string,
  pairId: string,
  secret?: string
): string {
  const keySecret = secret && secret.length > 0 ? secret : DEFAULT_MATCHING_SALT;
  const digest = crypto
    .createHmac("sha256", keySecret)
    .update(`${questionOrderSeed}:${sessionQuestionId}:${pairId}`)
    .digest("hex")
    .slice(0, 16);
  return `rk_${digest}`;
}

function serializeQuestionOptionsAllowlist(params: {
  sessionQuestionId: string;
  snapshot: ExamQuestionSnapshotJson;
  questionOrderSeed: number;
  shuffleOptions: boolean;
  responseKeySecret?: string;
}): StudentExamQuestionOptionsDto {
  const { sessionQuestionId, snapshot, questionOrderSeed, shuffleOptions, responseKeySecret } =
    params;
  const optSeed = deriveSubSeed(questionOrderSeed, sessionQuestionId);

  switch (snapshot.question_type) {
    case "MCQ": {
      if (snapshot.options_json.type !== "MCQ") {
        return [];
      }
      const rawOptions = snapshot.options_json.options.map((opt) => ({
        key: opt.key,
        label_html: opt.label_html,
      }));
      return shuffleOptions ? deterministicShuffle(rawOptions, optSeed) : rawOptions;
    }

    case "MATCHING": {
      if (snapshot.options_json.type !== "MATCHING") {
        return { premises: [], responses: [] };
      }
      const premises = snapshot.options_json.pairs.map((pair) => ({
        pair_id: pair.pair_id,
        premise_html: pair.premise_html,
      }));
      const rawResponses = snapshot.options_json.pairs.map((pair) => ({
        response_key: deriveMatchingResponseKey(
          questionOrderSeed,
          sessionQuestionId,
          pair.pair_id,
          responseKeySecret
        ),
        response_html: pair.response_html,
      }));
      // Always shuffle responses on MATCHING so premises & responses never leak 1-to-1 alignment
      const responses = deterministicShuffle(rawResponses, optSeed);
      return { premises, responses };
    }

    case "ESSAY": {
      if (snapshot.options_json.type !== "ESSAY") {
        return { max_words: null };
      }
      return {
        max_words: snapshot.options_json.max_words ?? null,
      };
    }

    case "SHORT_ANSWER":
    default:
      return null;
  }
}

/**
 * Strict allowlist serializer for student exam payloads (`SEC-003`).
 * Explicitly selects ONLY student-safe question/answer fields and guarantees
 * `answer_key_json`, `rubric_text`, `is_correct`, `score_awarded`, and teacher metadata
 * can NEVER be exposed while an exam is active.
 */
export function serializeStudentExamPayload(
  input: SerializeStudentExamPayloadInput
): StudentExamPayloadDto {
  const sortedBase = [...input.questions].sort((a, b) => a.order_index - b.order_index);
  const orderedQuestions = input.session.shuffle_questions
    ? deterministicShuffle(sortedBase, input.attempt.question_order_seed)
    : sortedBase;

  const serializedQuestions: StudentExamQuestionDto[] = orderedQuestions.map((row, idx) => ({
    session_question_id: row.id,
    order_index: idx + 1,
    question_type: row.question_snapshot_json.question_type,
    stem_html: row.question_snapshot_json.stem_html,
    media_signed_url: row.media_signed_url ?? null,
    options: serializeQuestionOptionsAllowlist({
      sessionQuestionId: row.id,
      snapshot: row.question_snapshot_json,
      questionOrderSeed: input.attempt.question_order_seed,
      shuffleOptions: input.session.shuffle_options,
      responseKeySecret: input.responseKeySecret,
    }),
  }));

  const restoredAnswers: StudentRestoredAnswerDto[] = input.restoredAnswers.map((ans) => ({
    session_question_id: ans.session_question_id,
    client_seq: ans.client_seq,
    answer_payload: ans.answer_payload,
    is_flagged_unsure: Boolean(ans.is_flagged_unsure),
    synced_at: ans.synced_at instanceof Date ? ans.synced_at.toISOString() : String(ans.synced_at),
  }));

  const now = input.serverTimeUtc ?? new Date();

  return {
    attempt_id: input.attempt.id,
    exam_session_id: input.attempt.exam_session_id,
    title: input.session.title,
    room_label: input.session.room_label,
    classroom_name: input.session.classroom_name,
    subject_name: input.session.subject_name,
    status: input.attempt.status,
    server_time_utc: now.toISOString(),
    server_started_at: input.attempt.server_started_at.toISOString(),
    server_ends_at: input.attempt.server_ends_at.toISOString(),
    grace_window_sec: input.session.grace_window_sec,
    strict_mode: input.session.strict_mode,
    max_strikes: input.session.max_strikes,
    strike_count: input.attempt.strike_count,
    total_away_seconds: input.attempt.total_away_seconds,
    questions: serializedQuestions,
    restored_answers: restoredAnswers,
  };
}
