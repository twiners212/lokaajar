import { z } from "zod";
import { ATTENDANCE_STATUSES, GRADEBOOK_CATEGORIES } from "../../db/schema/types";

export const GRADEBOOK_EXPORT_FORMATS = ["erapor", "full", "full_recap"] as const;
export type GradebookExportFormat = (typeof GRADEBOOK_EXPORT_FORMATS)[number];

const semesterSchema = z.coerce
  .number({ invalid_type_error: "Semester harus berupa angka 1 atau 2." })
  .int("Semester harus berupa bilangan bulat 1 atau 2.")
  .pipe(
    z.union([z.literal(1), z.literal(2)], {
      errorMap: () => ({ message: "Semester harus bernilai 1 atau 2." }),
    })
  );

const dateIsoSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.")
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
  }, "Tanggal tidak valid di kalender.");

export const gradebookScopeQuerySchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    semester: semesterSchema.optional(),
  })
  .strict();

export type GradebookScopeQueryInput = z.infer<typeof gradebookScopeQuerySchema>;

export const listGradebookColumnsQuerySchema = gradebookScopeQuerySchema;
export type ListGradebookColumnsQueryInput = z.infer<typeof listGradebookColumnsQuerySchema>;

export const createGradebookColumnSchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    semester: semesterSchema.optional(),
    category: z.enum(GRADEBOOK_CATEGORIES, {
      errorMap: () => ({
        message: "Kategori kolom harus salah satu dari HARIAN, TUGAS, SUMATIF, atau PAS.",
      }),
    }),
    title: z
      .string()
      .trim()
      .min(1, "Judul kolom penilaian wajib diisi.")
      .max(120, "Judul kolom penilaian maksimal 120 karakter."),
    weight: z.coerce
      .number({ invalid_type_error: "Bobot kolom harus berupa angka." })
      .positive("Bobot kolom harus lebih besar dari 0.")
      .max(1000, "Bobot kolom maksimal 1000.")
      .default(1),
  })
  .strict();

export type CreateGradebookColumnInput = z.infer<typeof createGradebookColumnSchema>;

export const updateGradebookColumnSchema = z
  .object({
    category: z
      .enum(GRADEBOOK_CATEGORIES, {
        errorMap: () => ({
          message: "Kategori kolom harus salah satu dari HARIAN, TUGAS, SUMATIF, atau PAS.",
        }),
      })
      .optional(),
    title: z
      .string()
      .trim()
      .min(1, "Judul kolom penilaian wajib diisi.")
      .max(120, "Judul kolom penilaian maksimal 120 karakter.")
      .optional(),
    weight: z.coerce
      .number({ invalid_type_error: "Bobot kolom harus berupa angka." })
      .positive("Bobot kolom harus lebih besar dari 0.")
      .max(1000, "Bobot kolom maksimal 1000.")
      .optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu perubahan kolom penilaian wajib diisi.",
  });

export type UpdateGradebookColumnInput = z.infer<typeof updateGradebookColumnSchema>;

export const listGradebookEntriesQuerySchema = z
  .object({
    column_id: z.string().uuid("ID kolom penilaian tidak valid."),
  })
  .strict();

export type ListGradebookEntriesQueryInput = z.infer<typeof listGradebookEntriesQuerySchema>;

