import type {
  GamePlayMode,
  GameQuestionSnapshot,
  GameTeamSide,
  McqOptionItem,
  McqOptionKey,
} from "../../db/schema/types";
import { IdentityTenantError } from "../identity-tenant/session-guard";

export const BASE_PULL_FORCE = 100;
export const DEFAULT_TUG_WIN_THRESHOLD = 100;
export const DEFAULT_COOP_HP_PER_Q_PER_PARTICIPANT = 70;
export const DEFAULT_COOP_BASE_DAMAGE = 100;
export const DEFAULT_COOP_CRITICAL_MULTIPLIER = 1.5;
export const DEFAULT_QUIZ_BASE_POINTS = 100;

export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Deterministic Fisher-Yates shuffle using a 32-bit LCG seeded from `seed`.
 */
export function deterministicGameShuffle<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let state = seed >>> 0 || 1;
  for (let i = result.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return result;
}

/**
 * Auto-balances `TARIK_TAMBANG_TIM` into 2 teams (`A` vs `B`), assigning the next
 * student to whichever side has fewer members (tie -> `A`).
 */
export function assignBalancedTeamSide(teamACount: number, teamBCount: number): "A" | "B" {
  return teamACount <= teamBCount ? "A" : "B";
}

export interface TugOfWarParticipantInput {
  id: string;
  display_name: string;
  team_side: GameTeamSide | null;
  pull_force_total: number;
  total_score: number;
}

export interface StrongestPullerInfo {
  participant_id: string;
  display_name: string;
  team_side: "A" | "B";
  pull_force: number;
}

export interface TugOfWarComputedState {
  team_a_count: number;
  team_b_count: number;
  team_a_total_pull: number;
  team_b_total_pull: number;
  team_a_avg_pull: number;
  team_b_avg_pull: number;
  rope_position: number;
  winner_team: "A" | "B" | "DRAW";
  strongest_puller: StrongestPullerInfo | null;
}

/**
 * Computes average-pull fairness for `TARIK_TAMBANG_TIM` (`FR-016`):
 * pull force is averaged per team member (`sum(pull) / team_member_count`)
 * so smaller teams remain completely fair against larger teams.
 * Positive `rope_position` favors Team A (`+100`); negative favors Team B (`-100`).
 */
export function computeTugOfWarState(params: {
  participants: readonly TugOfWarParticipantInput[];
  questionCount: number;
  basePullForce?: number;
  winThreshold?: number;
}): TugOfWarComputedState {
  const basePullForce = Math.max(1, params.basePullForce ?? BASE_PULL_FORCE);
  const winThreshold = Math.max(1, params.winThreshold ?? DEFAULT_TUG_WIN_THRESHOLD);
  const questionDenom = Math.max(1, params.questionCount) * basePullForce;

  let teamACount = 0;
  let teamBCount = 0;
  let teamATotalPull = 0;
  let teamBTotalPull = 0;
  let strongest: TugOfWarParticipantInput | null = null;

  for (const p of params.participants) {
    const pull = Number.isFinite(p.pull_force_total) ? Math.max(0, p.pull_force_total) : 0;
    if (p.team_side === "A") {
      teamACount += 1;
      teamATotalPull += pull;
    } else if (p.team_side === "B") {
      teamBCount += 1;
      teamBTotalPull += pull;
    } else {
      continue;
    }

    if (pull > 0) {
      if (
        !strongest ||
        pull > strongest.pull_force_total ||
        (pull === strongest.pull_force_total && p.total_score > strongest.total_score) ||
        (pull === strongest.pull_force_total &&
          p.total_score === strongest.total_score &&
          p.id < strongest.id)
      ) {
        strongest = { ...p, pull_force_total: pull };
      }
    }
  }

  const rawAvgA = teamACount > 0 ? teamATotalPull / teamACount : 0;
  const rawAvgB = teamBCount > 0 ? teamBTotalPull / teamBCount : 0;
  const teamAAvgPull = round2(rawAvgA);
  const teamBAvgPull = round2(rawAvgB);

  const rawRope = ((rawAvgA - rawAvgB) / questionDenom) * winThreshold;
  const ropePosition = clamp(round2(rawRope), -winThreshold, winThreshold);

  const winnerTeam: "A" | "B" | "DRAW" = ropePosition > 0 ? "A" : ropePosition < 0 ? "B" : "DRAW";

  return {
    team_a_count: teamACount,
    team_b_count: teamBCount,
    team_a_total_pull: round2(teamATotalPull),
    team_b_total_pull: round2(teamBTotalPull),
    team_a_avg_pull: teamAAvgPull,
    team_b_avg_pull: teamBAvgPull,
    rope_position: ropePosition,
    winner_team: winnerTeam,
    strongest_puller:
      strongest && (strongest.team_side === "A" || strongest.team_side === "B")
        ? {
            participant_id: strongest.id,
            display_name: strongest.display_name,
            team_side: strongest.team_side,
            pull_force: round2(strongest.pull_force_total),
          }
        : null,
  };
}

