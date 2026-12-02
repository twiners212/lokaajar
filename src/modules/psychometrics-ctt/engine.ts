import type {
  EssayReviewStatus,
  ExamItemMetricJson,
  ExamTopicMasteryJson,
  ItemDifficultyCategory,
  ItemDiscriminationCategory,
  ItemDistractorMetricJson,
  ItemRecommendation,
  McqOptionKey,
  PendingEssayStudentJson,
  QuestionType,
  ReliabilityMethod,
  ReliabilityPredicate,
  StudentKktpRecordJson,
  TopicMasteryItemJson,
} from "../../db/schema/types";

export const SMALL_SAMPLE_THRESHOLD = 15;
export const SMALL_SAMPLE_WARNING_MESSAGE =
  "Ukuran sampel kecil (N < 15); interpretasi daya beda dan reliabilitas bersifat indikatif.";

export const DISTRACTOR_EFFECTIVE_MIN_PCT = 5;

const DEFAULT_MCQ_KEYS: readonly McqOptionKey[] = ["A", "B", "C", "D"];

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function classifyDifficultyP(p: number): ItemDifficultyCategory {
  const normalized = round6(p);
  if (normalized < 0.3) {
    return "SUKAR";
  }
  if (normalized <= 0.7) {
    return "SEDANG";
  }
  return "MUDAH";
}

export function classifyDiscriminationD(d: number): ItemDiscriminationCategory {
  const normalized = round6(d);
  if (normalized >= 0.3) {
    return "BAIK";
  }
  if (normalized >= 0.2) {
    return "CUKUP";
  }
  return "REVISI_BURUK";
}

export function classifyReliabilityPredicate(coeff: number): ReliabilityPredicate {
  const normalized = round6(coeff);
  if (normalized >= 0.8) {
    return "Sangat Tinggi";
  }
  if (normalized >= 0.6) {
    return "Tinggi";
  }
  if (normalized >= 0.4) {
    return "Cukup";
  }
  return "Rendah";
}

export function determineItemRecommendation(params: {
  sampleSizeN: number;
  difficultyP: number;
  discriminationD: number;
  questionType: QuestionType;
  distractors: readonly ItemDistractorMetricJson[] | null;
}): { recommendation: ItemRecommendation; reasons: string[] } {
  const { sampleSizeN, difficultyP, discriminationD, questionType, distractors } = params;
  const p = round6(difficultyP);
  const d = round6(discriminationD);

  if (sampleSizeN === 0) {
    return {
      recommendation: "FIX",
      reasons: ["Belum ada data jawaban peserta yang dikumpulkan."],
    };
  }

  const reasons: string[] = [];

  if (d < 0) {
    reasons.push("Daya beda negatif (kelompok bawah lebih banyak menjawab benar; periksa kunci).");
  } else if (d < 0.1) {
    reasons.push("Daya beda sangat rendah (< 0,10).");
  } else if (d < 0.2) {
    reasons.push("Daya beda rendah (< 0,20).");
  } else if (d < 0.3) {
    reasons.push("Daya beda cukup (0,20–0,29), disarankan penyempurnaan redaksi.");
  }

  if (p < 0.2) {
    reasons.push("Butir terlalu sukar (P < 0,20).");
  } else if (p < 0.3) {
    reasons.push("Tingkat kesukaran tergolong sukar (P < 0,30).");
  } else if (p > 0.8) {
    reasons.push("Butir terlalu mudah (P > 0,80).");
  } else if (p > 0.7) {
    reasons.push("Tingkat kesukaran tergolong mudah (P > 0,70).");
  }

  const ineffectiveKeys =
    questionType === "MCQ" && distractors
      ? distractors
          .filter((opt) => !opt.is_correct && opt.is_effective_distractor === false)
          .map((o) => o.key)
      : [];

  if (ineffectiveKeys.length > 0) {
    reasons.push(`Pengecoh kurang efektif (< 5%): ${ineffectiveKeys.join(", ")}.`);
  }

  // Replace rules: negative D, near-zero D (< 0.10), or low D (< 0.20) paired with extreme difficulty
  if (d < 0 || d < 0.1 || (d < 0.2 && (p < 0.2 || p > 0.8))) {
    return {
      recommendation: "REPLACE",
      reasons: reasons.length > 0 ? reasons : ["Butir soal tidak layak digunakan kembali."],
    };
  }

  // Reuse rules: good discrimination (>= 0.30), moderate difficulty (0.30..0.70), and all distractors effective (for MCQ)
  if (d >= 0.3 && p >= 0.3 && p <= 0.7 && ineffectiveKeys.length === 0) {
    return {
      recommendation: "REUSE",
      reasons: ["Tingkat kesukaran sedang, daya beda baik, dan pengecoh berfungsi efektif."],
    };
  }

  return {
    recommendation: "FIX",
    reasons: reasons.length > 0 ? reasons : ["Butir soal perlu peninjauan atau perbaikan minor."],
  };
}

