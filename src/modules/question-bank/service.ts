import { and, desc, eq, ilike, lt, or, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import { authUsers, questionBanks, questions, subjects, tenantAuditLogs } from "../../db/schema";
import type {
  DifficultyLabel,
  QuestionAnswerKeyJson,
  QuestionOptionsJson,
  QuestionSource,
  QuestionType,
} from "../../db/schema/types";
import { logger } from "../../lib/logger";
import {
  parseQuestionImportDocx,
  parseQuestionImportWorkbook,
  validateQuestionImportFile,
} from "../../lib/question-import";
import {
  sanitizeMultilinePlainText,
  sanitizePlainText,
  sanitizeQuestionHtml,
} from "../../lib/sanitize";
import {
  createTenantSignedUrl,
  deleteTenantStorageFile,
  MAX_SIGNED_URL_TTL_SECONDS,
  uploadTenantStorageFile,
  validateUploadedFile,
} from "../../lib/storage";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { generateQuestionsWithAi, refundAiQuota, type AiProviderAdapter } from "../ai-gateway";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  createQuestionSchema,
  type CommitQuestionImportInput,
  type CreateQuestionBankInput,
  type CreateQuestionInput,
  type GenerateAiQuestionsRequestInput,
  type ListQuestionBanksQueryInput,
  type ListQuestionsQueryInput,
  type UpdateQuestionBankInput,
  type UpdateQuestionInput,
} from "./schemas";

export const MAX_QUESTION_IMAGE_BYTES = 1 * 1024 * 1024;

let testAiAdapterOverride: AiProviderAdapter | null = null;

export function setQuestionBankAiAdapterForTests(adapter: AiProviderAdapter | null): void {
  testAiAdapterOverride = adapter;
}

export function resetQuestionBankAiAdapterForTests(): void {
  testAiAdapterOverride = null;
}

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
}

function assertBankReadable(
  bank: { author_id: string; visibility: string },
  context: VerifiedStaffContext
): void {
  if (
    bank.author_id === context.userId ||
    bank.visibility === "SHARED_LIBRARY" ||
    context.activeRole === "SCHOOL_ADMIN"
  ) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki akses ke bank soal pribadi ini.",
    403
  );
}

function assertBankWritable(bank: { author_id: string }, context: VerifiedStaffContext): void {
  if (bank.author_id === context.userId) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Hanya pembuat bank soal yang dapat mengubah isi bank soal ini.",
    403
  );
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

async function recordAuditLog(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    actorUserId: string | null;
    action: string;
    targetEntity: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(tenantAuditLogs).values({
    id: generateUuidV7(),
    tenant_id: params.tenantId,
    actor_user_id: params.actorUserId,
    action: params.action,
    target_entity: params.targetEntity,
    target_id: params.targetId ?? null,
    metadata: params.metadata ?? {},
  });
}

async function resolveMediaSignedUrl(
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
  } catch (error) {
    logger.warn({
      module: "question-bank",
      event: "question_media_signed_url_failed",
      tenant_id: tenantId,
      error,
    });
    return null;
  }
}

interface SanitizedQuestionParts {
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  weight: string;
  stem_html: string;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
}

