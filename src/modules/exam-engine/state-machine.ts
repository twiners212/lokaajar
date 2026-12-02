import type {
  EssayReviewStatus,
  ExamAnswerPayload,
  ExamAttemptStatus,
  ExamQuestionSnapshotJson,
} from "../../db/schema/types";
import { deriveMatchingResponseKey } from "./serializer";

export const POOR_SIGNAL_THRESHOLD_MS = 45_000;

export type MonitorParticipantState =
  "working" | "away" | "locked" | "poor_signal" | "submitted" | "not_started" | "absent";

export interface GraceWindowEvaluation {
  withinExamTime: boolean;
  withinGraceWindow: boolean;
  isLateCutoff: boolean;
  cutoffAtMs: number;
}

export function evaluateGraceWindowCutoff(params: {
  serverNowMs: number;
  serverEndsAtMs: number;
  graceWindowSec: number;
}): GraceWindowEvaluation {
  const cutoffAtMs = params.serverEndsAtMs + params.graceWindowSec * 1000;
  const withinExamTime = params.serverNowMs <= params.serverEndsAtMs;
  const withinGraceWindow =
    params.serverNowMs > params.serverEndsAtMs && params.serverNowMs <= cutoffAtMs;
  const isLateCutoff = params.serverNowMs > cutoffAtMs;

  return {
    withinExamTime,
    withinGraceWindow,
    isLateCutoff,
    cutoffAtMs,
  };
}

export interface IncomingSyncAnswerItem {
  session_question_id: string;
  client_seq: number;
  answer_payload: ExamAnswerPayload;
  is_flagged_unsure: boolean;
}

/**
 * Deduplicates an incoming answer sync batch by `session_question_id`, preserving only
 * the item with the highest monotonic `client_seq` (deterministic idempotency).
 */
export function selectHighestSeqAnswers(
  incomingAnswers: readonly IncomingSyncAnswerItem[]
): IncomingSyncAnswerItem[] {
  const bestByQuestion = new Map<string, IncomingSyncAnswerItem>();
  for (const item of incomingAnswers) {
    const current = bestByQuestion.get(item.session_question_id);
    if (!current || item.client_seq > current.client_seq) {
      bestByQuestion.set(item.session_question_id, item);
    }
  }
  return Array.from(bestByQuestion.values());
}

export interface IncomingProctorEventItem {
  client_event_id: string;
  event_type: "PAGE_EXIT";
  duration_seconds: number;
}

export interface ProctorStrikeTransitionResult {
  nextStatus: ExamAttemptStatus;
  nextStrikeCount: number;
  nextTotalAwaySeconds: number;
  newlyLocked: boolean;
  addedStrikes: number;
  addedAwaySeconds: number;
}

/**
 * Pure deterministic 3-strike state machine (`FR-012`).
 * Counts only newly observed (non-duplicate) PAGE_EXIT events while `IN_PROGRESS`
 * and transitions to `LOCKED` once `strike_count >= max_strikes` when `strict_mode = true`.
 */
export function applyProctorStrikes(params: {
  currentStatus: ExamAttemptStatus;
  currentStrikeCount: number;
  currentTotalAwaySeconds: number;
  strictMode: boolean;
  maxStrikes: number;
  newlyInsertedEvents: readonly IncomingProctorEventItem[];
}): ProctorStrikeTransitionResult {
  if (params.currentStatus === "LOCKED") {
    return {
      nextStatus: "LOCKED",
      nextStrikeCount: params.currentStrikeCount,
      nextTotalAwaySeconds: params.currentTotalAwaySeconds,
      newlyLocked: false,
      addedStrikes: 0,
      addedAwaySeconds: 0,
    };
  }

  let addedStrikes = 0;
  let addedAwaySeconds = 0;

  for (const evt of params.newlyInsertedEvents) {
    if (evt.event_type === "PAGE_EXIT") {
      addedAwaySeconds += Math.max(0, Math.floor(evt.duration_seconds));
      if (params.strictMode) {
        addedStrikes += 1;
      }
    }
  }

  const nextStrikeCount = params.currentStrikeCount + addedStrikes;
  const nextTotalAwaySeconds = params.currentTotalAwaySeconds + addedAwaySeconds;
  const shouldLock = params.strictMode && addedStrikes > 0 && nextStrikeCount >= params.maxStrikes;

  return {
    nextStatus: shouldLock ? "LOCKED" : "IN_PROGRESS",
    nextStrikeCount,
    nextTotalAwaySeconds,
    newlyLocked: shouldLock,
    addedStrikes,
    addedAwaySeconds,
  };
}

export interface GradedQuestionResult {
  isCorrect: boolean | null;
  scoreAwarded: number | null;
}