/**
 * Computes Kuder-Richardson Formula 20 (KR-20) deterministically for dichotomous (0/1) items.
 * Uses population variance (`1/N`) consistent with `p_i * q_i` item variance.
 * Returns `0` safely when `N < 2`, `K < 2`, or total score variance is zero.
 */
export function computeKr20(binaryMatrix: readonly (readonly number[])[]): number {
  const n = binaryMatrix.length;
  if (n < 2) {
    return 0;
  }

  const k = binaryMatrix[0]?.length ?? 0;
  if (k < 2) {
    return 0;
  }

  let sumPq = 0;
  for (let itemIdx = 0; itemIdx < k; itemIdx += 1) {
    let correctCount = 0;
    for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
      const val = binaryMatrix[studentIdx]?.[itemIdx] ?? 0;
      correctCount += val > 0 ? 1 : 0;
    }
    const p = correctCount / n;
    const q = 1 - p;
    sumPq += p * q;
  }

  const totals = new Array<number>(n);
  let sumTotals = 0;
  for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
    let rowSum = 0;
    const row = binaryMatrix[studentIdx];
    for (let itemIdx = 0; itemIdx < k; itemIdx += 1) {
      rowSum += (row?.[itemIdx] ?? 0) > 0 ? 1 : 0;
    }
    totals[studentIdx] = rowSum;
    sumTotals += rowSum;
  }

  const meanTotal = sumTotals / n;
  let totalSqDiff = 0;
  for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
    const diff = (totals[studentIdx] ?? 0) - meanTotal;
    totalSqDiff += diff * diff;
  }
  const totalVariance = totalSqDiff / n;

  if (totalVariance <= 1e-12) {
    return 0;
  }

  let coeff = (k / (k - 1)) * (1 - sumPq / totalVariance);
  if (coeff > 1 && coeff < 1 + 1e-9) {
    coeff = 1;
  }
  return round4(coeff);
}

/**
 * Computes Cronbach's Alpha deterministically for mixed or polytomous item scores.
 * Returns `0` safely when `N < 2`, `K < 2`, or total score variance is zero.
 */
export function computeCronbachsAlpha(scoreMatrix: readonly (readonly number[])[]): number {
  const n = scoreMatrix.length;
  if (n < 2) {
    return 0;
  }

  const k = scoreMatrix[0]?.length ?? 0;
  if (k < 2) {
    return 0;
  }

  let sumItemVar = 0;
  for (let itemIdx = 0; itemIdx < k; itemIdx += 1) {
    let itemSum = 0;
    for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
      itemSum += scoreMatrix[studentIdx]?.[itemIdx] ?? 0;
    }
    const itemMean = itemSum / n;

    let itemSqDiff = 0;
    for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
      const diff = (scoreMatrix[studentIdx]?.[itemIdx] ?? 0) - itemMean;
      itemSqDiff += diff * diff;
    }
    sumItemVar += itemSqDiff / n;
  }

  const totals = new Array<number>(n);
  let sumTotals = 0;
  for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
    let rowSum = 0;
    const row = scoreMatrix[studentIdx];
    for (let itemIdx = 0; itemIdx < k; itemIdx += 1) {
      rowSum += row?.[itemIdx] ?? 0;
    }
    totals[studentIdx] = rowSum;
    sumTotals += rowSum;
  }

  const meanTotal = sumTotals / n;
  let totalSqDiff = 0;
  for (let studentIdx = 0; studentIdx < n; studentIdx += 1) {
    const diff = (totals[studentIdx] ?? 0) - meanTotal;
    totalSqDiff += diff * diff;
  }
  const totalVariance = totalSqDiff / n;

  if (totalVariance <= 1e-12) {
    return 0;
  }

  let coeff = (k / (k - 1)) * (1 - sumItemVar / totalVariance);
  if (coeff > 1 && coeff < 1 + 1e-9) {
    coeff = 1;
  }
  return round4(coeff);
}

