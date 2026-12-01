import { z } from "zod";
import {
  CURRICULUM_PHASES,
  DIFFICULTY_LABELS,
  MCQ_OPTION_KEYS,
  QUESTION_SOURCES,
  QUESTION_TYPES,
  VISIBILITY_SCOPES,
} from "../../db/schema/types";

export const listQuestionBanksQuerySchema = z
  .object({
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    visibility: z.enum(VISIBILITY_SCOPES).optional(),
    grade_phase: z.enum(CURRICULUM_PHASES).optional(),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type ListQuestionBanksQueryInput = z.infer<typeof listQuestionBanksQuerySchema>;

export const createQuestionBankSchema = z
  .object({
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    title: z
      .string()
      .trim()
      .min(3, "Judul bank soal minimal 3 karakter.")
      .max(160, "Judul bank soal maksimal 160 karakter."),
    grade_phase: z.enum(CURRICULUM_PHASES),
    visibility: z.enum(VISIBILITY_SCOPES).default("PRIVATE"),
  })
  .strict();

export type CreateQuestionBankInput = z.infer<typeof createQuestionBankSchema>;

export const updateQuestionBankSchema = z
  .object({
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    title: z
      .string()
      .trim()
      .min(3, "Judul bank soal minimal 3 karakter.")
      .max(160, "Judul bank soal maksimal 160 karakter.")
      .optional(),
    grade_phase: z.enum(CURRICULUM_PHASES).optional(),
    visibility: z.enum(VISIBILITY_SCOPES).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field bank soal wajib diisi untuk diperbarui.",
  });

export type UpdateQuestionBankInput = z.infer<typeof updateQuestionBankSchema>;

export const listQuestionsQuerySchema = z
  .object({
    question_type: z.enum(QUESTION_TYPES).optional(),
    topic_tag: z.string().trim().min(1).max(120).optional(),
    difficulty_label: z.enum(DIFFICULTY_LABELS).optional(),
    source: z.enum(QUESTION_SOURCES).optional(),
    q: z.string().trim().min(1).max(160).optional(),
    cursor: z.string().uuid("Cursor paginasi tidak valid.").optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type ListQuestionsQueryInput = z.infer<typeof listQuestionsQuerySchema>;

export const mcqOptionItemSchema = z
  .object({
    key: z.enum(MCQ_OPTION_KEYS),
    label_html: z
      .string()
      .trim()
      .min(1, "Teks opsi tidak boleh kosong.")
      .max(4000, "Teks opsi maksimal 4000 karakter."),
  })
  .strict();

export const matchingPairItemSchema = z
  .object({
    pair_id: z
      .string()
      .trim()
      .min(1, "ID pasangan wajib diisi.")
      .max(32, "ID pasangan maksimal 32 karakter."),
    premise_html: z
      .string()
      .trim()
      .min(1, "Teks premis pasangan wajib diisi.")
      .max(2000, "Teks premis maksimal 2000 karakter."),
    response_html: z
      .string()
      .trim()
      .min(1, "Teks respons pasangan wajib diisi.")
      .max(2000, "Teks respons maksimal 2000 karakter."),
  })
  .strict();

export const mcqOptionsJsonSchema = z
  .object({
    type: z.literal("MCQ"),
    options: z
      .array(mcqOptionItemSchema)
      .min(4, "Pilihan Ganda minimal memiliki 4 opsi.")
      .max(5, "Pilihan Ganda maksimal memiliki 5 opsi."),
  })
  .strict();

export const mcqAnswerKeyJsonSchema = z
  .object({
    type: z.literal("MCQ"),
    correct_key: z.enum(MCQ_OPTION_KEYS),
  })
  .strict();

export const shortAnswerOptionsJsonSchema = z
  .object({
    type: z.literal("SHORT_ANSWER"),
    case_sensitive: z.boolean().default(false),
  })
  .strict();

export const shortAnswerKeyJsonSchema = z
  .object({
    type: z.literal("SHORT_ANSWER"),
    accepted_answers: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Variasi jawaban tidak boleh kosong.")
          .max(200, "Variasi jawaban maksimal 200 karakter.")
      )
      .min(1, "Isian Singkat wajib memiliki minimal 1 kunci jawaban.")
      .max(20, "Maksimal 20 variasi kunci jawaban."),
    case_sensitive: z.boolean().default(false),
  })
  .strict();

export const matchingOptionsJsonSchema = z
  .object({
    type: z.literal("MATCHING"),
    pairs: z
      .array(matchingPairItemSchema)
      .min(2, "Soal Menjodohkan minimal memiliki 2 pasangan.")
      .max(10, "Soal Menjodohkan maksimal memiliki 10 pasangan."),
  })
  .strict();

export const matchingAnswerKeyJsonSchema = z
  .object({
    type: z.literal("MATCHING"),
    correct_pairs: z
      .array(matchingPairItemSchema)
      .min(2, "Kunci Menjodohkan minimal memiliki 2 pasangan.")
      .max(10, "Kunci Menjodohkan maksimal memiliki 10 pasangan."),
  })
  .strict();

export const essayOptionsJsonSchema = z
  .object({
    type: z.literal("ESSAY"),
    max_words: z.number().int().positive().max(5000).nullable().optional(),
  })
  .strict();

export const essayAnswerKeyJsonSchema = z
  .object({
    type: z.literal("ESSAY"),
    sample_answer: z.string().trim().max(4000).nullable().optional(),
  })
  .strict();

const commonQuestionFields = {
  topic_tag: z
    .string()
    .trim()
    .min(1, "Topik / Materi wajib diisi.")
    .max(120, "Topik / Materi maksimal 120 karakter."),
  difficulty_label: z.enum(DIFFICULTY_LABELS).default("MEDIUM"),
  weight: z.coerce
    .number()
    .positive("Bobot skor harus lebih besar dari 0.")
    .max(100, "Bobot skor maksimal 100.")
    .default(1),
  stem_html: z
    .string()
    .trim()
    .min(1, "Teks pertanyaan wajib diisi.")
    .max(10000, "Teks pertanyaan maksimal 10000 karakter."),
  rubric_text: z
    .string()
    .trim()
    .max(4000, "Rubrik penskoran maksimal 4000 karakter.")
    .nullable()
    .optional(),
};

const createMcqQuestionBaseSchema = z
  .object({
    question_type: z.literal("MCQ"),
    ...commonQuestionFields,
    options_json: mcqOptionsJsonSchema,
    answer_key_json: mcqAnswerKeyJsonSchema,
  })
  .strict();

const createShortAnswerQuestionBaseSchema = z
  .object({
    question_type: z.literal("SHORT_ANSWER"),
    ...commonQuestionFields,
    options_json: shortAnswerOptionsJsonSchema.optional(),
    answer_key_json: shortAnswerKeyJsonSchema,
  })
  .strict();

const createMatchingQuestionBaseSchema = z
  .object({
    question_type: z.literal("MATCHING"),
    ...commonQuestionFields,
    options_json: matchingOptionsJsonSchema,
    answer_key_json: matchingAnswerKeyJsonSchema.optional(),
  })
  .strict();

const createEssayQuestionBaseSchema = z
  .object({
    question_type: z.literal("ESSAY"),
    ...commonQuestionFields,
    options_json: essayOptionsJsonSchema.optional(),
    answer_key_json: essayAnswerKeyJsonSchema.optional(),
  })
  .strict();

const createQuestionUnionSchema = z.discriminatedUnion("question_type", [
  createMcqQuestionBaseSchema,
  createShortAnswerQuestionBaseSchema,
  createMatchingQuestionBaseSchema,
  createEssayQuestionBaseSchema,
]);

type CreateQuestionUnion = z.infer<typeof createQuestionUnionSchema>;

function applyQuestionTypeRefinements(data: CreateQuestionUnion, ctx: z.RefinementCtx): void {
  if (data.question_type === "MCQ") {
    const keys = data.options_json.options.map((opt) => opt.key);
    const uniqueKeys = new Set(keys);
    if (uniqueKeys.size !== keys.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options_json", "options"],
        message: "Setiap opsi Pilihan Ganda harus memiliki huruf kunci yang unik.",
      });
    }

    const expectedKeys = MCQ_OPTION_KEYS.slice(0, keys.length);
    const isSequential = expectedKeys.every((expected, idx) => keys[idx] === expected);
    if (!isSequential) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options_json", "options"],
        message: "Opsi Pilihan Ganda harus berurutan mulai dari A hingga D atau E.",
      });
    }

    if (!uniqueKeys.has(data.answer_key_json.correct_key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["answer_key_json", "correct_key"],
        message: "Kunci jawaban harus sesuai dengan salah satu opsi yang tersedia.",
      });
    }
  } else if (data.question_type === "MATCHING") {
    const pairIds = data.options_json.pairs.map((p) => p.pair_id);
    if (new Set(pairIds).size !== pairIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options_json", "pairs"],
        message: "Setiap pasangan Menjodohkan harus memiliki pair_id yang unik.",
      });
    }

    if (data.answer_key_json) {
      const keyIds = new Set(data.answer_key_json.correct_pairs.map((p) => p.pair_id));
      const allMatch = keyIds.size === pairIds.length && pairIds.every((id) => keyIds.has(id));
      if (!allMatch) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["answer_key_json", "correct_pairs"],
          message: "Pasangan pada kunci jawaban harus cocok dengan daftar pasangan soal.",
        });
      }
    }
  }
}

