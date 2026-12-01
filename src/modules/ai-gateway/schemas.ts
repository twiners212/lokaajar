import { z } from "zod";
import {
  CURRICULUM_PHASES,
  DIFFICULTY_LABELS,
  MCQ_OPTION_KEYS,
  QUESTION_TYPES,
  type DifficultyLabel,
  type QuestionAnswerKeyJson,
  type QuestionOptionsJson,
  type QuestionType,
} from "../../db/schema/types";
import type { ApiErrorCode, ApiErrorDetail } from "../../lib/api-response";

export class AiGatewayError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: ApiErrorDetail[];

  constructor(code: ApiErrorCode, message: string, status: number, details?: ApiErrorDetail[]) {
    super(message);
    this.name = "AiGatewayError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const FORBIDDEN_PII_KEYS = new Set([
  "student",
  "student_id",
  "student_ids",
  "student_name",
  "student_names",
  "full_name",
  "student_number",
  "nis",
  "nisn",
  "nik",
  "email",
  "emails",
  "phone",
  "phone_number",
  "score",
  "scores",
  "grade",
  "grades",
  "attempt_id",
  "answer_payload",
]);

function normalizeKeyForPiiCheck(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
}

/**
 * Rejects any incoming payload that includes forbidden personal/academic field names
 * before strict schema allowlisting.
 */
export function assertNoPiiKeys(rawInput: unknown, pathPrefix = ""): void {
  if (rawInput === null || rawInput === undefined || typeof rawInput !== "object") {
    return;
  }

  if (Array.isArray(rawInput)) {
    rawInput.forEach((item, index) => {
      assertNoPiiKeys(item, `${pathPrefix}[${index}]`);
    });
    return;
  }

  for (const [key, value] of Object.entries(rawInput as Record<string, unknown>)) {
    const normalized = normalizeKeyForPiiCheck(key);
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (
      FORBIDDEN_PII_KEYS.has(normalized) ||
      normalized.startsWith("student_") ||
      normalized.endsWith("_student") ||
      normalized.endsWith("_students") ||
      normalized === ["stud", "ents"].join("")
    ) {
      throw new AiGatewayError(
        "VALIDATION_ERROR",
        `Field "${fullPath}" dilarang pada modul AI Gateway karena kebijakan privasi nol PII.`,
        400,
        [{ field: fullPath, issue: "Field pribadi peserta didik tidak diperbolehkan." }]
      );
    }
    assertNoPiiKeys(value, fullPath);
  }
}

export const CURRICULUM_DOC_TYPES = [
  "PROTA",
  "PROMES",
  "ATP",
  "RPM",
  "MODUL_AJAR",
  "LKPD",
] as const;

export const curriculumDocAiInputSchema = z
  .object({
    doc_type: z.enum(CURRICULUM_DOC_TYPES),
    subject_name: z.string().trim().min(1).max(120),
    phase: z.enum(CURRICULUM_PHASES),
    cp_text: z.string().trim().min(1).max(4000),
    topic: z.string().trim().min(1).max(200),
    effective_weeks: z.number().int().min(1).max(52),
    jp_per_week: z.number().int().min(1).max(20),
    pedagogy_model: z.string().trim().min(1).max(120).optional(),
    facility_context: z.string().trim().max(500).optional(),
  })
  .strict();

export type CurriculumDocAiInput = z.infer<typeof curriculumDocAiInputSchema>;

export const questionGenAiInputSchema = z
  .object({
    subject_name: z.string().trim().min(1, "Nama mata pelajaran wajib diisi.").max(120),
    grade_phase: z.enum(CURRICULUM_PHASES),
    topic: z.string().trim().min(1, "Topik materi wajib diisi.").max(200),
    cp_text: z.string().trim().max(4000).optional(),
    question_count: z.number().int().min(1).max(20),
    question_types: z.array(z.enum(QUESTION_TYPES)).min(1).max(4),
    difficulty_label: z.enum(DIFFICULTY_LABELS).default("MEDIUM"),
    teacher_notes: z.string().trim().max(1500).optional(),
  })
  .strict();

export type QuestionGenAiInput = z.infer<typeof questionGenAiInputSchema>;

export const aiRawQuestionSchema = z.object({
  question_type: z.enum(QUESTION_TYPES),
  topic_tag: z.string().trim().min(1).max(120),
  difficulty_label: z.enum(DIFFICULTY_LABELS),
  stem_text: z.string().trim().min(5).max(4000),
  options: z
    .array(
      z.object({
        key: z.enum(MCQ_OPTION_KEYS),
        text: z.string().trim().min(1).max(1000),
      })
    )
    .optional(),
  correct_key: z.enum(MCQ_OPTION_KEYS).optional(),
  accepted_answers: z.array(z.string().trim().min(1).max(300)).optional(),
  case_sensitive: z.boolean().optional(),
  matching_pairs: z
    .array(
      z.object({
        premise: z.string().trim().min(1).max(500),
        response: z.string().trim().min(1).max(500),
      })
    )
    .optional(),
  rubric_text: z.string().trim().max(2000).optional(),
  sample_answer: z.string().trim().max(2000).optional(),
});

export const aiGeneratedQuestionsOutputSchema = z.object({
  questions: z.array(aiRawQuestionSchema).min(1).max(20),
});

export type AiRawQuestion = z.infer<typeof aiRawQuestionSchema>;
export type AiGeneratedQuestionsOutput = z.infer<typeof aiGeneratedQuestionsOutputSchema>;

export interface NormalizedAiQuestionDraft {
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  weight: string;
  stem_html: string;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
  source: "AI_DRAFT";
}