export interface CttQuestionInput {
  session_question_id: string;
  source_question_id: string | null;
  order_index: number;
  question_type: QuestionType;
  topic_tag: string;
  weight: number;
  mcq_options?: readonly McqOptionKey[];
  mcq_correct_key?: McqOptionKey | null;
}

export interface CttAttemptAnswerInput {
  session_question_id: string;
  score_awarded: number | null;
  is_correct: boolean | null;
  selected_mcq_key?: McqOptionKey | null;
}

export interface CttAttemptInput {
  attempt_id: string;
  student_id: string;
  final_score_100: number | null;
  essay_review_status: EssayReviewStatus;
  auto_score: number;
  manual_essay_score: number | null;
  answers_by_question_id: ReadonlyMap<string, CttAttemptAnswerInput>;
}

export interface CttAnalysisInput {
  kktp_threshold: number;
  questions: readonly CttQuestionInput[];
  submitted_attempts: readonly CttAttemptInput[];
}

export interface CttAnalysisOutput {
  sample_size_n: number;
  small_sample_warning: boolean;
  small_sample_warning_message: string | null;
  mean_score: number | null;
  highest_score: number | null;
  lowest_score: number | null;
  pass_rate_pct: number | null;
  reliability_coeff: number;
  reliability_method: ReliabilityMethod;
  reliability_predicate: ReliabilityPredicate;
  items_metrics: ExamItemMetricJson[];
  topic_mastery: ExamTopicMasteryJson;
}

/**
 * 100% deterministic Classical Test Theory (CTT) & KKTP mastery engine (`ADR-005`, `FR-014`).
 * Zero AI/LLM calls. Safe against `N=0`, `N=1`, `N<15`, `P=0`, `P=1`, and zero-variance edge cases.
 */