function sanitizeQuestionPayload(input: CreateQuestionInput): SanitizedQuestionParts {
  const topicTag = sanitizePlainText(input.topic_tag);
  if (!topicTag) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Topik / Materi wajib diisi.", 400, [
      { field: "topic_tag", issue: "Topik tidak valid setelah sanitasi" },
    ]);
  }

  const stemHtml = sanitizeQuestionHtml(input.stem_html);
  if (!sanitizePlainText(stemHtml)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Teks pertanyaan wajib diisi.", 400, [
      { field: "stem_html", issue: "Teks pertanyaan tidak valid setelah sanitasi" },
    ]);
  }

  const weightStr = input.weight.toFixed(2);
  const rubricText = input.rubric_text
    ? sanitizeMultilinePlainText(input.rubric_text) || null
    : null;

  switch (input.question_type) {
    case "MCQ": {
      const sanitizedOptions = input.options_json.options.map((opt) => {
        const cleaned = sanitizeQuestionHtml(opt.label_html);
        if (!sanitizePlainText(cleaned)) {
          throw new IdentityTenantError(
            "VALIDATION_ERROR",
            `Teks opsi ${opt.key} tidak boleh kosong.`,
            400,
            [{ field: "options_json", issue: `Opsi ${opt.key} kosong setelah sanitasi` }]
          );
        }
        return { key: opt.key, label_html: cleaned };
      });

      return {
        question_type: "MCQ",
        topic_tag: topicTag,
        difficulty_label: input.difficulty_label,
        weight: weightStr,
        stem_html: stemHtml,
        options_json: { type: "MCQ", options: sanitizedOptions },
        answer_key_json: { type: "MCQ", correct_key: input.answer_key_json.correct_key },
        rubric_text: rubricText,
      };
    }

    case "SHORT_ANSWER": {
      const caseSensitive =
        input.options_json?.case_sensitive ?? input.answer_key_json.case_sensitive ?? false;
      const acceptedAnswers = Array.from(
        new Set(
          input.answer_key_json.accepted_answers
            .map((ans) => sanitizePlainText(ans))
            .filter((ans) => ans.length > 0)
        )
      );

      if (acceptedAnswers.length === 0) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Isian Singkat wajib memiliki minimal 1 kunci jawaban.",
          400,
          [{ field: "answer_key_json", issue: "Kunci jawaban kosong setelah sanitasi" }]
        );
      }

      return {
        question_type: "SHORT_ANSWER",
        topic_tag: topicTag,
        difficulty_label: input.difficulty_label,
        weight: weightStr,
        stem_html: stemHtml,
        options_json: { type: "SHORT_ANSWER", case_sensitive: caseSensitive },
        answer_key_json: {
          type: "SHORT_ANSWER",
          accepted_answers: acceptedAnswers,
          case_sensitive: caseSensitive,
        },
        rubric_text: rubricText,
      };
    }

    case "MATCHING": {
      const pairs = input.options_json.pairs.map((pair) => {
        const premiseHtml = sanitizeQuestionHtml(pair.premise_html);
        const responseHtml = sanitizeQuestionHtml(pair.response_html);
        if (!sanitizePlainText(premiseHtml) || !sanitizePlainText(responseHtml)) {
          throw new IdentityTenantError(
            "VALIDATION_ERROR",
            "Premis dan respons pasangan Menjodohkan tidak boleh kosong.",
            400,
            [{ field: "options_json", issue: `Pasangan ${pair.pair_id} tidak valid` }]
          );
        }
        return {
          pair_id: sanitizePlainText(pair.pair_id) || pair.pair_id,
          premise_html: premiseHtml,
          response_html: responseHtml,
        };
      });

      const correctPairs = input.answer_key_json
        ? input.answer_key_json.correct_pairs.map((pair) => ({
            pair_id: sanitizePlainText(pair.pair_id) || pair.pair_id,
            premise_html: sanitizeQuestionHtml(pair.premise_html),
            response_html: sanitizeQuestionHtml(pair.response_html),
          }))
        : pairs;

      return {
        question_type: "MATCHING",
        topic_tag: topicTag,
        difficulty_label: input.difficulty_label,
        weight: weightStr,
        stem_html: stemHtml,
        options_json: { type: "MATCHING", pairs },
        answer_key_json: { type: "MATCHING", correct_pairs: correctPairs },
        rubric_text: rubricText,
      };
    }

    case "ESSAY": {
      const sampleAnswer = input.answer_key_json?.sample_answer
        ? sanitizeMultilinePlainText(input.answer_key_json.sample_answer) || null
        : null;

      return {
        question_type: "ESSAY",
        topic_tag: topicTag,
        difficulty_label: input.difficulty_label,
        weight: weightStr,
        stem_html: stemHtml,
        options_json: {
          type: "ESSAY",
          max_words: input.options_json?.max_words ?? null,
        },
        answer_key_json: {
          type: "ESSAY",
          sample_answer: sampleAnswer,
        },
        rubric_text: rubricText,
      };
    }
  }
}

type QuestionDbRow = typeof questions.$inferSelect;