/**
 * Scales cooperative boss max HP proportionally to active participant count and question count (`FR-016`).
 */
export function computeScaledBossMaxHp(params: {
  participantCount: number;
  questionCount: number;
  hpPerQuestionPerParticipant?: number;
}): number {
  const safeParticipants = Math.max(1, Math.floor(params.participantCount));
  const safeQuestions = Math.max(1, Math.floor(params.questionCount));
  const hpPerQ = Math.max(
    10,
    Math.floor(params.hpPerQuestionPerParticipant ?? DEFAULT_COOP_HP_PER_Q_PER_PARTICIPANT)
  );
  return safeParticipants * safeQuestions * hpPerQ;
}

/**
 * Proportionally scales boss HP upward if a late participant joins an active `TANTANGAN_KELAS` battle.
 */
export function applyCoopParticipantScaleOnJoin(params: {
  currentMaxHp: number;
  currentHp: number;
  newParticipantCount: number;
  questionCount: number;
  hpPerQuestionPerParticipant?: number;
}): {
  boss_hp_max: number;
  boss_hp_current: number;
  boss_defeated: boolean;
} {
  const nextMaxHp = computeScaledBossMaxHp({
    participantCount: params.newParticipantCount,
    questionCount: params.questionCount,
    hpPerQuestionPerParticipant: params.hpPerQuestionPerParticipant,
  });
  const addedHp = Math.max(0, nextMaxHp - params.currentMaxHp);
  const nextCurrentHp = clamp(params.currentHp + addedHp, 0, nextMaxHp);
  return {
    boss_hp_max: nextMaxHp,
    boss_hp_current: nextCurrentHp,
    boss_defeated: nextCurrentHp <= 0,
  };
}

export function computeBossDamage(params: {
  isCorrect: boolean;
  responseTimeMs: number;
  roundDurationMs: number;
  baseDamage?: number;
  criticalMultiplier?: number;
}): { damage: number; isCritical: boolean } {
  if (!params.isCorrect) {
    return { damage: 0, isCritical: false };
  }

  const baseDamage = Math.max(1, Math.round(params.baseDamage ?? DEFAULT_COOP_BASE_DAMAGE));
  const criticalMultiplier = Math.max(
    1,
    params.criticalMultiplier ?? DEFAULT_COOP_CRITICAL_MULTIPLIER
  );
  const isCritical =
    params.roundDurationMs > 0 &&
    params.responseTimeMs >= 0 &&
    params.responseTimeMs <= Math.floor(params.roundDurationMs * 0.35);

  return {
    damage: isCritical ? Math.round(baseDamage * criticalMultiplier) : baseDamage,
    isCritical,
  };
}