export function computeExamCttAnalysis(input: CttAnalysisInput): CttAnalysisOutput {
  const orderedQuestions = [...input.questions].sort((a, b) => a.order_index - b.order_index);
  const attempts = [...input.submitted_attempts];
  const n = attempts.length;
  const k = orderedQuestions.length;
  const kktpThreshold = round2(input.kktp_threshold);

  const smallSampleWarning = n < SMALL_SAMPLE_THRESHOLD;
  const smallSampleWarningMessage = smallSampleWarning ? SMALL_SAMPLE_WARNING_MESSAGE : null;

  // Determine reliability method: KR-20 for pure dichotomous equal-weight MCQ, Cronbach's Alpha otherwise
  const isPureEqualWeightMcq =
    k > 0 &&
    orderedQuestions.every(
      (q) => q.question_type === "MCQ" && Math.abs(q.weight - orderedQuestions[0]!.weight) < 1e-9
    );
  const reliabilityMethod: ReliabilityMethod = isPureEqualWeightMcq ? "KR20" : "CRONBACH_ALPHA";

  // Build N x K item score matrix & raw total score vector T_s
  const scoreMatrix: number[][] = new Array(n);
  const binaryMatrix: number[][] = new Array(n);
  const totalScores = new Array<number>(n);

  for (let s = 0; s < n; s += 1) {
    const attempt = attempts[s]!;
    const scoreRow = new Array<number>(k);
    const binRow = new Array<number>(k);
    let total = 0;

    for (let i = 0; i < k; i += 1) {
      const q = orderedQuestions[i]!;
      const ans = attempt.answers_by_question_id.get(q.session_question_id);
      const rawEarned = ans?.score_awarded ?? 0;
      const earned = Math.max(0, Math.min(q.weight, rawEarned));
      scoreRow[i] = earned;
      binRow[i] = ans?.is_correct === true || (q.weight > 0 && earned >= q.weight - 1e-9) ? 1 : 0;
      total += earned;
    }

    scoreMatrix[s] = scoreRow;
    binaryMatrix[s] = binRow;
    totalScores[s] = total;
  }

  // Summary statistics over scored attempts (`final_score_100 !== null`)
  const scoredAttempts = attempts.filter(
    (a): a is CttAttemptInput & { final_score_100: number } =>
      a.final_score_100 !== null && Number.isFinite(a.final_score_100)
  );

  let meanScore: number | null = null;
  let highestScore: number | null = null;
  let lowestScore: number | null = null;
  let passRatePct: number | null = null;

  if (scoredAttempts.length > 0) {
    let scoreSum = 0;
    let maxVal = -Infinity;
    let minVal = Infinity;
    let tuntasCount = 0;

    for (const a of scoredAttempts) {
      const s = a.final_score_100;
      scoreSum += s;
      if (s > maxVal) maxVal = s;
      if (s < minVal) minVal = s;
      if (round2(s) >= kktpThreshold) {
        tuntasCount += 1;
      }
    }

    meanScore = round2(scoreSum / scoredAttempts.length);
    highestScore = round2(maxVal);
    lowestScore = round2(minVal);
    passRatePct = round2((tuntasCount / scoredAttempts.length) * 100);
  }

  // Reliability coefficient
  const reliabilityCoeff =
    reliabilityMethod === "KR20" ? computeKr20(binaryMatrix) : computeCronbachsAlpha(scoreMatrix);
  const reliabilityPredicate = classifyReliabilityPredicate(reliabilityCoeff);

  // Upper 27% and Lower 27% grouping for Discrimination Index D
  let hasZeroTotalVariance = n < 2;
  if (!hasZeroTotalVariance) {
    let minTotal = Infinity;
    let maxTotal = -Infinity;
    for (const t of totalScores) {
      if (t < minTotal) minTotal = t;
      if (t > maxTotal) maxTotal = t;
    }
    if (maxTotal - minTotal <= 1e-12) {
      hasZeroTotalVariance = true;
    }
  }

  let upperIndices: number[] = [];
  let lowerIndices: number[] = [];
  if (!hasZeroTotalVariance) {
    const sortedIndices = Array.from({ length: n }, (_, idx) => idx).sort((idxA, idxB) => {
      const diff = (totalScores[idxB] ?? 0) - (totalScores[idxA] ?? 0);
      if (Math.abs(diff) > 1e-12) {
        return diff;
      }
      return attempts[idxA]!.attempt_id.localeCompare(attempts[idxB]!.attempt_id);
    });

    const groupSize = Math.max(1, Math.min(Math.floor(n / 2), Math.round(0.27 * n)));
    upperIndices = sortedIndices.slice(0, groupSize);
    lowerIndices = sortedIndices.slice(n - groupSize);
  }

  // Per-item CTT metrics
  const itemsMetrics: ExamItemMetricJson[] = orderedQuestions.map((q, itemIdx) => {
    let totalItemEarned = 0;
    let unansweredCount = 0;

    for (let s = 0; s < n; s += 1) {
      totalItemEarned += scoreMatrix[s]?.[itemIdx] ?? 0;
      const ans = attempts[s]!.answers_by_question_id.get(q.session_question_id);
      if (!ans || (q.question_type === "MCQ" && !ans.selected_mcq_key)) {
        unansweredCount += 1;
      }
    }

    const difficultyP = n > 0 && q.weight > 0 ? round4(totalItemEarned / (n * q.weight)) : 0;
    const difficultyCategory = classifyDifficultyP(difficultyP);

    let upperCorrectRatio = 0;
    let lowerCorrectRatio = 0;
    let discriminationD = 0;

    if (
      !hasZeroTotalVariance &&
      q.weight > 0 &&
      upperIndices.length > 0 &&
      lowerIndices.length > 0
    ) {
      let upperEarned = 0;
      for (const sIdx of upperIndices) {
        upperEarned += scoreMatrix[sIdx]?.[itemIdx] ?? 0;
      }
      let lowerEarned = 0;
      for (const sIdx of lowerIndices) {
        lowerEarned += scoreMatrix[sIdx]?.[itemIdx] ?? 0;
      }
      upperCorrectRatio = round4(upperEarned / (upperIndices.length * q.weight));
      lowerCorrectRatio = round4(lowerEarned / (lowerIndices.length * q.weight));
      discriminationD = round4(upperCorrectRatio - lowerCorrectRatio);
    }

    const discriminationCategory = classifyDiscriminationD(discriminationD);

    let distractors: ItemDistractorMetricJson[] | null = null;
    let allDistractorsEffective: boolean | null = null;
    let ineffectiveDistractorKeys: McqOptionKey[] | null = null;

    if (q.question_type === "MCQ") {
      const keys = q.mcq_options && q.mcq_options.length > 0 ? q.mcq_options : DEFAULT_MCQ_KEYS;
      const counts = new Map<McqOptionKey, number>();
      for (const key of keys) {
        counts.set(key, 0);
      }

      let mcqUnanswered = 0;
      for (let s = 0; s < n; s += 1) {
        const ans = attempts[s]!.answers_by_question_id.get(q.session_question_id);
        const picked = ans?.selected_mcq_key ?? null;
        if (picked && counts.has(picked)) {
          counts.set(picked, (counts.get(picked) ?? 0) + 1);
        } else {
          mcqUnanswered += 1;
        }
      }
      unansweredCount = mcqUnanswered;

      const ineffective: McqOptionKey[] = [];
      distractors = keys.map((key) => {
        const count = counts.get(key) ?? 0;
        const rawPct = n > 0 ? (count / n) * 100 : 0;
        const isCorrect = q.mcq_correct_key === key;
        const isEffectiveDistractor = isCorrect
          ? null
          : n > 0 && rawPct + 1e-9 >= DISTRACTOR_EFFECTIVE_MIN_PCT;
        if (isEffectiveDistractor === false) {
          ineffective.push(key);
        }
        return {
          key,
          count,
          selection_pct: round2(rawPct),
          is_correct: isCorrect,
          is_effective_distractor: isEffectiveDistractor,
        };
      });

      ineffectiveDistractorKeys = ineffective;
      allDistractorsEffective = n > 0 ? ineffective.length === 0 : false;
    }

    const unansweredPct = n > 0 ? round2((unansweredCount / n) * 100) : 0;
    const { recommendation, reasons } = determineItemRecommendation({
      sampleSizeN: n,
      difficultyP,
      discriminationD,
      questionType: q.question_type,
      distractors,
    });

    return {
      session_question_id: q.session_question_id,
      source_question_id: q.source_question_id,
      order_index: q.order_index,
      question_type: q.question_type,
      topic_tag: q.topic_tag,
      weight: q.weight,
      difficulty_p: difficultyP,
      difficulty_category: difficultyCategory,
      discrimination_d: discriminationD,
      discrimination_category: discriminationCategory,
      upper_correct_ratio: upperCorrectRatio,
      lower_correct_ratio: lowerCorrectRatio,
      unanswered_count: unansweredCount,
      unanswered_pct: unansweredPct,
      distractors,
      all_distractors_effective: allDistractorsEffective,
      ineffective_distractor_keys: ineffectiveDistractorKeys,
      recommendation,
      recommendation_reasons: reasons,
    };
  });

  // Topic Mastery & KKTP Student Grouping
  const topicMetaMap = new Map<
    string,
    { question_count: number; total_weight: number; question_indices: number[] }
  >();
  orderedQuestions.forEach((q, idx) => {
    const existing = topicMetaMap.get(q.topic_tag);
    if (existing) {
      existing.question_count += 1;
      existing.total_weight += q.weight;
      existing.question_indices.push(idx);
    } else {
      topicMetaMap.set(q.topic_tag, {
        question_count: 1,
        total_weight: q.weight,
        question_indices: [idx],
      });
    }
  });

  const tuntasStudents: StudentKktpRecordJson[] = [];
  const remedialStudents: StudentKktpRecordJson[] = [];
  const pendingEssayStudents: PendingEssayStudentJson[] = [];

  const topicStatsAccum = new Map<
    string,
    { pctSum: number; masteredCount: number; remedialCount: number }
  >();
  for (const topicTag of topicMetaMap.keys()) {
    topicStatsAccum.set(topicTag, { pctSum: 0, masteredCount: 0, remedialCount: 0 });
  }

  for (const attempt of attempts) {
    if (attempt.final_score_100 === null) {
      pendingEssayStudents.push({
        student_id: attempt.student_id,
        attempt_id: attempt.attempt_id,
        auto_score: round2(attempt.auto_score),
      });
      continue;
    }

    const masteredTopics: string[] = [];
    const unmasteredTopics: string[] = [];

    for (const [topicTag, meta] of topicMetaMap.entries()) {
      let earnedInTopic = 0;
      let maxInTopic = 0;

      for (const qIdx of meta.question_indices) {
        const q = orderedQuestions[qIdx]!;
        maxInTopic += q.weight;
        const ans = attempt.answers_by_question_id.get(q.session_question_id);
        earnedInTopic += Math.max(0, Math.min(q.weight, ans?.score_awarded ?? 0));
      }

      const topicPct = maxInTopic > 0 ? round2((earnedInTopic / maxInTopic) * 100) : 100;
      const accum = topicStatsAccum.get(topicTag)!;
      accum.pctSum += topicPct;

      if (topicPct >= kktpThreshold) {
        masteredTopics.push(topicTag);
        accum.masteredCount += 1;
      } else {
        unmasteredTopics.push(topicTag);
        accum.remedialCount += 1;
      }
    }

    const record: StudentKktpRecordJson = {
      student_id: attempt.student_id,
      attempt_id: attempt.attempt_id,
      final_score_100: round2(attempt.final_score_100),
      mastered_topics: masteredTopics,
      unmastered_topics: unmasteredTopics,
    };

    if (round2(attempt.final_score_100) >= kktpThreshold) {
      tuntasStudents.push(record);
    } else {
      remedialStudents.push(record);
    }
  }

  const topics: TopicMasteryItemJson[] = Array.from(topicMetaMap.entries()).map(
    ([topicTag, meta]) => {
      const accum = topicStatsAccum.get(topicTag)!;
      const scoredCount = scoredAttempts.length;
      return {
        topic_tag: topicTag,
        question_count: meta.question_count,
        total_weight: round2(meta.total_weight),
        avg_mastery_pct: scoredCount > 0 ? round2(accum.pctSum / scoredCount) : null,
        mastered_student_count: accum.masteredCount,
        remedial_student_count: accum.remedialCount,
      };
    }
  );

  return {
    sample_size_n: n,
    small_sample_warning: smallSampleWarning,
    small_sample_warning_message: smallSampleWarningMessage,
    mean_score: meanScore,
    highest_score: highestScore,
    lowest_score: lowestScore,
    pass_rate_pct: passRatePct,
    reliability_coeff: reliabilityCoeff,
    reliability_method: reliabilityMethod,
    reliability_predicate: reliabilityPredicate,
    items_metrics: itemsMetrics,
    topic_mastery: {
      kktp_threshold: kktpThreshold,
      topics,
      tuntas_students: tuntasStudents,
      remedial_students: remedialStudents,
      pending_essay_students: pendingEssayStudents,
    },
  };
}