export const gradebookEntryUpsertItemSchema = z
  .object({
    column_id: z.string().uuid("ID kolom penilaian tidak valid."),
    student_id: z.string().uuid("ID siswa tidak valid."),
    score: z
      .union([
        z.null(),
        z.coerce
          .number({ invalid_type_error: "Nilai siswa harus berupa angka 0–100 atau null." })
          .min(0, "Nilai minimal 0.")
          .max(100, "Nilai maksimal 100."),
      ])
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    notes: z
      .string()
      .trim()
      .max(500, "Catatan nilai maksimal 500 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined || val === "" ? null : val)),
  })
  .strict();

export type GradebookEntryUpsertItemInput = z.infer<typeof gradebookEntryUpsertItemSchema>;

export const batchUpdateGradebookEntriesSchema = z
  .object({
    entries: z
      .array(gradebookEntryUpsertItemSchema)
      .min(1, "Minimal 1 entri nilai wajib dikirim.")
      .max(2000, "Maksimal 2.000 entri nilai dalam satu permintaan."),
  })
  .strict();

export type BatchUpdateGradebookEntriesInput = z.infer<typeof batchUpdateGradebookEntriesSchema>;

export const patchGradebookEntriesFlexibleSchema = z.union([
  batchUpdateGradebookEntriesSchema,
  gradebookEntryUpsertItemSchema,
]);

export type PatchGradebookEntriesFlexibleInput = z.infer<
  typeof patchGradebookEntriesFlexibleSchema
>;

export const pullExamToGradebookSchema = z
  .object({
    exam_session_id: z.string().uuid("ID sesi ujian tidak valid."),
    column_id: z.string().uuid("ID kolom penilaian tidak valid.").optional(),
    create_column: z
      .object({
        title: z
          .string()
          .trim()
          .min(1, "Judul kolom baru wajib diisi.")
          .max(120, "Judul kolom maksimal 120 karakter."),
        category: z.enum(GRADEBOOK_CATEGORIES),
        weight: z.coerce
          .number({ invalid_type_error: "Bobot kolom harus berupa angka." })
          .positive("Bobot kolom harus lebih besar dari 0.")
          .max(1000, "Bobot kolom maksimal 1000.")
          .default(1),
      })
      .strict()
      .optional(),
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    semester: semesterSchema.optional(),
    overwrite: z.boolean().default(false),
  })
  .strict()
  .refine((data) => !(data.column_id && data.create_column), {
    message: "Pilih salah satu: gunakan column_id yang ada atau create_column.",
  });

export type PullExamToGradebookInput = z.infer<typeof pullExamToGradebookSchema>;

export const pullExamIntoColumnSchema = z
  .object({
    exam_session_id: z.string().uuid("ID sesi ujian tidak valid."),
    overwrite: z.boolean().default(false),
  })
  .strict();

export type PullExamIntoColumnInput = z.infer<typeof pullExamIntoColumnSchema>;

export const gradebookExportQuerySchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    semester: semesterSchema.optional(),
    format: z
      .enum(GRADEBOOK_EXPORT_FORMATS, {
        errorMap: () => ({
          message: "Format ekspor harus salah satu dari 'erapor', 'full', atau 'full_recap'.",
        }),
      })
      .default("erapor"),
  })
  .strict();

export type GradebookExportQueryInput = z.infer<typeof gradebookExportQuerySchema>;

export const listAttendanceQuerySchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    date_from: dateIsoSchema.optional(),
    date_to: dateIsoSchema.optional(),
  })
  .strict()
  .refine((d) => !d.date_from || !d.date_to || d.date_to >= d.date_from, {
    message: "Tanggal akhir (date_to) tidak boleh lebih awal dari date_from.",
  });

export type ListAttendanceQueryInput = z.infer<typeof listAttendanceQuerySchema>;

export const attendanceRecordInputSchema = z
  .object({
    student_id: z.string().uuid("ID siswa tidak valid."),
    status: z.enum(ATTENDANCE_STATUSES, {
      errorMap: () => ({
        message: "Status presensi harus salah satu dari HADIR, SAKIT, IZIN, atau ALPA.",
      }),
    }),
    note: z
      .string()
      .trim()
      .max(300, "Catatan presensi maksimal 300 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined || val === "" ? null : val)),
  })
  .strict();

export type AttendanceRecordInput = z.infer<typeof attendanceRecordInputSchema>;

function assertUniqueStudentRecords(
  records: readonly AttendanceRecordInput[],
  ctx: z.RefinementCtx
): void {
  const seen = new Set<string>();
  records.forEach((rec, idx) => {
    if (seen.has(rec.student_id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["records", idx, "student_id"],
        message: "ID siswa pada daftar presensi tidak boleh duplikat.",
      });
    }
    seen.add(rec.student_id);
  });
}

export const upsertAttendanceSessionSchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    subject_id: z
      .string()
      .uuid("ID mata pelajaran tidak valid.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    session_date: dateIsoSchema,
    topic_note: z
      .string()
      .trim()
      .max(500, "Catatan materi pertemuan maksimal 500 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined || val === "" ? null : val)),
    records: z
      .array(attendanceRecordInputSchema)
      .min(1, "Minimal 1 catatan presensi siswa wajib diisi.")
      .max(200, "Maksimal 200 siswa per sesi presensi."),
  })
  .strict()
  .superRefine((data, ctx) => {
    assertUniqueStudentRecords(data.records, ctx);
  });

export type UpsertAttendanceSessionInput = z.infer<typeof upsertAttendanceSessionSchema>;

export const updateAttendanceSessionSchema = z
  .object({
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").nullable().optional(),
    session_date: dateIsoSchema.optional(),
    topic_note: z
      .string()
      .trim()
      .max(500, "Catatan materi pertemuan maksimal 500 karakter.")
      .nullable()
      .optional()
      .transform((val) => (val === "" ? null : val)),
    records: z
      .array(attendanceRecordInputSchema)
      .min(1, "Minimal 1 catatan presensi siswa wajib diisi.")
      .max(200, "Maksimal 200 siswa per sesi presensi.")
      .optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu perubahan sesi presensi wajib diisi.",
  })
  .superRefine((data, ctx) => {
    if (data.records) {
      assertUniqueStudentRecords(data.records, ctx);
    }
  });

export type UpdateAttendanceSessionInput = z.infer<typeof updateAttendanceSessionSchema>;