async function serializeQuestionRow(tenantId: string, row: QuestionDbRow) {
  const mediaSignedUrl = await resolveMediaSignedUrl(tenantId, row.media_path);
  return {
    id: row.id,
    bank_id: row.bank_id,
    question_type: row.question_type,
    topic_tag: row.topic_tag,
    difficulty_label: row.difficulty_label,
    weight: Number(row.weight),
    stem_html: row.stem_html,
    media_path: row.media_path,
    media_signed_url: mediaSignedUrl,
    options_json: row.options_json,
    answer_key_json: row.answer_key_json,
    rubric_text: row.rubric_text,
    source: row.source,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export async function listQuestionBanks(
  context: VerifiedStaffContext,
  query: ListQuestionBanksQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const conditions = [eq(questionBanks.tenant_id, context.tenantId)];

    if (context.activeRole !== "SCHOOL_ADMIN") {
      conditions.push(
        or(
          eq(questionBanks.author_id, context.userId),
          eq(questionBanks.visibility, "SHARED_LIBRARY")
        )!
      );
    }

    if (query.subject_id) {
      conditions.push(eq(questionBanks.subject_id, query.subject_id));
    }
    if (query.visibility) {
      conditions.push(eq(questionBanks.visibility, query.visibility));
    }
    if (query.grade_phase) {
      conditions.push(eq(questionBanks.grade_phase, query.grade_phase));
    }
    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      conditions.push(ilike(questionBanks.title, pattern));
    }

    const rows = await tx
      .select({
        id: questionBanks.id,
        tenant_id: questionBanks.tenant_id,
        author_id: questionBanks.author_id,
        author_name: authUsers.name,
        subject_id: questionBanks.subject_id,
        subject_name: subjects.name,
        subject_code: subjects.code,
        title: questionBanks.title,
        grade_phase: questionBanks.grade_phase,
        visibility: questionBanks.visibility,
        question_count: sql<number>`count(${questions.id})::int`,
        created_at: questionBanks.created_at,
        updated_at: questionBanks.updated_at,
      })
      .from(questionBanks)
      .innerJoin(subjects, eq(subjects.id, questionBanks.subject_id))
      .innerJoin(authUsers, eq(authUsers.id, questionBanks.author_id))
      .leftJoin(questions, eq(questions.bank_id, questionBanks.id))
      .where(and(...conditions))
      .groupBy(questionBanks.id, authUsers.name, subjects.name, subjects.code)
      .orderBy(desc(questionBanks.updated_at));

    return {
      question_banks: rows.map((row) => ({
        id: row.id,
        author_id: row.author_id,
        author_name: row.author_name,
        subject_id: row.subject_id,
        subject_name: row.subject_name,
        subject_code: row.subject_code,
        title: row.title,
        grade_phase: row.grade_phase,
        visibility: row.visibility,
        question_count: row.question_count,
        can_edit: row.author_id === context.userId,
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
      })),
    };
  });
}

export async function createQuestionBank(
  context: VerifiedStaffContext,
  input: CreateQuestionBankInput
) {
  const cleanTitle = sanitizePlainText(input.title);
  if (cleanTitle.length < 3) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Judul bank soal minimal 3 karakter.", 400, [
      { field: "title", issue: "Judul terlalu pendek" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const [subject] = await tx
      .select({ id: subjects.id, name: subjects.name, code: subjects.code })
      .from(subjects)
      .where(and(eq(subjects.id, input.subject_id), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);

    if (!subject) {
      throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
    }

    const bankId = generateUuidV7();
    const [created] = await tx
      .insert(questionBanks)
      .values({
        id: bankId,
        tenant_id: context.tenantId,
        author_id: context.userId,
        subject_id: subject.id,
        title: cleanTitle,
        grade_phase: input.grade_phase,
        visibility: input.visibility,
      })
      .returning();

    if (!created) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat bank soal.", 500);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "QUESTION_BANK_CREATED",
      targetEntity: "question_banks",
      targetId: created.id,
    });

    return {
      question_bank: {
        id: created.id,
        author_id: created.author_id,
        author_name: context.name,
        subject_id: created.subject_id,
        subject_name: subject.name,
        subject_code: subject.code,
        title: created.title,
        grade_phase: created.grade_phase,
        visibility: created.visibility,
        question_count: 0,
        can_edit: true,
        created_at: created.created_at.toISOString(),
        updated_at: created.updated_at.toISOString(),
      },
    };
  });
}