export function computeLiveQuizPoints(params: {
  isCorrect: boolean;
  playMode: GamePlayMode;
  responseTimeMs: number;
  roundDurationMs: number;
  basePoints?: number;
}): number {
  if (!params.isCorrect) {
    return 0;
  }

  const basePoints = Math.max(1, Math.round(params.basePoints ?? DEFAULT_QUIZ_BASE_POINTS));
  if (params.playMode !== "LIVE") {
    return basePoints;
  }

  const safeDuration = Math.max(1, params.roundDurationMs);
  const clampedTime = clamp(params.responseTimeMs, 0, safeDuration);
  const speedRatio = 1 - clampedTime / safeDuration;
  const speedBonus = Math.round(50 * speedRatio);
  return basePoints + speedBonus;
}

export function gradeGameMcqAnswer(
  snapshot: GameQuestionSnapshot,
  selectedKey: McqOptionKey
): { isCorrect: boolean } {
  const validOptionKeys = new Set(snapshot.options.map((opt) => opt.key));
  if (!validOptionKeys.has(selectedKey)) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Opsi jawaban tidak tersedia pada butir soal ini.",
      400,
      [{ field: "selected_key", issue: `Opsi '${selectedKey}' tidak ditemukan` }]
    );
  }

  return {
    isCorrect: selectedKey === snapshot.correct_key,
  };
}

export interface ClientGameQuestionPayload {
  question_id: string;
  order_index: number;
  stem_html: string;
  media_signed_url: string | null;
  options: McqOptionItem[];
}

/**
 * Allowlist-only student/projector question serializer (`SEC-003`):
 * NEVER exposes `correct_key`, `answer_key_json`, `topic_tag`, or `rubric_text`.
 */
export function serializeGameQuestionForClient(
  snapshot: GameQuestionSnapshot,
  options: {
    orderIndex: number;
    shuffleSeed: number;
    shuffleOptions: boolean;
    mediaSignedUrl: string | null;
  }
): ClientGameQuestionPayload {
  const cleanOptions: McqOptionItem[] = snapshot.options.map((opt) => ({
    key: opt.key,
    label_html: opt.label_html,
  }));

  const orderedOptions = options.shuffleOptions
    ? deterministicGameShuffle(cleanOptions, options.shuffleSeed ^ (options.orderIndex + 17))
    : cleanOptions;

  return {
    question_id: snapshot.question_id,
    order_index: options.orderIndex,
    stem_html: snapshot.stem_html,
    media_signed_url: options.mediaSignedUrl,
    options: orderedOptions,
  };
}

export interface SummaryParticipantInput {
  id: string;
  display_name: string;
  team_side: GameTeamSide | null;
  total_score: number;
  correct_count: number;
  answered_count: number;
  pull_force_total: number;
  joined_at: Date;
}

export interface SummaryResponseInput {
  question_id: string;
  is_correct: boolean;
  response_time_ms: number;
}

export interface LeaderboardEntryDto {
  rank: number;
  participant_id: string;
  display_name: string;
  team_side: GameTeamSide | null;
  total_score: number;
  correct_count: number;
  answered_count: number;
  accuracy_pct: number;
  pull_force_total: number;
}

export interface WrongTopicSummaryItem {
  topic_tag: string;
  total_answers: number;
  wrong_count: number;
  correct_count: number;
  wrong_rate_pct: number;
  question_ids: string[];
}

export interface HardestQuestionSummaryItem {
  question_id: string;
  order_index: number;
  topic_tag: string;
  stem_html: string;
  correct_key: McqOptionKey;
  total_answers: number;
  wrong_count: number;
  correct_count: number;
  wrong_rate_pct: number;
}