export const createQuestionSchema = createQuestionUnionSchema.superRefine(
  applyQuestionTypeRefinements
);

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;

export const updateQuestionSchema = z
  .object({
    question_type: z.enum(QUESTION_TYPES).optional(),
    topic_tag: commonQuestionFields.topic_tag.optional(),
    difficulty_label: z.enum(DIFFICULTY_LABELS).optional(),
    weight: z.coerce
      .number()
      .positive("Bobot skor harus lebih besar dari 0.")
      .max(100, "Bobot skor maksimal 100.")
      .optional(),
    stem_html: commonQuestionFields.stem_html.optional(),
    options_json: z
      .union([
        mcqOptionsJsonSchema,
        shortAnswerOptionsJsonSchema,
        matchingOptionsJsonSchema,
        essayOptionsJsonSchema,
      ])
      .optional(),
    answer_key_json: z
      .union([
        mcqAnswerKeyJsonSchema,
        shortAnswerKeyJsonSchema,
        matchingAnswerKeyJsonSchema,
        essayAnswerKeyJsonSchema,
      ])
      .optional(),
    rubric_text: commonQuestionFields.rubric_text,
    media_path: z.null().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field soal wajib diisi untuk diperbarui.",
  });

export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;

const importQuestionItemBaseSchema = z
  .object({
    item_number: z.number().int().positive().optional(),
    question_type: z.enum(QUESTION_TYPES),
    topic_tag: commonQuestionFields.topic_tag,
    difficulty_label: z.enum(DIFFICULTY_LABELS).default("MEDIUM"),
    weight: commonQuestionFields.weight,
    stem_html: commonQuestionFields.stem_html,
    options_json: z.union([
      mcqOptionsJsonSchema,
      shortAnswerOptionsJsonSchema,
      matchingOptionsJsonSchema,
      essayOptionsJsonSchema,
    ]),
    answer_key_json: z.union([
      mcqAnswerKeyJsonSchema,
      shortAnswerKeyJsonSchema,
      matchingAnswerKeyJsonSchema,
      essayAnswerKeyJsonSchema,
    ]),
    rubric_text: commonQuestionFields.rubric_text,
    source: z.enum(["IMPORT_EXCEL", "IMPORT_WORD"]).optional(),
  })
  .strict();