export async function getQuestionBankById(context: VerifiedStaffContext, bankId: string) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  return withTenantContext(context.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        id: questionBanks.id,
        author_id: questionBanks.author_id,
        author_name: authUsers.name,
        subject_id: questionBanks.subject_id,
        subject_name: subjects.name,
        subject_code: subjects.code,
        title: questionBanks.title,
        grade_phase: questionBanks.grade_phase,
        visibility: questionBanks.visibility,
        created_at: questionBanks.created_at,
        updated_at: questionBanks.updated_at,
      })
      .from(questionBanks)
      .innerJoin(subjects, eq(subjects.id, questionBanks.subject_id))
      .innerJoin(authUsers, eq(authUsers.id, questionBanks.author_id))
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!row) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankReadable(row, context);

    const [stats] = await tx
      .select({
        question_count: sql<number>`count(*)::int`,
      })
      .from(questions)
      .where(and(eq(questions.bank_id, bankId), eq(questions.tenant_id, context.tenantId)));

    const topicRows = await tx
      .selectDistinct({ topic_tag: questions.topic_tag })
      .from(questions)
      .where(and(eq(questions.bank_id, bankId), eq(questions.tenant_id, context.tenantId)));

    return {
      question_bank: {
        id: row.id,
        author_id: row.author_id,
        author_name: row.author_name,
        subject_id: row.subject_id,
        subject_name: row.subject_name,
        subject_code: row.subject_code,
        title: row.title,
        grade_phase: row.grade_phase,
        visibility: row.visibility,
        question_count: stats?.question_count ?? 0,
        topic_tags: topicRows.map((t) => t.topic_tag).sort(),
        can_edit: row.author_id === context.userId,
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
      },
    };
  });
}

export async function updateQuestionBank(
  context: VerifiedStaffContext,
  bankId: string,
  input: UpdateQuestionBankInput
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(existing, context);

    if (input.subject_id) {
      const [subject] = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.id, input.subject_id), eq(subjects.tenant_id, context.tenantId)))
        .limit(1);
      if (!subject) {
        throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
      }
    }

    const patch: Partial<typeof questionBanks.$inferInsert> = {
      updated_at: new Date(),
    };
    if (input.subject_id !== undefined) patch.subject_id = input.subject_id;
    if (input.grade_phase !== undefined) patch.grade_phase = input.grade_phase;
    if (input.visibility !== undefined) patch.visibility = input.visibility;
    if (input.title !== undefined) {
      const cleanTitle = sanitizePlainText(input.title);
      if (cleanTitle.length < 3) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Judul bank soal minimal 3 karakter.",
          400
        );
      }
      patch.title = cleanTitle;
    }

    const [updated] = await tx
      .update(questionBanks)
      .set(patch)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    const [subject] = await tx
      .select({ name: subjects.name, code: subjects.code })
      .from(subjects)
      .where(and(eq(subjects.id, updated.subject_id), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);

    return {
      question_bank: {
        id: updated.id,
        author_id: updated.author_id,
        author_name: context.name,
        subject_id: updated.subject_id,
        subject_name: subject?.name ?? "",
        subject_code: subject?.code ?? "",
        title: updated.title,
        grade_phase: updated.grade_phase,
        visibility: updated.visibility,
        can_edit: true,
        created_at: updated.created_at.toISOString(),
        updated_at: updated.updated_at.toISOString(),
      },
    };
  });
}

export async function deleteQuestionBank(context: VerifiedStaffContext, bankId: string) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  const result = await withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(existing, context);

    const mediaRows = await tx
      .select({ media_path: questions.media_path })
      .from(questions)
      .where(
        and(
          eq(questions.bank_id, bankId),
          eq(questions.tenant_id, context.tenantId),
          sql`${questions.media_path} IS NOT NULL`
        )
      );

    await tx
      .delete(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)));

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "QUESTION_BANK_DELETED",
      targetEntity: "question_banks",
      targetId: bankId,
    });

    return {
      deleted_id: bankId,
      mediaPaths: mediaRows
        .map((r) => r.media_path)
        .filter((p): p is string => typeof p === "string" && p.length > 0),
    };
  });

  for (const mediaPath of result.mediaPaths) {
    await deleteTenantStorageFile(context.tenantId, mediaPath).catch(() => undefined);
  }

  return { deleted_id: result.deleted_id };
}

