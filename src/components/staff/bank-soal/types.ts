import type {
  CurriculumPhase,
  DifficultyLabel,
  QuestionAnswerKeyJson,
  QuestionOptionsJson,
  QuestionSource,
  QuestionType,
  VisibilityScope,
} from "@/db/schema/types";
import { ApiClientError, type ApiErrorDetailItem } from "../providers";

export interface SubjectOption {
  id: string;
  code: string;
  name: string;
  default_kktp: string;
}

export interface QuestionBankItem {
  id: string;
  author_id: string;
  author_name: string;
  subject_id: string;
  subject_name: string;
  subject_code: string;
  title: string;
  grade_phase: CurriculumPhase;
  visibility: VisibilityScope;
  question_count: number;
  can_edit: boolean;
  created_at: string;
  updated_at: string;
  topic_tags?: string[];
}

export interface QuestionItem {
  id: string;
  bank_id: string;
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  weight: number;
  stem_html: string;
  media_path: string | null;
  media_signed_url: string | null;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
  source: QuestionSource;
  created_at: string;
  updated_at: string;
}

export interface PaginationMeta {
  next_cursor: string | null;
  limit: number;
  total: number;
}

export interface QuestionListResponse {
  questions: QuestionItem[];
  available_topics: string[];
}

export interface PreviewValidQuestionItem {
  item_number: number;
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  weight: number;
  stem_html: string;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
  source: "IMPORT_EXCEL" | "IMPORT_WORD";
}

export interface PreviewInvalidQuestionItem {
  item_number: number;
  question_type_raw: string;
  topic_tag: string;
  stem_preview: string;
  reasons: string[];
}

export interface QuestionImportPreviewResponse {
  file_format: "xlsx" | "docx";
  source: "IMPORT_EXCEL" | "IMPORT_WORD";
  ai_units_consumed: 0;
  total_items: number;
  valid_count: number;
  invalid_count: number;
  valid_items: PreviewValidQuestionItem[];
  invalid_items: PreviewInvalidQuestionItem[];
}

export interface QuestionImportCommitResponse {
  inserted_count: number;
  ai_units_consumed: 0;
  questions: QuestionItem[];
}

export interface GenerateAiQuestionsResponse {
  deduplicated: boolean;
  ledger_id: string;
  remaining_ai_units: number;
  ai_units_consumed: number;
  pii_scrubbed_count: number;
  detected_pii_types: string[];
  inserted_count: number;
  questions: QuestionItem[];
}

export interface QuestionMediaUploadResponse {
  question_id: string;
  media_path: string;
  signed_url: string;
  expires_in_seconds: number;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  MCQ: "Pilihan Ganda",
  SHORT_ANSWER: "Isian Singkat",
  MATCHING: "Menjodohkan",
  ESSAY: "Esai",
};

export const DIFFICULTY_LABELS_ID: Record<DifficultyLabel, string> = {
  EASY: "Mudah",
  MEDIUM: "Sedang",
  HARD: "Sulit",
};

export const QUESTION_SOURCE_LABELS: Record<QuestionSource, string> = {
  MANUAL: "Manual",
  IMPORT_EXCEL: "Impor Excel",
  IMPORT_WORD: "Impor Word",
  AI_DRAFT: "Draft AI",
};

export const VISIBILITY_LABELS: Record<VisibilityScope, string> = {
  PRIVATE: "Pribadi (Saya)",
  SHARED_LIBRARY: "Pustaka Bersama Sekolah",
};

export const PHASE_LABELS: Record<CurriculumPhase, string> = {
  A: "Fase A (SD 1–2)",
  B: "Fase B (SD 3–4)",
  C: "Fase C (SD 5–6)",
  D: "Fase D (SMP 7–9)",
  E: "Fase E (SMA/SMK 10)",
  F: "Fase F (SMA/SMK 11–12)",
};

/**
 * Strips HTML tags and decodes common entities into safe plain text for previews and inputs.
 * Avoids raw HTML injection in React UI previews.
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

interface EnvelopeWithMeta<T> {
  ok: boolean;
  request_id?: string;
  data?: T;
  meta?: {
    server_time_utc?: string;
    pagination?: PaginationMeta;
  };
  error?: {
    code: string;
    message: string;
    details?: ApiErrorDetailItem[];
  };
}

/**
 * Fetches JSON from `/api/v1/*` and returns both `data` and optional `meta.pagination`.
 */
export async function fetchApiEnvelope<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ data: T; pagination?: PaginationMeta }> {
  const response = await fetch(input, {
    credentials: "include",
    ...init,
  });

  let parsed: EnvelopeWithMeta<T> | null = null;
  try {
    parsed = (await response.json()) as EnvelopeWithMeta<T>;
  } catch {
    if (!response.ok) {
      throw new ApiClientError(
        "INTERNAL_ERROR",
        "Gagal memproses respons server.",
        response.status
      );
    }
    throw new ApiClientError("INTERNAL_ERROR", "Format respons server tidak valid.", 500);
  }

  if (!response.ok || !parsed?.ok || parsed.data === undefined) {
    throw new ApiClientError(
      parsed?.error?.code ?? "INTERNAL_ERROR",
      parsed?.error?.message ?? "Terjadi kesalahan saat menghubungi server.",
      response.status,
      parsed?.error?.details
    );
  }

  return {
    data: parsed.data,
    pagination: parsed.meta?.pagination,
  };
}
