import { z } from "zod";
import {
  EXAM_EVENT_STATUSES,
  EXAM_NETWORK_STATUSES,
  EXAM_SESSION_STATUSES,
  MCQ_OPTION_KEYS,
} from "../../db/schema/types";

function parseDateOrDatetimeToUtcDate(raw: string): Date | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

const isoDateOrDatetimeSchema = z
  .string()
  .trim()
  .refine((val) => parseDateOrDatetimeToUtcDate(val) !== null, {
    message: "Format tanggal harus YYYY-MM-DD atau ISO-8601 yang valid.",
  });

export const listExamEventsQuerySchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    status: z.enum(EXAM_EVENT_STATUSES).optional(),
  })
  .strict();

export type ListExamEventsQueryInput = z.infer<typeof listExamEventsQuerySchema>;

export const createExamEventSchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    title: z
      .string()
      .trim()
      .min(3, "Judul acara ujian minimal 3 karakter.")
      .max(160, "Judul acara ujian maksimal 160 karakter."),
    start_date: isoDateOrDatetimeSchema,
    end_date: isoDateOrDatetimeSchema,
    status: z.enum(EXAM_EVENT_STATUSES).default("DRAFT"),
  })
  .strict()
  .superRefine((data, ctx) => {
    const start = parseDateOrDatetimeToUtcDate(data.start_date);
    const end = parseDateOrDatetimeToUtcDate(data.end_date);
    if (start && end && end.getTime() < start.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_date"],
        message: "Tanggal selesai harus sama dengan atau setelah tanggal mulai.",
      });
    }
  });

export type CreateExamEventInput = z.infer<typeof createExamEventSchema>;

export const updateExamEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Judul acara ujian minimal 3 karakter.")
      .max(160, "Judul acara ujian maksimal 160 karakter.")
      .optional(),
    start_date: isoDateOrDatetimeSchema.optional(),
    end_date: isoDateOrDatetimeSchema.optional(),
    status: z.enum(EXAM_EVENT_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu field acara ujian wajib diisi untuk diperbarui.",
  });

export type UpdateExamEventInput = z.infer<typeof updateExamEventSchema>;

export const listExamSessionsQuerySchema = z
  .object({
    exam_event_id: z.string().uuid("ID acara ujian tidak valid.").optional(),
    classroom_id: z.string().uuid("ID kelas tidak valid.").optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    status: z.enum(EXAM_SESSION_STATUSES).optional(),
    cursor: z.string().uuid("Cursor paginasi tidak valid.").optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type ListExamSessionsQueryInput = z.infer<typeof listExamSessionsQuerySchema>;

const pinSchema = z
  .string()
  .trim()
  .min(4, "PIN ujian minimal 4 karakter.")
  .max(12, "PIN ujian maksimal 12 karakter.")
  .regex(/^[A-Za-z0-9]+$/, "PIN ujian hanya boleh berisi huruf dan angka.");

export const createExamSessionSchema = z
  .object({
    exam_event_id: z.string().uuid("ID acara ujian tidak valid.").nullable().optional(),
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    question_bank_id: z.string().uuid("ID bank soal tidak valid.").nullable().optional(),
    proctor_id: z.string().uuid("ID pengawas tidak valid.").nullable().optional(),
    title: z
      .string()
      .trim()
      .min(3, "Judul sesi ujian minimal 3 karakter.")
      .max(200, "Judul sesi ujian maksimal 200 karakter."),
    room_label: z
      .string()
      .trim()
      .max(80, "Label ruang maksimal 80 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === "" || val === undefined ? null : val)),
    pin: pinSchema,
    duration_minutes: z.coerce
      .number()
      .int("Durasi ujian harus bilangan bulat menit.")
      .min(5, "Durasi ujian minimal 5 menit.")
      .max(480, "Durasi ujian maksimal 480 menit."),
    grace_window_sec: z.coerce
      .number()
      .int("Grace window harus bilangan bulat detik.")
      .min(30, "Grace window minimal 30 detik.")
      .max(60, "Grace window maksimal 60 detik.")
      .default(30),
    scheduled_start_at: z.string().datetime({ offset: true }).nullable().optional(),
    scheduled_end_at: z.string().datetime({ offset: true }).nullable().optional(),
    strict_mode: z.boolean().default(true),
    max_strikes: z.coerce
      .number()
      .int("Batas pelanggaran harus bilangan bulat.")
      .min(1, "Batas pelanggaran minimal 1.")
      .max(10, "Batas pelanggaran maksimal 10.")
      .default(3),
    shuffle_questions: z.boolean().default(true),
    shuffle_options: z.boolean().default(true),
    show_score_to_student: z.boolean().default(false),
    kktp_threshold: z.coerce
      .number()
      .min(0, "KKTP minimal 0.")
      .max(100, "KKTP maksimal 100.")
      .default(75),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.scheduled_start_at && data.scheduled_end_at) {
      if (Date.parse(data.scheduled_end_at) <= Date.parse(data.scheduled_start_at)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scheduled_end_at"],
          message: "Waktu selesai terjadwal harus setelah waktu mulai.",
        });
      }
    }
  });