export async function listQuestions(
  context: VerifiedStaffContext,
  bankId: string,
  query: ListQuestionsQueryInput
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  const data = await withTenantContext(context.tenantId, async (tx) => {
    const [bank] = await tx
      .select()
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankReadable(bank, context);

    const baseConditions = [
      eq(questions.tenant_id, context.tenantId),
      eq(questions.bank_id, bankId),
    ];

    if (query.question_type) {
      baseConditions.push(eq(questions.question_type, query.question_type));
    }
    if (query.topic_tag) {
      baseConditions.push(eq(questions.topic_tag, query.topic_tag));
    }
    if (query.difficulty_label) {
      baseConditions.push(eq(questions.difficulty_label, query.difficulty_label));
    }
    if (query.source) {
      baseConditions.push(eq(questions.source, query.source));
    }
    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      baseConditions.push(
        or(ilike(questions.stem_html, pattern), ilike(questions.topic_tag, pattern))!
      );
    }

    const [countRow] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(questions)
      .where(and(...baseConditions));

    const topicRows = await tx
      .selectDistinct({ topic_tag: questions.topic_tag })
      .from(questions)
      .where(and(eq(questions.tenant_id, context.tenantId), eq(questions.bank_id, bankId)));

    const pagedConditions = [...baseConditions];
    if (query.cursor) {
      pagedConditions.push(lt(questions.id, query.cursor));
    }

    const rows = await tx
      .select()
      .from(questions)
      .where(and(...pagedConditions))
      .orderBy(desc(questions.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (sliced[sliced.length - 1]?.id ?? null) : null;

    return {
      rows: sliced,
      total: countRow?.total ?? 0,
      nextCursor,
      topicTags: topicRows.map((t) => t.topic_tag).sort(),
    };
  });

  const serializedQuestions = await Promise.all(
    data.rows.map((row) => serializeQuestionRow(context.tenantId, row))
  );

  return {
    questions: serializedQuestions,
    available_topics: data.topicTags,
    pagination: {
      next_cursor: data.nextCursor,
      limit: query.limit,
      total: data.total,
    },
  };
}

export async function createQuestion(
  context: VerifiedStaffContext,
  bankId: string,
  input: CreateQuestionInput,
  source: QuestionSource = "MANUAL"
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");
  const sanitized = sanitizeQuestionPayload(input);

  const createdRow = await withTenantContext(context.tenantId, async (tx) => {
    const [bank] = await tx
      .select()
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);

    const [inserted] = await tx
      .insert(questions)
      .values({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        bank_id: bankId,
        question_type: sanitized.question_type,
        topic_tag: sanitized.topic_tag,
        difficulty_label: sanitized.difficulty_label,
        weight: sanitized.weight,
        stem_html: sanitized.stem_html,
        options_json: sanitized.options_json,
        answer_key_json: sanitized.answer_key_json,
        rubric_text: sanitized.rubric_text,
        source,
      })
      .returning();

    if (!inserted) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal menyimpan butir soal.", 500);
    }

    await tx
      .update(questionBanks)
      .set({ updated_at: new Date() })
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)));

    return inserted;
  });

  return {
    question: await serializeQuestionRow(context.tenantId, createdRow),
  };
}