function normalizeShortAnswerText(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Deterministic backend objective question grader (`ADR-005`, `FR-014`).
 */
export function gradeObjectiveQuestion(params: {
  snapshot: ExamQuestionSnapshotJson;
  weight: number;
  answerPayload: ExamAnswerPayload | null | undefined;
  questionOrderSeed: number;
  sessionQuestionId: string;
  responseKeySecret?: string;
}): GradedQuestionResult {
  const {
    snapshot,
    weight,
    answerPayload,
    questionOrderSeed,
    sessionQuestionId,
    responseKeySecret,
  } = params;

  if (snapshot.question_type === "ESSAY") {
    return {
      isCorrect: null,
      scoreAwarded: null,
    };
  }

  if (!answerPayload) {
    return {
      isCorrect: false,
      scoreAwarded: 0,
    };
  }

  switch (snapshot.question_type) {
    case "MCQ": {
      if (snapshot.answer_key_json.type !== "MCQ") {
        return { isCorrect: false, scoreAwarded: 0 };
      }
      const selectedKey = "selected_key" in answerPayload ? answerPayload.selected_key : undefined;
      const isCorrect = selectedKey === snapshot.answer_key_json.correct_key;
      return {
        isCorrect,
        scoreAwarded: isCorrect ? weight : 0,
      };
    }

    case "SHORT_ANSWER": {
      if (snapshot.answer_key_json.type !== "SHORT_ANSWER") {
        return { isCorrect: false, scoreAwarded: 0 };
      }
      const rawText = "text" in answerPayload ? answerPayload.text : "";
      const normalizedStudent = normalizeShortAnswerText(rawText);
      if (normalizedStudent.length === 0) {
        return { isCorrect: false, scoreAwarded: 0 };
      }

      const caseSensitive = snapshot.answer_key_json.case_sensitive;
      const isCorrect = snapshot.answer_key_json.accepted_answers.some((accepted) => {
        const normalizedAccepted = normalizeShortAnswerText(accepted);
        return caseSensitive
          ? normalizedStudent === normalizedAccepted
          : normalizedStudent.toLowerCase() === normalizedAccepted.toLowerCase();
      });

      return {
        isCorrect,
        scoreAwarded: isCorrect ? weight : 0,
      };
    }

    case "MATCHING": {
      if (snapshot.answer_key_json.type !== "MATCHING") {
        return { isCorrect: false, scoreAwarded: 0 };
      }
      const pairs = "pairs" in answerPayload ? answerPayload.pairs : [];
      const correctPairs = snapshot.answer_key_json.correct_pairs;
      if (pairs.length !== correctPairs.length || correctPairs.length === 0) {
        return { isCorrect: false, scoreAwarded: 0 };
      }

      const studentMap = new Map<string, string>();
      for (const selection of pairs) {
        studentMap.set(selection.pair_id, selection.response_key);
      }
      if (studentMap.size !== correctPairs.length) {
        return { isCorrect: false, scoreAwarded: 0 };
      }

      const isCorrect = correctPairs.every((expectedPair) => {
        const expectedResponseKey = deriveMatchingResponseKey(
          questionOrderSeed,
          sessionQuestionId,
          expectedPair.pair_id,
          responseKeySecret
        );
        return studentMap.get(expectedPair.pair_id) === expectedResponseKey;
      });

      return {
        isCorrect,
        scoreAwarded: isCorrect ? weight : 0,
      };
    }
  }
}

export interface AttemptScoreSummary {
  autoScore: number;
  manualEssayScore: null;
  finalScore100: number | null;
  essayReviewStatus: EssayReviewStatus;
}

export function computeAttemptScores(params: {
  questions: ReadonlyArray<{ id: string; question_type: string; weight: number }>;
  gradedByQuestionId: ReadonlyMap<string, GradedQuestionResult>;
}): AttemptScoreSummary {
  let hasEssay = false;
  let totalWeight = 0;
  let autoScore = 0;

  for (const question of params.questions) {
    totalWeight += question.weight;
    if (question.question_type === "ESSAY") {
      hasEssay = true;
      continue;
    }
    const graded = params.gradedByQuestionId.get(question.id);
    if (graded?.scoreAwarded !== null && graded?.scoreAwarded !== undefined) {
      autoScore += graded.scoreAwarded;
    }
  }

  const roundedAutoScore = Math.round(autoScore * 100) / 100;
  const essayReviewStatus: EssayReviewStatus = hasEssay ? "PENDING" : "NOT_REQUIRED";
  const finalScore100 =
    !hasEssay && totalWeight > 0
      ? Math.round((roundedAutoScore / totalWeight) * 10000) / 100
      : null;

  return {
    autoScore: roundedAutoScore,
    manualEssayScore: null,
    finalScore100,
    essayReviewStatus,
  };
}

export function classifyMonitorParticipantState(params: {
  status: ExamAttemptStatus | null;
  isAway: boolean;
  lastHeartbeatAt: Date | null;
  nowMs: number;
  poorSignalThresholdMs?: number;
}): MonitorParticipantState {
  if (!params.status || params.status === "NOT_STARTED") {
    return "not_started";
  }
  if (params.status === "ABSENT") {
    return "absent";
  }
  if (params.status === "SUBMITTED") {
    return "submitted";
  }
  if (params.status === "LOCKED") {
    return "locked";
  }
  if (params.isAway) {
    return "away";
  }

  const thresholdMs = params.poorSignalThresholdMs ?? POOR_SIGNAL_THRESHOLD_MS;
  if (!params.lastHeartbeatAt || params.nowMs - params.lastHeartbeatAt.getTime() > thresholdMs) {
    return "poor_signal";
  }

  return "working";
}
