import { z } from "zod";
import type { LokaAjarDbExecutor } from "../../db";
import {
  MCQ_OPTION_KEYS,
  type CurriculumContentJson,
  type McqOptionItem,
  type McqOptionKey,
  type MatchingPairItem,
} from "../../db/schema/types";
import { getEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import {
  aiGeneratedCurriculumDocOutputSchema,
  buildCurriculumDocPrompts,
  curriculumDocGenInputSchema,
  normalizeAiCurriculumContent,
} from "./curriculum-doc";
import { scrubAllowlistedPayload, type PiiEntityType } from "./pii-scrubber";
import { createVercelAiProvider, type AiProviderAdapter } from "./provider";
import { refundAiQuota, reserveAiQuota, type AiConsumptionReason } from "./quota-ledger";
import {
  AiGatewayError,
  aiGeneratedQuestionsOutputSchema,
  assertNoPiiKeys,
  curriculumDocAiInputSchema,
  questionGenAiInputSchema,
  type AiRawQuestion,
  type NormalizedAiQuestionDraft,
  type QuestionGenAiInput,
} from "./schemas";

export * from "./schemas";
export * from "./pii-scrubber";
export * from "./quota-ledger";
export * from "./provider";
export * from "./curriculum-doc";

export interface ExecuteAiOperationParams<
  TInputSchema extends z.ZodTypeAny,
  TOutputSchema extends z.ZodTypeAny,
> {
  tenantId: string;
  userId: string;
  reason: AiConsumptionReason;
  referenceId?: string | null;
  idempotencyKey?: string | null;
  rawInput: unknown;
  inputSchema: TInputSchema;
  outputSchema: TOutputSchema;
  schemaName: string;
  schemaDescription: string;
  buildPrompt: (scrubbedInput: z.infer<TInputSchema>) => {
    system: string;
    prompt: string;
  };
  adapter?: AiProviderAdapter;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  db?: LokaAjarDbExecutor;
}

export interface ExecuteAiOperationResult<TData> {
  deduplicated: boolean;
  ledgerId: string;
  remainingAiUnits: number;
  piiScrubbedCount: number;
  detectedPiiTypes: PiiEntityType[];
  data: TData | null;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapParagraphHtml(text: string): string {
  const escaped = escapeHtmlText(text.trim());
  return `<p>${escaped}</p>`;
}

function normalizeRawAiQuestion(
  raw: AiRawQuestion,
  fallbackTopic: string
): NormalizedAiQuestionDraft {
  const topicTag = raw.topic_tag.trim() || fallbackTopic;
  const stemHtml = wrapParagraphHtml(raw.stem_text);

  switch (raw.question_type) {
    case "MCQ": {
      const providedOptions = (raw.options ?? []).slice(0, 5);
      const normalizedOptions: McqOptionItem[] = providedOptions.map((opt, idx) => ({
        key: MCQ_OPTION_KEYS[idx] ?? opt.key,
        label_html: wrapParagraphHtml(opt.text),
      }));

      if (normalizedOptions.length < 4) {
        throw new Error("Soal Pilihan Ganda hasil AI harus memiliki minimal 4 opsi.");
      }

      const validKeys = new Set<McqOptionKey>(normalizedOptions.map((o) => o.key));
      const requestedKey = raw.correct_key ?? "A";
      const correctKey: McqOptionKey = validKeys.has(requestedKey)
        ? requestedKey
        : (normalizedOptions[0]?.key ?? "A");

      return {
        question_type: "MCQ",
        topic_tag: topicTag,
        difficulty_label: raw.difficulty_label,
        weight: "1.00",
        stem_html: stemHtml,
        options_json: {
          type: "MCQ",
          options: normalizedOptions,
        },
        answer_key_json: {
          type: "MCQ",
          correct_key: correctKey,
        },
        rubric_text: null,
        source: "AI_DRAFT",
      };
    }

    case "SHORT_ANSWER": {
      const accepted = (raw.accepted_answers ?? [])
        .map((ans) => ans.trim())
        .filter((ans) => ans.length > 0);
      if (accepted.length === 0) {
        throw new Error("Soal Isian Singkat hasil AI harus memiliki minimal 1 kunci jawaban.");
      }
      const caseSensitive = raw.case_sensitive ?? false;

      return {
        question_type: "SHORT_ANSWER",
        topic_tag: topicTag,
        difficulty_label: raw.difficulty_label,
        weight: "1.00",
        stem_html: stemHtml,
        options_json: {
          type: "SHORT_ANSWER",
          case_sensitive: caseSensitive,
        },
        answer_key_json: {
          type: "SHORT_ANSWER",
          accepted_answers: accepted,
          case_sensitive: caseSensitive,
        },
        rubric_text: null,
        source: "AI_DRAFT",
      };
    }

    case "MATCHING": {
      const rawPairs = raw.matching_pairs ?? [];
      if (rawPairs.length < 2) {
        throw new Error("Soal Menjodohkan hasil AI harus memiliki minimal 2 pasangan.");
      }
      const pairs: MatchingPairItem[] = rawPairs.map((pair, idx) => ({
        pair_id: `p${idx + 1}`,
        premise_html: wrapParagraphHtml(pair.premise),
        response_html: wrapParagraphHtml(pair.response),
      }));

      return {
        question_type: "MATCHING",
        topic_tag: topicTag,
        difficulty_label: raw.difficulty_label,
        weight: "1.00",
        stem_html: stemHtml,
        options_json: {
          type: "MATCHING",
          pairs,
        },
        answer_key_json: {
          type: "MATCHING",
          correct_pairs: pairs,
        },
        rubric_text: null,
        source: "AI_DRAFT",
      };
    }

    case "ESSAY": {
      const rubric =
        raw.rubric_text?.trim() ||
        "Nilai ketepatan konsep, kelengkapan argumen, dan kejelasan uraian jawaban.";

      return {
        question_type: "ESSAY",
        topic_tag: topicTag,
        difficulty_label: raw.difficulty_label,
        weight: "2.00",
        stem_html: stemHtml,
        options_json: {
          type: "ESSAY",
          max_words: null,
        },
        answer_key_json: {
          type: "ESSAY",
          sample_answer: raw.sample_answer?.trim() || null,
        },
        rubric_text: rubric,
        source: "AI_DRAFT",
      };
    }
  }
}

/**
 * Validates strict curriculum allowlist, scrubs PII, reserves `-1` AI unit atomically,
 * invokes the provider-agnostic AI adapter with timeout, and triggers `+1 ROLLBACK_FAILURE`
 * compensating refund if the provider fails or times out.
 */
export async function executeAiOperationWithQuota<
  TInputSchema extends z.ZodTypeAny,
  TOutputSchema extends z.ZodTypeAny,
>(
  params: ExecuteAiOperationParams<TInputSchema, TOutputSchema>
): Promise<ExecuteAiOperationResult<z.infer<TOutputSchema>>> {
  assertNoPiiKeys(params.rawInput);

  const parsedInput = params.inputSchema.safeParse(params.rawInput);
  if (!parsedInput.success) {
    throw new AiGatewayError("VALIDATION_ERROR", "Input kurikulum AI tidak valid.", 400, [
      ...parsedInput.error.issues.map((issue) => ({
        ...(issue.path.length > 0 ? { field: issue.path.join(".") } : {}),
        issue: issue.message,
      })),
    ]);
  }

  const scrubResult = scrubAllowlistedPayload(parsedInput.data as Record<string, unknown>);
  const scrubbedInput = scrubResult.scrubbed as z.infer<TInputSchema>;

  const reservation = await reserveAiQuota({
    tenantId: params.tenantId,
    userId: params.userId,
    reason: params.reason,
    referenceId: params.referenceId ?? null,
    idempotencyKey: params.idempotencyKey ?? null,
    db: params.db,
  });

  if (reservation.deduplicated) {
    return {
      deduplicated: true,
      ledgerId: reservation.ledgerId,
      remainingAiUnits: reservation.balanceAfter,
      piiScrubbedCount: scrubResult.totalScrubbed,
      detectedPiiTypes: scrubResult.detectedTypes,
      data: null,
    };
  }

  const adapter = params.adapter ?? createVercelAiProvider();
  const timeoutMs = params.timeoutMs ?? getEnv().AI_TIMEOUT_MS;
  const { system, prompt } = params.buildPrompt(scrubbedInput);

  try {
    const generated = await adapter.generateStructured({
      schema: params.outputSchema,
      schemaName: params.schemaName,
      schemaDescription: params.schemaDescription,
      system,
      prompt,
      timeoutMs,
      abortSignal: params.abortSignal,
    });

    return {
      deduplicated: false,
      ledgerId: reservation.ledgerId,
      remainingAiUnits: reservation.balanceAfter,
      piiScrubbedCount: scrubResult.totalScrubbed,
      detectedPiiTypes: scrubResult.detectedTypes,
      data: generated,
    };
  } catch (error) {
    logger.warn({
      module: "ai-gateway",
      event: "ai_provider_failed_triggering_refund",
      tenant_id: params.tenantId,
      status_code: 502,
      metadata: {
        reason: params.reason,
        ledger_id: reservation.ledgerId,
        provider: adapter.providerName,
      },
      error,
    });

    try {
      await refundAiQuota({
        tenantId: params.tenantId,
        userId: params.userId,
        reservationLedgerId: reservation.ledgerId,
        db: params.db,
      });
    } catch (refundError) {
      logger.error({
        module: "ai-gateway",
        event: "ai_quota_refund_failed",
        tenant_id: params.tenantId,
        status_code: 500,
        metadata: {
          ledger_id: reservation.ledgerId,
        },
        error: refundError,
      });
      throw new AiGatewayError(
        "INTERNAL_ERROR",
        "Penyedia AI gagal dan pengembalian kuota memerlukan pemeriksaan sistem.",
        500
      );
    }

    throw new AiGatewayError(
      "AI_PROVIDER_ERROR_REFUNDED",
      "Penyedia AI gagal merespons atau melebihi batas waktu. 1 unit AI telah dikembalikan otomatis.",
      502
    );
  }
}

export interface GenerateQuestionsWithAiParams {
  tenantId: string;
  userId: string;
  bankId: string;
  input: unknown;
  idempotencyKey?: string | null;
  adapter?: AiProviderAdapter;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  db?: LokaAjarDbExecutor;
}

export interface GenerateQuestionsWithAiResult {
  deduplicated: boolean;
  ledgerId: string;
  remainingAiUnits: number;
  piiScrubbedCount: number;
  detectedPiiTypes: PiiEntityType[];
  questions: NormalizedAiQuestionDraft[];
}

function buildQuestionGenerationPrompts(input: QuestionGenAiInput): {
  system: string;
  prompt: string;
} {
  const system = [
    "Anda adalah asisten penyusun soal evaluasi pendidikan Indonesia sesuai Kurikulum Merdeka (Permendikdasmen 13/2025).",
    "Hasilkan butir soal yang akurat secara pedagogis, jelas, berbahasa Indonesia baku, dan bebas dari data pribadi.",
    "Aturan format per tipe:",
    "- MCQ: sertakan 4 atau 5 opsi (A, B, C, D, opsional E) dan tentukan correct_key.",
    "- SHORT_ANSWER: sertakan accepted_answers minimal 1 variasi jawaban benar dan case_sensitive (boolean).",
    "- MATCHING: sertakan matching_pairs minimal 2 pasangan premise dan response 1-ke-1.",
    "- ESSAY: sertakan rubric_text pedoman penskoran yang jelas dan opsional sample_answer.",
  ].join("\n");

  const lines = [
    `Mata Pelajaran: ${input.subject_name}`,
    `Fase Kurikulum: Fase ${input.grade_phase}`,
    `Topik / Materi: ${input.topic}`,
    `Jumlah Soal: ${input.question_count}`,
    `Tipe Soal Diizinkan: ${input.question_types.join(", ")}`,
    `Tingkat Kesulitan Target: ${input.difficulty_label}`,
    ...(input.cp_text ? [`Capaian Pembelajaran (CP): ${input.cp_text}`] : []),
    ...(input.teacher_notes ? [`Catatan Tambahan Guru: ${input.teacher_notes}`] : []),
  ];

  return {
    system,
    prompt: lines.join("\n"),
  };
}

/**
 * Generates up to 20 AI draft questions (`source: "AI_DRAFT"`) for a Question Bank,
 * enforcing strict curriculum allowlisting, PII scrubbing, and atomic `-1` / `+1` quota ledgering.
 */
export async function generateQuestionsWithAi(
  params: GenerateQuestionsWithAiParams
): Promise<GenerateQuestionsWithAiResult> {
  let fallbackTopic = "Materi";
  let requestedCount = 5;

  const preParse = questionGenAiInputSchema.safeParse(params.input);
  if (preParse.success) {
    fallbackTopic = preParse.data.topic;
    requestedCount = preParse.data.question_count;
  }

  const execution = await executeAiOperationWithQuota({
    tenantId: params.tenantId,
    userId: params.userId,
    reason: "QUESTION_GEN",
    referenceId: params.bankId,
    idempotencyKey: params.idempotencyKey ?? null,
    rawInput: params.input,
    inputSchema: questionGenAiInputSchema,
    outputSchema: aiGeneratedQuestionsOutputSchema,
    schemaName: "LokaAjarQuestionBankDrafts",
    schemaDescription: "Daftar draf butir soal terstruktur untuk Bank Soal LokaAjar.",
    buildPrompt: buildQuestionGenerationPrompts,
    adapter: params.adapter,
    timeoutMs: params.timeoutMs,
    abortSignal: params.abortSignal,
    db: params.db,
  });

  if (execution.deduplicated || !execution.data) {
    return {
      deduplicated: execution.deduplicated,
      ledgerId: execution.ledgerId,
      remainingAiUnits: execution.remainingAiUnits,
      piiScrubbedCount: execution.piiScrubbedCount,
      detectedPiiTypes: execution.detectedPiiTypes,
      questions: [],
    };
  }

  try {
    const normalizedQuestions = execution.data.questions
      .slice(0, requestedCount)
      .map((item) => normalizeRawAiQuestion(item, fallbackTopic));

    if (normalizedQuestions.length === 0) {
      throw new Error("Keluaran AI tidak menghasilkan butir soal yang valid.");
    }

    return {
      deduplicated: false,
      ledgerId: execution.ledgerId,
      remainingAiUnits: execution.remainingAiUnits,
      piiScrubbedCount: execution.piiScrubbedCount,
      detectedPiiTypes: execution.detectedPiiTypes,
      questions: normalizedQuestions,
    };
  } catch (normalizationError) {
    await refundAiQuota({
      tenantId: params.tenantId,
      userId: params.userId,
      reservationLedgerId: execution.ledgerId,
      db: params.db,
    });
    logger.warn({
      module: "ai-gateway",
      event: "ai_question_normalization_failed_refunded",
      tenant_id: params.tenantId,
      status_code: 502,
      error: normalizationError,
    });
    throw new AiGatewayError(
      "AI_PROVIDER_ERROR_REFUNDED",
      "Format soal dari penyedia AI tidak valid. 1 unit AI telah dikembalikan otomatis.",
      502
    );
  }
}

export interface GenerateCurriculumDocWithAiParams {
  tenantId: string;
  userId: string;
  referenceId?: string | null;
  input: unknown;
  idempotencyKey?: string | null;
  adapter?: AiProviderAdapter;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  db?: LokaAjarDbExecutor;
}

export interface GenerateCurriculumDocWithAiResult {
  deduplicated: boolean;
  ledgerId: string;
  remainingAiUnits: number;
  piiScrubbedCount: number;
  detectedPiiTypes: PiiEntityType[];
  title: string | null;
  totalJp: number | null;
  contentJson: CurriculumContentJson | null;
}

/**
 * Generates a structured curriculum document draft (`PROTA`/`PROMES`/`ATP`/`RPM`/`MODUL_AJAR`/`LKPD`)
 * with 5 tabs (`rpm_modul_ajar`, `lkpd`, `rubrik`, `instrumen`, `refleksi`), enforcing strict
 * curriculum allowlisting, PII scrubbing, deterministic `total_jp`, and atomic `-1` / `+1` quota ledgering.
 */
export async function generateCurriculumDocWithAi(
  params: GenerateCurriculumDocWithAiParams
): Promise<GenerateCurriculumDocWithAiResult> {
  const preParse = curriculumDocGenInputSchema.safeParse(params.input);

  const execution = await executeAiOperationWithQuota({
    tenantId: params.tenantId,
    userId: params.userId,
    reason: "DOC_GEN",
    referenceId: params.referenceId ?? null,
    idempotencyKey: params.idempotencyKey ?? null,
    rawInput: params.input,
    inputSchema: curriculumDocGenInputSchema,
    outputSchema: aiGeneratedCurriculumDocOutputSchema,
    schemaName: "LokaAjarCurriculumDocumentDraft",
    schemaDescription:
      "Draf perangkat ajar terstruktur Kurikulum Nasional Indonesia (Permendikdasmen 13/2025) dengan 5 tab.",
    buildPrompt: buildCurriculumDocPrompts,
    adapter: params.adapter,
    timeoutMs: params.timeoutMs,
    abortSignal: params.abortSignal,
    db: params.db,
  });

  if (execution.deduplicated || !execution.data || !preParse.success) {
    return {
      deduplicated: execution.deduplicated,
      ledgerId: execution.ledgerId,
      remainingAiUnits: execution.remainingAiUnits,
      piiScrubbedCount: execution.piiScrubbedCount,
      detectedPiiTypes: execution.detectedPiiTypes,
      title: null,
      totalJp: null,
      contentJson: null,
    };
  }

  try {
    const scrubResult = scrubAllowlistedPayload(preParse.data as Record<string, unknown>);
    const normalized = normalizeAiCurriculumContent(
      execution.data,
      scrubResult.scrubbed as typeof preParse.data
    );

    return {
      deduplicated: false,
      ledgerId: execution.ledgerId,
      remainingAiUnits: execution.remainingAiUnits,
      piiScrubbedCount: execution.piiScrubbedCount,
      detectedPiiTypes: execution.detectedPiiTypes,
      title: normalized.title,
      totalJp: normalized.totalJp,
      contentJson: normalized.contentJson,
    };
  } catch (normalizationError) {
    await refundAiQuota({
      tenantId: params.tenantId,
      userId: params.userId,
      reservationLedgerId: execution.ledgerId,
      db: params.db,
    });
    logger.warn({
      module: "ai-gateway",
      event: "ai_curriculum_doc_normalization_failed_refunded",
      tenant_id: params.tenantId,
      status_code: 502,
      error: normalizationError,
    });
    throw new AiGatewayError(
      "AI_PROVIDER_ERROR_REFUNDED",
      "Format perangkat ajar dari penyedia AI tidak valid. 1 unit AI telah dikembalikan otomatis.",
      502
    );
  }
}

export { curriculumDocAiInputSchema };