export async function updateQuestion(
  context: VerifiedStaffContext,
  questionId: string,
  input: UpdateQuestionInput
) {
  assertUuidParam(questionId, "id", "ID soal");

  const { updatedRow, oldMediaToDelete } = await withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Butir soal tidak ditemukan.", 404);
    }

    const [bank] = await tx
      .select()
      .from(questionBanks)
      .where(
        and(eq(questionBanks.id, existing.bank_id), eq(questionBanks.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);

    const mergedCandidate = {
      question_type: input.question_type ?? existing.question_type,
      topic_tag: input.topic_tag ?? existing.topic_tag,
      difficulty_label: input.difficulty_label ?? existing.difficulty_label,
      weight: input.weight ?? Number(existing.weight),
      stem_html: input.stem_html ?? existing.stem_html,
      options_json: input.options_json ?? existing.options_json,
      answer_key_json: input.answer_key_json ?? existing.answer_key_json,
      rubric_text: input.rubric_text !== undefined ? input.rubric_text : existing.rubric_text,
    };

    const validatedMerged = createQuestionSchema.safeParse(mergedCandidate);
    if (!validatedMerged.success) {
      throw new IdentityTenantError("VALIDATION_ERROR", "Data pembaruan soal tidak valid.", 400, [
        ...validatedMerged.error.issues.map((issue) => ({
          ...(issue.path.length > 0 ? { field: issue.path.join(".") } : {}),
          issue: issue.message,
        })),
      ]);
    }

    const sanitized = sanitizeQuestionPayload(validatedMerged.data);
    const shouldClearMedia = input.media_path === null;
    const oldMedia = shouldClearMedia ? existing.media_path : null;

    const [updated] = await tx
      .update(questions)
      .set({
        question_type: sanitized.question_type,
        topic_tag: sanitized.topic_tag,
        difficulty_label: sanitized.difficulty_label,
        weight: sanitized.weight,
        stem_html: sanitized.stem_html,
        options_json: sanitized.options_json,
        answer_key_json: sanitized.answer_key_json,
        rubric_text: sanitized.rubric_text,
        ...(shouldClearMedia ? { media_path: null } : {}),
        updated_at: new Date(),
      })
      .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Butir soal tidak ditemukan.", 404);
    }

    await tx
      .update(questionBanks)
      .set({ updated_at: new Date() })
      .where(
        and(eq(questionBanks.id, existing.bank_id), eq(questionBanks.tenant_id, context.tenantId))
      );

    return {
      updatedRow: updated,
      oldMediaToDelete: oldMedia,
    };
  });

  if (oldMediaToDelete) {
    await deleteTenantStorageFile(context.tenantId, oldMediaToDelete).catch(() => undefined);
  }

  return {
    question: await serializeQuestionRow(context.tenantId, updatedRow),
  };
}

export async function deleteQuestion(context: VerifiedStaffContext, questionId: string) {
  assertUuidParam(questionId, "id", "ID soal");

  const deletedInfo = await withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Butir soal tidak ditemukan.", 404);
    }

    const [bank] = await tx
      .select()
      .from(questionBanks)
      .where(
        and(eq(questionBanks.id, existing.bank_id), eq(questionBanks.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);

    await tx
      .delete(questions)
      .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)));

    await tx
      .update(questionBanks)
      .set({ updated_at: new Date() })
      .where(
        and(eq(questionBanks.id, existing.bank_id), eq(questionBanks.tenant_id, context.tenantId))
      );

    return {
      deleted_id: questionId,
      mediaPath: existing.media_path,
    };
  });

  if (deletedInfo.mediaPath) {
    await deleteTenantStorageFile(context.tenantId, deletedInfo.mediaPath).catch(() => undefined);
  }

  return { deleted_id: deletedInfo.deleted_id };
}

