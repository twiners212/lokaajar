import { z } from "zod";

export const gradeEssayItemSchema = z
  .object({
    session_question_id: z.string().uuid("ID butir soal sesi tidak valid."),
    score_awarded: z.coerce
      .number()
      .min(0, "Skor esai minimal 0.")
      .max(100, "Skor esai maksimal 100."),
  })
  .strict();

export type GradeEssayItemInput = z.infer<typeof gradeEssayItemSchema>;

export const gradeAttemptEssaysSchema = z
  .object({
    scores: z
      .array(gradeEssayItemSchema)
      .min(1, "Minimal 1 nilai esai wajib diisi.")
      .max(100, "Maksimal 100 butir esai dalam satu pembaruan."),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.scores.forEach((item, index) => {
      if (seen.has(item.session_question_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scores", index, "session_question_id"],
          message: "ID butir soal esai tidak boleh duplikat.",
        });
      }
      seen.add(item.session_question_id);
    });
  });

export type GradeAttemptEssaysInput = z.infer<typeof gradeAttemptEssaysSchema>;

export const EXAM_PRINT_DOCS = [
  "participant_cards",
  "attendance_sheet",
  "minutes_berita_acara",
] as const;
export type ExamPrintDocType = (typeof EXAM_PRINT_DOCS)[number];

export const examPrintQuerySchema = z
  .object({
    doc: z.enum(EXAM_PRINT_DOCS).default("minutes_berita_acara"),
  })
  .strict();

export type ExamPrintQueryInput = z.infer<typeof examPrintQuerySchema>;