export type CreateExamSessionInput = z.infer<typeof createExamSessionSchema>;

export const updateExamSessionSchema = z
  .object({
    exam_event_id: z.string().uuid("ID acara ujian tidak valid.").nullable().optional(),
    classroom_id: z.string().uuid("ID kelas tidak valid.").optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    question_bank_id: z.string().uuid("ID bank soal tidak valid.").nullable().optional(),
    proctor_id: z.string().uuid("ID pengawas tidak valid.").nullable().optional(),
    title: z
      .string()
      .trim()
      .min(3, "Judul sesi ujian minimal 3 karakter.")
      .max(200, "Judul sesi ujian maksimal 200 karakter.")
      .optional(),
    room_label: z
      .string()
      .trim()
      .max(80, "Label ruang maksimal 80 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === "" ? null : val)),
    pin: pinSchema.optional(),
    duration_minutes: z.coerce.number().int().min(5).max(480).optional(),
    grace_window_sec: z.coerce.number().int().min(30).max(60).optional(),
    scheduled_start_at: z.string().datetime({ offset: true }).nullable().optional(),
    scheduled_end_at: z.string().datetime({ offset: true }).nullable().optional(),
    strict_mode: z.boolean().optional(),
    max_strikes: z.coerce.number().int().min(1).max(10).optional(),
    shuffle_questions: z.boolean().optional(),
    shuffle_options: z.boolean().optional(),
    show_score_to_student: z.boolean().optional(),
    kktp_threshold: z.coerce.number().min(0).max(100).optional(),
    status: z.enum(EXAM_SESSION_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu field sesi ujian wajib diisi untuk diperbarui.",
  })
  .superRefine((data, ctx) => {
    if (data.scheduled_start_at && data.scheduled_end_at) {
      if (Date.parse(data.scheduled_end_at) <= Date.parse(data.scheduled_start_at)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scheduled_end_at"],
          message: "Waktu selesai terjadwal harus setelah waktu mulai.",
        });
      }
    }
  });

export type UpdateExamSessionInput = z.infer<typeof updateExamSessionSchema>;

export const publishExamSessionSchema = z
  .object({
    question_bank_id: z.string().uuid("ID bank soal tidak valid.").nullable().optional(),
    question_ids: z
      .array(z.string().uuid("ID butir soal tidak valid."))
      .min(1, "Minimal 1 butir soal diperlukan untuk menerbitkan sesi ujian.")
      .max(200, "Maksimal 200 butir soal per sesi ujian.")
      .optional(),
  })
  .strict();

export type PublishExamSessionInput = z.infer<typeof publishExamSessionSchema>;

export const proctorActionNoteSchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(500, "Catatan pengawas maksimal 500 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === "" || val === undefined ? null : val)),
  })
  .strict();

export type ProctorActionNoteInput = z.infer<typeof proctorActionNoteSchema>;

export const proctorExtraTimeSchema = z
  .object({
    extra_time_seconds: z.coerce
      .number()
      .int("Tambahan waktu harus bilangan bulat detik.")
      .min(1, "Tambahan waktu minimal 1 detik.")
      .max(7200, "Tambahan waktu maksimal 7200 detik (2 jam)."),
    note: z
      .string()
      .trim()
      .min(3, "Alasan penambahan waktu darurat wajib diisi (minimal 3 karakter).")
      .max(500, "Alasan penambahan waktu maksimal 500 karakter."),
  })
  .strict();

export type ProctorExtraTimeInput = z.infer<typeof proctorExtraTimeSchema>;