export async function uploadQuestionMedia(
  context: VerifiedStaffContext,
  questionId: string,
  file: { filename: string; mimeType: string; bytes: Uint8Array }
) {
  assertUuidParam(questionId, "id", "ID soal");

  await withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select({ id: questions.id, bank_id: questions.bank_id })
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Butir soal tidak ditemukan.", 404);
    }

    const [bank] = await tx
      .select({ author_id: questionBanks.author_id })
      .from(questionBanks)
      .where(
        and(eq(questionBanks.id, existing.bank_id), eq(questionBanks.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);
  });

  const validated = validateUploadedFile({
    filename: file.filename,
    mimeType: file.mimeType,
    bytes: file.bytes,
    allowedTypes: ["png", "jpg", "webp"],
    maxBytes: MAX_QUESTION_IMAGE_BYTES,
  });

  const uploaded = await uploadTenantStorageFile({
    tenantId: context.tenantId,
    category: "questions",
    extension: validated.extension,
    mimeType: validated.mimeType,
    bytes: validated.bytes,
  });

  let previousMediaPath: string | null = null;
  try {
    previousMediaPath = await withTenantContext(context.tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: questions.id, media_path: questions.media_path })
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)))
        .limit(1);

      if (!existing) {
        throw new IdentityTenantError("NOT_FOUND", "Butir soal tidak ditemukan.", 404);
      }

      await tx
        .update(questions)
        .set({ media_path: uploaded.path, updated_at: new Date() })
        .where(and(eq(questions.id, questionId), eq(questions.tenant_id, context.tenantId)));

      return existing.media_path;
    });
  } catch (error) {
    await deleteTenantStorageFile(context.tenantId, uploaded.path).catch(() => undefined);
    throw error;
  }

  if (previousMediaPath && previousMediaPath !== uploaded.path) {
    await deleteTenantStorageFile(context.tenantId, previousMediaPath).catch(() => undefined);
  }

  const signed = await createTenantSignedUrl(
    context.tenantId,
    uploaded.path,
    MAX_SIGNED_URL_TTL_SECONDS
  );

  return {
    question_id: questionId,
    media_path: uploaded.path,
    signed_url: signed.signedUrl,
    expires_in_seconds: signed.expiresInSeconds,
  };
}

export async function previewQuestionImport(
  context: VerifiedStaffContext,
  bankId: string,
  file: { filename: string; mimeType: string; bytes: Uint8Array }
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  await withTenantContext(context.tenantId, async (tx) => {
    const [bank] = await tx
      .select({ id: questionBanks.id, author_id: questionBanks.author_id })
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);
  });

  const validated = validateQuestionImportFile(file);
  if (validated.format === "xlsx") {
    return parseQuestionImportWorkbook(validated.bytes);
  }
  return parseQuestionImportDocx(validated.bytes);
}

export async function commitQuestionImport(
  context: VerifiedStaffContext,
  bankId: string,
  input: CommitQuestionImportInput
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  const defaultSource: QuestionSource = input.source ?? "IMPORT_EXCEL";
  const sanitizedItems = input.items.map((item) => {
    const parsed = createQuestionSchema.parse({
      question_type: item.question_type,
      topic_tag: item.topic_tag,
      difficulty_label: item.difficulty_label,
      weight: item.weight,
      stem_html: item.stem_html,
      options_json: item.options_json,
      answer_key_json: item.answer_key_json,
      rubric_text: item.rubric_text,
    });
    return {
      ...sanitizeQuestionPayload(parsed),
      source: (item.source ?? defaultSource) as QuestionSource,
    };
  });

  const insertedRows = await withTenantContext(context.tenantId, async (tx) => {
    const [bank] = await tx
      .select({ id: questionBanks.id, author_id: questionBanks.author_id })
      .from(questionBanks)
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(bank, context);

    const values = sanitizedItems.map((item) => ({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      bank_id: bankId,
      question_type: item.question_type,
      topic_tag: item.topic_tag,
      difficulty_label: item.difficulty_label,
      weight: item.weight,
      stem_html: item.stem_html,
      options_json: item.options_json,
      answer_key_json: item.answer_key_json,
      rubric_text: item.rubric_text,
      source: item.source,
    }));

    const inserted = await tx.insert(questions).values(values).returning();

    await tx
      .update(questionBanks)
      .set({ updated_at: new Date() })
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)));

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "QUESTIONS_IMPORTED",
      targetEntity: "question_banks",
      targetId: bankId,
      metadata: {
        inserted_count: inserted.length,
        ai_units_consumed: 0,
      },
    });

    return inserted;
  });

  const serialized = await Promise.all(
    insertedRows.map((row) => serializeQuestionRow(context.tenantId, row))
  );

  return {
    inserted_count: serialized.length,
    ai_units_consumed: 0,
    questions: serialized,
  };
}