export const commitQuestionImportSchema = z
  .object({
    source: z.enum(["IMPORT_EXCEL", "IMPORT_WORD"]).optional(),
    items: z
      .array(importQuestionItemBaseSchema)
      .min(1, "Minimal 1 butir soal valid diperlukan untuk disimpan.")
      .max(200, "Maksimal 200 butir soal per impor."),
  })
  .strict()
  .superRefine((data, ctx) => {
    data.items.forEach((item, index) => {
      const check = createQuestionSchema.safeParse({
        question_type: item.question_type,
        topic_tag: item.topic_tag,
        difficulty_label: item.difficulty_label,
        weight: item.weight,
        stem_html: item.stem_html,
        options_json: item.options_json,
        answer_key_json: item.answer_key_json,
        rubric_text: item.rubric_text,
      });
      if (!check.success) {
        for (const issue of check.error.issues) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["items", index, ...issue.path],
            message: issue.message,
          });
        }
      }
    });
  });

export type CommitQuestionImportInput = z.infer<typeof commitQuestionImportSchema>;

export const generateAiQuestionsRequestSchema = z
  .object({
    topic: z
      .string()
      .trim()
      .min(2, "Topik soal minimal 2 karakter.")
      .max(200, "Topik soal maksimal 200 karakter."),
    question_count: z.coerce
      .number()
      .int("Jumlah soal harus bilangan bulat.")
      .min(1, "Minimal 1 soal.")
      .max(20, "Maksimal 20 soal per generate (1 unit AI).")
      .default(5),
    question_types: z
      .array(z.enum(QUESTION_TYPES))
      .min(1, "Pilih minimal 1 tipe soal.")
      .max(4)
      .default(["MCQ"]),
    difficulty_label: z.enum(DIFFICULTY_LABELS).default("MEDIUM"),
    cp_text: z.string().trim().max(4000, "Capaian Pembelajaran maksimal 4000 karakter.").optional(),
    teacher_notes: z
      .string()
      .trim()
      .max(1500, "Catatan tambahan maksimal 1500 karakter.")
      .optional(),
  })
  .strict();

export type GenerateAiQuestionsRequestInput = z.infer<typeof generateAiQuestionsRequestSchema>;