export function computePostGameSummary(params: {
  questions: readonly GameQuestionSnapshot[];
  participants: readonly SummaryParticipantInput[];
  responses: readonly SummaryResponseInput[];
}): {
  leaderboard: LeaderboardEntryDto[];
  wrong_topics_summary: WrongTopicSummaryItem[];
  hardest_questions: HardestQuestionSummaryItem[];
  hardest_question_ids: string[];
} {
  const sortedParticipants = [...params.participants].sort((a, b) => {
    if (b.total_score !== a.total_score) return b.total_score - a.total_score;
    if (b.correct_count !== a.correct_count) return b.correct_count - a.correct_count;
    if (a.answered_count !== b.answered_count) return a.answered_count - b.answered_count;
    return a.joined_at.getTime() - b.joined_at.getTime();
  });

  const leaderboard: LeaderboardEntryDto[] = sortedParticipants.map((p, index) => ({
    rank: index + 1,
    participant_id: p.id,
    display_name: p.display_name,
    team_side: p.team_side,
    total_score: p.total_score,
    correct_count: p.correct_count,
    answered_count: p.answered_count,
    accuracy_pct: p.answered_count > 0 ? round2((p.correct_count / p.answered_count) * 100) : 0,
    pull_force_total: round2(p.pull_force_total),
  }));

  const questionStats = new Map<string, { total: number; wrong: number; correct: number }>();
  for (const q of params.questions) {
    questionStats.set(q.question_id, { total: 0, wrong: 0, correct: 0 });
  }

  for (const r of params.responses) {
    const stat = questionStats.get(r.question_id);
    if (!stat) {
      continue;
    }
    stat.total += 1;
    if (r.is_correct) {
      stat.correct += 1;
    } else {
      stat.wrong += 1;
    }
  }

  const topicMap = new Map<
    string,
    { total: number; wrong: number; correct: number; questionIds: string[] }
  >();

  const hardestQuestions: HardestQuestionSummaryItem[] = params.questions.map((q, idx) => {
    const stat = questionStats.get(q.question_id) ?? { total: 0, wrong: 0, correct: 0 };
    const topicBucket = topicMap.get(q.topic_tag) ?? {
      total: 0,
      wrong: 0,
      correct: 0,
      questionIds: [],
    };
    topicBucket.total += stat.total;
    topicBucket.wrong += stat.wrong;
    topicBucket.correct += stat.correct;
    topicBucket.questionIds.push(q.question_id);
    topicMap.set(q.topic_tag, topicBucket);

    return {
      question_id: q.question_id,
      order_index: idx + 1,
      topic_tag: q.topic_tag,
      stem_html: q.stem_html,
      correct_key: q.correct_key,
      total_answers: stat.total,
      wrong_count: stat.wrong,
      correct_count: stat.correct,
      wrong_rate_pct: stat.total > 0 ? round2((stat.wrong / stat.total) * 100) : 0,
    };
  });

  hardestQuestions.sort((a, b) => {
    if (b.wrong_count !== a.wrong_count) return b.wrong_count - a.wrong_count;
    if (b.wrong_rate_pct !== a.wrong_rate_pct) return b.wrong_rate_pct - a.wrong_rate_pct;
    return a.order_index - b.order_index;
  });

  const wrongTopicsSummary: WrongTopicSummaryItem[] = Array.from(topicMap.entries())
    .map(([topicTag, bucket]) => ({
      topic_tag: topicTag,
      total_answers: bucket.total,
      wrong_count: bucket.wrong,
      correct_count: bucket.correct,
      wrong_rate_pct: bucket.total > 0 ? round2((bucket.wrong / bucket.total) * 100) : 0,
      question_ids: bucket.questionIds,
    }))
    .sort((a, b) => {
      if (b.wrong_count !== a.wrong_count) return b.wrong_count - a.wrong_count;
      if (b.wrong_rate_pct !== a.wrong_rate_pct) return b.wrong_rate_pct - a.wrong_rate_pct;
      return a.topic_tag.localeCompare(b.topic_tag);
    });

  const hardestQuestionIds = hardestQuestions
    .filter((q) => q.wrong_count > 0)
    .slice(0, 3)
    .map((q) => q.question_id);

  return {
    leaderboard,
    wrong_topics_summary: wrongTopicsSummary,
    hardest_questions: hardestQuestions,
    hardest_question_ids: hardestQuestionIds,
  };
}