export async function generateAiQuestionsForBank(
  context: VerifiedStaffContext,
  bankId: string,
  input: GenerateAiQuestionsRequestInput,
  idempotencyKey?: string | null,
  options?: { adapter?: AiProviderAdapter; timeoutMs?: number }
) {
  assertUuidParam(bankId, "bankId", "ID bank soal");

  const bankMeta = await withTenantContext(context.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        id: questionBanks.id,
        author_id: questionBanks.author_id,
        grade_phase: questionBanks.grade_phase,
        subject_name: subjects.name,
      })
      .from(questionBanks)
      .innerJoin(subjects, eq(subjects.id, questionBanks.subject_id))
      .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)))
      .limit(1);

    if (!row) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }

    assertBankWritable(row, context);
    return row;
  });

  const aiResult = await generateQuestionsWithAi({
    tenantId: context.tenantId,
    userId: context.userId,
    bankId,
    idempotencyKey: idempotencyKey ?? null,
    adapter: options?.adapter ?? testAiAdapterOverride ?? undefined,
    timeoutMs: options?.timeoutMs,
    input: {
      subject_name: bankMeta.subject_name,
      grade_phase: bankMeta.grade_phase,
      topic: input.topic,
      cp_text: input.cp_text,
      question_count: input.question_count,
      question_types: input.question_types,
      difficulty_label: input.difficulty_label,
      teacher_notes: input.teacher_notes,
    },
  });

  if (aiResult.deduplicated) {
    return {
      deduplicated: true,
      ledger_id: aiResult.ledgerId,
      remaining_ai_units: aiResult.remainingAiUnits,
      ai_units_consumed: 0,
      pii_scrubbed_count: aiResult.piiScrubbedCount,
      detected_pii_types: aiResult.detectedPiiTypes,
      inserted_count: 0,
      questions: [],
    };
  }

  let insertedRows: QuestionDbRow[];
  try {
    const sanitizedDrafts = aiResult.questions.slice(0, 20).map((draft) => {
      const parsed = createQuestionSchema.parse({
        question_type: draft.question_type,
        topic_tag: draft.topic_tag,
        difficulty_label: draft.difficulty_label,
        weight: Number(draft.weight),
        stem_html: draft.stem_html,
        options_json: draft.options_json,
        answer_key_json: draft.answer_key_json,
        rubric_text: draft.rubric_text,
      });
      return sanitizeQuestionPayload(parsed);
    });

    insertedRows = await withTenantContext(context.tenantId, async (tx) => {
      const values = sanitizedDrafts.map((draft) => ({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        bank_id: bankId,
        question_type: draft.question_type,
        topic_tag: draft.topic_tag,
        difficulty_label: draft.difficulty_label,
        weight: draft.weight,
        stem_html: draft.stem_html,
        options_json: draft.options_json,
        answer_key_json: draft.answer_key_json,
        rubric_text: draft.rubric_text,
        source: "AI_DRAFT" as const,
      }));

      const inserted = await tx.insert(questions).values(values).returning();

      await tx
        .update(questionBanks)
        .set({ updated_at: new Date() })
        .where(and(eq(questionBanks.id, bankId), eq(questionBanks.tenant_id, context.tenantId)));

      await recordAuditLog(tx, {
        tenantId: context.tenantId,
        actorUserId: context.userId,
        action: "QUESTIONS_AI_GENERATED",
        targetEntity: "question_banks",
        targetId: bankId,
        metadata: {
          inserted_count: inserted.length,
          ledger_id: aiResult.ledgerId,
          ai_units_consumed: 1,
        },
      });

      return inserted;
    });
  } catch (error) {
    await refundAiQuota({
      tenantId: context.tenantId,
      userId: context.userId,
      reservationLedgerId: aiResult.ledgerId,
    }).catch((refundError) => {
      logger.warn({
        module: "question-bank",
        event: "ai_quota_refund_failed",
        tenant_id: context.tenantId,
        metadata: {
          bank_id: bankId,
          ledger_id: aiResult.ledgerId,
        },
        error: refundError,
      });
    });
    throw error;
  }

  const serialized = await Promise.all(
    insertedRows.map((row) => serializeQuestionRow(context.tenantId, row))
  );

  return {
    deduplicated: false,
    ledger_id: aiResult.ledgerId,
    remaining_ai_units: aiResult.remainingAiUnits,
    ai_units_consumed: 1,
    pii_scrubbed_count: aiResult.piiScrubbedCount,
    detected_pii_types: aiResult.detectedPiiTypes,
    inserted_count: serialized.length,
    questions: serialized,
  };
}