export interface ManualEssayScoreResult {
  autoScore: number;
  manualEssayScore: number;
  finalScore100: number | null;
  essayReviewStatus: EssayReviewStatus;
  scoredEssayCount: number;
  totalEssayCount: number;
}

/**
 * Deterministically recalculates attempt manual essay sum, final score (0-100 scale),
 * and `essay_review_status` (`NOT_REQUIRED` | `PENDING` | `COMPLETED`) (`FR-014`).
 */
export function recalculateAttemptScoresWithEssays(params: {
  questions: ReadonlyArray<{ id: string; question_type: QuestionType; weight: number }>;
  autoScore: number;
  essayScoresByQuestionId: ReadonlyMap<string, number | null>;
}): ManualEssayScoreResult {
  let totalWeight = 0;
  let totalEssayCount = 0;
  let scoredEssayCount = 0;
  let manualEssaySum = 0;

  for (const q of params.questions) {
    totalWeight += q.weight;
    if (q.question_type !== "ESSAY") {
      continue;
    }
    totalEssayCount += 1;
    const score = params.essayScoresByQuestionId.get(q.id);
    if (score !== null && score !== undefined && Number.isFinite(score)) {
      scoredEssayCount += 1;
      manualEssaySum += Math.max(0, Math.min(q.weight, score));
    }
  }

  const roundedAutoScore = round2(params.autoScore);
  const roundedManualEssayScore = round2(manualEssaySum);

  if (totalEssayCount === 0) {
    return {
      autoScore: roundedAutoScore,
      manualEssayScore: 0,
      finalScore100: totalWeight > 0 ? round2((roundedAutoScore / totalWeight) * 100) : 0,
      essayReviewStatus: "NOT_REQUIRED",
      scoredEssayCount: 0,
      totalEssayCount: 0,
    };
  }

  const allEssaysScored = scoredEssayCount === totalEssayCount;
  const essayReviewStatus: EssayReviewStatus = allEssaysScored ? "COMPLETED" : "PENDING";
  const finalScore100 =
    allEssaysScored && totalWeight > 0
      ? round2(((roundedAutoScore + roundedManualEssayScore) / totalWeight) * 100)
      : null;

  return {
    autoScore: roundedAutoScore,
    manualEssayScore: roundedManualEssayScore,
    finalScore100,
    essayReviewStatus,
    scoredEssayCount,
    totalEssayCount,
  };
}