const optionalActiveTokenSchema = z
  .union([
    z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine(
        (val) => val.length === 0 || (val.length >= 4 && val.length <= 12),
        "Token sesi tidak valid."
      )
      .transform((val) => (val.length === 0 ? undefined : val)),
    z.null().transform(() => undefined),
  ])
  .optional();

export const studentExamLookupSchema = z
  .object({
    session_code: z
      .string()
      .trim()
      .min(4, "Kode sesi ujian tidak valid.")
      .max(16, "Kode sesi ujian maksimal 16 karakter.")
      .transform((val) => val.toUpperCase()),
    pin: z
      .string()
      .trim()
      .min(4, "PIN ujian minimal 4 karakter.")
      .max(20, "PIN ujian maksimal 20 karakter."),
    active_token: optionalActiveTokenSchema,
  })
  .strict();

export type StudentExamLookupInput = z.infer<typeof studentExamLookupSchema>;

export const studentExamJoinSchema = z
  .object({
    session_code: z
      .string()
      .trim()
      .min(4, "Kode sesi ujian tidak valid.")
      .max(16, "Kode sesi ujian maksimal 16 karakter.")
      .transform((val) => val.toUpperCase()),
    pin: z
      .string()
      .trim()
      .min(4, "PIN ujian minimal 4 karakter.")
      .max(20, "PIN ujian maksimal 20 karakter."),
    active_token: optionalActiveTokenSchema,
    student_id: z.string().uuid("ID siswa tidak valid."),
  })
  .strict();

export type StudentExamJoinInput = z.infer<typeof studentExamJoinSchema>;

export const mcqAnswerPayloadSchema = z
  .object({
    selected_key: z.enum(MCQ_OPTION_KEYS),
  })
  .strict();

export const textAnswerPayloadSchema = z
  .object({
    text: z.string().max(20000, "Jawaban teks maksimal 20.000 karakter."),
  })
  .strict();

export const matchingAnswerPayloadSchema = z
  .object({
    pairs: z
      .array(
        z
          .object({
            pair_id: z.string().trim().min(1).max(32),
            response_key: z.string().trim().min(1).max(64),
          })
          .strict()
      )
      .max(20),
  })
  .strict();

export const examAnswerPayloadSchema = z.union([
  mcqAnswerPayloadSchema,
  textAnswerPayloadSchema,
  matchingAnswerPayloadSchema,
]);

export const studentSyncAnswerItemSchema = z
  .object({
    session_question_id: z.string().uuid("ID butir soal sesi tidak valid."),
    client_seq: z
      .number()
      .int("client_seq harus bilangan bulat.")
      .min(0, "client_seq tidak boleh negatif.")
      .max(Number.MAX_SAFE_INTEGER),
    answer_payload: examAnswerPayloadSchema,
    is_flagged_unsure: z.boolean().default(false),
  })
  .strict();

export const studentSyncProctorEventSchema = z
  .object({
    client_event_id: z
      .string()
      .trim()
      .min(1, "client_event_id wajib diisi.")
      .max(128, "client_event_id maksimal 128 karakter."),
    event_type: z.literal("PAGE_EXIT"),
    duration_seconds: z.coerce
      .number()
      .int("Durasi keluar harus bilangan bulat detik.")
      .min(0)
      .max(86400)
      .default(0),
    occurred_at: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const studentExamSyncSchema = z
  .object({
    client_sent_at: z.string().datetime({ offset: true }).optional(),
    network_status: z.enum(EXAM_NETWORK_STATUSES).default("ONLINE"),
    is_away: z.boolean().optional(),
    answers: z.array(studentSyncAnswerItemSchema).max(200).default([]),
    proctor_events: z.array(studentSyncProctorEventSchema).max(50).default([]),
  })
  .strict();

export type StudentExamSyncInput = z.infer<typeof studentExamSyncSchema>;

export const studentExamSubmitSchema = z
  .object({
    client_sent_at: z.string().datetime({ offset: true }).optional(),
    answers: z.array(studentSyncAnswerItemSchema).max(200).default([]),
    proctor_events: z.array(studentSyncProctorEventSchema).max(50).default([]),
  })
  .strict();

export type StudentExamSubmitInput = z.infer<typeof studentExamSubmitSchema>;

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

export { parseDateOrDatetimeToUtcDate };
