import type {
  EssayReviewStatus,
  ExamAttemptStatus,
  ExamItemMetricJson,
  ExamSessionStatus,
  ExamSubmissionReason,
  ItemDifficultyCategory,
  ItemDiscriminationCategory,
  ItemRecommendation,
  PendingEssayStudentJson,
  QuestionType,
  ReliabilityMethod,
  ReliabilityPredicate,
  StudentKktpRecordJson,
  TopicMasteryItemJson,
} from "@/db/schema/types";
import { ApiClientError } from "../providers";

export type StudentResultKktpStatus = "TUNTAS" | "REMEDIAL" | "PENDING_ESSAY" | "NOT_SUBMITTED";

export interface ExamSessionSummaryOption {
  id: string;
  title: string;
  room_label: string | null;
  classroom_name: string | null;
  subject_name: string | null;
  session_code: string;
  status: ExamSessionStatus;
  kktp_threshold: number;
  question_count: number;
}

export interface ExamSessionListApiResponse {
  exam_sessions: ExamSessionSummaryOption[];
}

export interface StudentResultRow {
  student_id: string;
  full_name: string;
  student_number: string | null;
  attempt_id: string | null;
  status: ExamAttemptStatus;
  submitted_at: string | null;
  submission_reason: ExamSubmissionReason | null;
  auto_score: number | null;
  manual_essay_score: number | null;
  final_score_100: number | null;
  essay_review_status: EssayReviewStatus;
  kktp_status: StudentResultKktpStatus;
  strike_count: number;
  total_away_seconds: number;
}

export interface ExamSessionResultsResponse {
  exam_session: {
    id: string;
    title: string;
    room_label: string | null;
    classroom_id: string;
    classroom_name: string;
    subject_id: string;
    subject_name: string;
    kktp_threshold: number;
    status: ExamSessionStatus;
    total_weight: number;
    question_count: number;
  };
  summary: {
    total_students: number;
    submitted_count: number;
    absent_count: number;
    in_progress_count: number;
    locked_count: number;
    not_started_count: number;
    pending_essay_count: number;
    scored_count: number;
    tuntas_count: number;
    remedial_count: number;
    mean_score: number | null;
    highest_score: number | null;
    lowest_score: number | null;
    pass_rate_pct: number | null;
  };
  results: StudentResultRow[];
}

export interface HydratedKktpStudent extends StudentKktpRecordJson {
  full_name: string;
  student_number: string | null;
}

export interface HydratedPendingEssayStudent extends PendingEssayStudentJson {
  full_name: string;
  student_number: string | null;
}

export interface ExamAnalysisPayload {
  id: string;
  exam_session_id: string;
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
  topic_mastery: {
    kktp_threshold: number;
    topics: TopicMasteryItemJson[];
    tuntas_students: HydratedKktpStudent[];
    remedial_students: HydratedKktpStudent[];
    pending_essay_students: HydratedPendingEssayStudent[];
  };
  computed_at: string;
}

export interface ExamSessionAnalysisResponse {
  exam_session: {
    id: string;
    title: string;
    room_label: string | null;
    classroom_id: string;
    classroom_name: string;
    subject_id: string;
    subject_name: string;
    kktp_threshold: number;
  };
  analysis: ExamAnalysisPayload;
}

export interface EssayQuestionItem {
  session_question_id: string;
  order_index: number;
  topic_tag: string;
  stem_html: string;
  weight: number;
  max_words: number | null;
  rubric_text: string | null;
  sample_answer: string | null;
  student_answer_text: string;
  score_awarded: number | null;
  is_answered: boolean;
}

export interface AttemptEssaysResponse {
  exam_session_id: string;
  kktp_threshold: number;
  attempt: {
    attempt_id: string;
    student_id: string;
    student_name: string;
    student_number: string | null;
    status: ExamAttemptStatus;
    submitted_at: string | null;
    auto_score: number | null;
    manual_essay_score: number | null;
    final_score_100: number | null;
    essay_review_status: EssayReviewStatus;
  };
  essays: EssayQuestionItem[];
}

export interface GradeAttemptEssaysResponse {
  attempt: {
    attempt_id: string;
    student_id: string;
    auto_score: number;
    manual_essay_score: number;
    final_score_100: number | null;
    essay_review_status: EssayReviewStatus;
    scored_essay_count: number;
    total_essay_count: number;
    kktp_status: StudentResultKktpStatus;
  };
  analysis: ExamAnalysisPayload;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  MCQ: "Pilihan Ganda",
  SHORT_ANSWER: "Isian Singkat",
  MATCHING: "Menjodohkan",
  ESSAY: "Esai",
};

export const DIFFICULTY_LABELS: Record<ItemDifficultyCategory, string> = {
  SUKAR: "Sukar",
  SEDANG: "Sedang",
  MUDAH: "Mudah",
};

export const RECOMMENDATION_LABELS: Record<ItemRecommendation, string> = {
  REUSE: "Pakai Lagi",
  FIX: "Perbaiki",
  REPLACE: "Ganti",
};

export const RELIABILITY_METHOD_LABELS: Record<ReliabilityMethod, string> = {
  KR20: "KR-20",
  CRONBACH_ALPHA: "Cronbach's Alpha",
};

export function getDiscriminationLabel(
  category: ItemDiscriminationCategory,
  valueD: number
): string {
  if (category === "BAIK") return "Baik";
  if (category === "CUKUP") return "Cukup";
  return valueD < 0.1 ? "Buruk" : "Revisi";
}

export function formatDecimalId(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatScoreCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Strips HTML tags and decodes common entities into safe plain text without raw HTML injection.
 */
export function stripHtmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function downloadAnalysisExport(
  sessionId: string,
  format: "pdf" | "xlsx",
  fallbackTitle: string
): Promise<void> {
  const response = await fetch(
    `/api/v1/exam-sessions/${sessionId}/analysis/export?format=${format}`,
    {
      method: "GET",
      credentials: "include",
    }
  );

  if (!response.ok) {
    let message = `Gagal mengekspor laporan analisis ke format ${format.toUpperCase()}.`;
    let code = "EXPORT_FAILED";
    try {
      const errJson = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (errJson?.error?.message) message = errJson.error.message;
      if (errJson?.error?.code) code = errJson.error.code;
    } catch {
      // Non-JSON error body
    }
    throw new ApiClientError(code, message, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const matchUtf = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const matchPlain = disposition.match(/filename="?([^";]+)"?/i);
  const safeBase =
    fallbackTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "") || "analisis-ctt";
  const resolvedName = matchUtf?.[1]
    ? decodeURIComponent(matchUtf[1])
    : (matchPlain?.[1] ?? `${safeBase}.${format}`);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = resolvedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
