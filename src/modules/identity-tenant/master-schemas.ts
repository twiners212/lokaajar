import { z, type ZodError } from "zod";
import {
  CURRICULUM_PHASES,
  EDUCATION_LEVELS,
  INSTITUTION_TYPES,
  STUDENT_GENDERS,
  TENANT_LEVEL_OPTIONS,
} from "../../db/schema/types";
import type { ApiErrorDetail } from "../../lib/api-response";
import { IdentityTenantError } from "./session-guard";

export function parseStrictQueryParams<T>(
  requestUrl: string,
  schema: {
    safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: ZodError };
  }
): T {
  const url = new URL(requestUrl);
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    raw[key] = value;
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details: ApiErrorDetail[] = parsed.error.issues.map((issue) => ({
      ...(issue.path.length > 0 ? { field: issue.path.join(".") } : {}),
      issue: issue.message,
    }));
    throw new IdentityTenantError("VALIDATION_ERROR", "Parameter kueri tidak valid.", 400, details);
  }

  return parsed.data;
}

export const updateTenantSettingsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Nama sekolah atau lembaga minimal 3 karakter.")
      .max(160, "Nama sekolah atau lembaga maksimal 160 karakter.")
      .optional(),
    institution_type: z.enum(INSTITUTION_TYPES).optional(),
    levels: z
      .array(z.enum(TENANT_LEVEL_OPTIONS))
      .min(1, "Pilih minimal satu jenjang pendidikan.")
      .max(TENANT_LEVEL_OPTIONS.length)
      .optional(),
    npsn: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .regex(/^\d{8}$/, "NPSN harus terdiri dari tepat 8 digit angka."),
      ])
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    address: z
      .string()
      .trim()
      .max(500, "Alamat maksimal 500 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    principal_name: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .min(2, "Nama kepala sekolah minimal 2 karakter.")
          .max(120, "Nama kepala sekolah maksimal 120 karakter."),
      ])
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    principal_nip: z
      .string()
      .trim()
      .max(64, "NIP kepala sekolah maksimal 64 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    join_code: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .min(4, "Kode gabung minimal 4 karakter.")
          .max(20, "Kode gabung maksimal 20 karakter.")
          .regex(
            /^[A-Za-z0-9-]+$/,
            "Kode gabung hanya boleh berisi huruf, angka, dan tanda hubung."
          )
          .transform((val) => val.toUpperCase()),
      ])
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    join_code_enabled: z.boolean().optional(),
    academic_year_label: z
      .string()
      .trim()
      .regex(/^\d{4}\/\d{4}$/, "Format tahun ajaran harus YYYY/YYYY (mis. 2026/2027).")
      .optional(),
    active_semester: z.union([z.literal(1), z.literal(2)]).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field pengaturan wajib diisi.",
  });

export type UpdateTenantSettingsInput = z.infer<typeof updateTenantSettingsSchema>;

export const joinByCodeSchema = z
  .object({
    join_code: z
      .string()
      .trim()
      .min(4, "Kode gabung sekolah minimal 4 karakter.")
      .max(20, "Kode gabung sekolah maksimal 20 karakter.")
      .regex(/^[A-Za-z0-9-]+$/, "Kode gabung hanya boleh berisi huruf, angka, dan tanda hubung.")
      .transform((val) => val.toUpperCase()),
    name: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter.")
      .max(120, "Nama lengkap maksimal 120 karakter."),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid.")
      .max(255, "Email maksimal 255 karakter.")
      .transform((val) => val.toLowerCase()),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
    nip_or_id: z
      .string()
      .trim()
      .max(64, "NIP/ID maksimal 64 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" || val === undefined ? null : val)),
  })
  .strict();

export type JoinByCodeInput = z.infer<typeof joinByCodeSchema>;

export const cpReferenceQuerySchema = z
  .object({
    level: z.enum(EDUCATION_LEVELS).optional(),
    phase: z.enum(CURRICULUM_PHASES).optional(),
    subject: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type CpReferenceQueryInput = z.infer<typeof cpReferenceQuerySchema>;

export const listClassroomsQuerySchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
  })
  .strict();

export type ListClassroomsQueryInput = z.infer<typeof listClassroomsQuerySchema>;

export const createClassroomSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama kelas wajib diisi.")
      .max(64, "Nama kelas maksimal 64 karakter."),
    grade_level: z
      .string()
      .trim()
      .min(1, "Tingkat kelas wajib diisi.")
      .max(32, "Tingkat kelas maksimal 32 karakter."),
    phase: z.enum(CURRICULUM_PHASES),
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    homeroom_teacher_id: z.string().uuid("ID wali kelas tidak valid.").optional().nullable(),
  })
  .strict();

export type CreateClassroomInput = z.infer<typeof createClassroomSchema>;

export const updateClassroomSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama kelas wajib diisi.")
      .max(64, "Nama kelas maksimal 64 karakter.")
      .optional(),
    grade_level: z
      .string()
      .trim()
      .min(1, "Tingkat kelas wajib diisi.")
      .max(32, "Tingkat kelas maksimal 32 karakter.")
      .optional(),
    phase: z.enum(CURRICULUM_PHASES).optional(),
    homeroom_teacher_id: z.string().uuid("ID wali kelas tidak valid.").optional().nullable(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field perubahan kelas wajib diisi.",
  });

export type UpdateClassroomInput = z.infer<typeof updateClassroomSchema>;

export const createSubjectSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Kode mata pelajaran wajib diisi.")
      .max(32, "Kode mata pelajaran maksimal 32 karakter.")
      .transform((val) => val.toUpperCase()),
    name: z
      .string()
      .trim()
      .min(2, "Nama mata pelajaran minimal 2 karakter.")
      .max(120, "Nama mata pelajaran maksimal 120 karakter."),
    default_kktp: z.coerce
      .number()
      .min(0, "KKTP minimal 0.")
      .max(100, "KKTP maksimal 100.")
      .default(75),
  })
  .strict();

export type CreateSubjectInput = z.infer<typeof createSubjectSchema>;

export const updateSubjectSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Kode mata pelajaran wajib diisi.")
      .max(32, "Kode mata pelajaran maksimal 32 karakter.")
      .transform((val) => val.toUpperCase())
      .optional(),
    name: z
      .string()
      .trim()
      .min(2, "Nama mata pelajaran minimal 2 karakter.")
      .max(120, "Nama mata pelajaran maksimal 120 karakter.")
      .optional(),
    default_kktp: z.coerce
      .number()
      .min(0, "KKTP minimal 0.")
      .max(100, "KKTP maksimal 100.")
      .optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field perubahan mata pelajaran wajib diisi.",
  });

export type UpdateSubjectInput = z.infer<typeof updateSubjectSchema>;

export const listStudentsQuerySchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid.").optional(),
    search: z.string().trim().max(120).optional(),
    is_active: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => (val === undefined ? undefined : val === "true")),
  })
  .strict();

export type ListStudentsQueryInput = z.infer<typeof listStudentsQuerySchema>;

export const createStudentSchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid."),
    full_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap siswa minimal 2 karakter.")
      .max(160, "Nama lengkap siswa maksimal 160 karakter."),
    student_number: z
      .string()
      .trim()
      .max(64, "Nomor induk / NIS maksimal 64 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" || val === undefined ? null : val)),
    gender: z
      .enum(STUDENT_GENDERS)
      .optional()
      .nullable()
      .transform((val) => (val === undefined ? null : val)),
    is_active: z.boolean().optional().default(true),
  })
  .strict();

export type CreateStudentInput = z.infer<typeof createStudentSchema>;

export const updateStudentSchema = z
  .object({
    classroom_id: z.string().uuid("ID kelas tidak valid.").optional(),
    full_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap siswa minimal 2 karakter.")
      .max(160, "Nama lengkap siswa maksimal 160 karakter.")
      .optional(),
    student_number: z
      .string()
      .trim()
      .max(64, "Nomor induk / NIS maksimal 64 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
    gender: z.enum(STUDENT_GENDERS).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field perubahan siswa wajib diisi.",
  });

export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;

export const commitStudentImportRowSchema = z
  .object({
    row_number: z.number().int().min(2),
    full_name: z.string().trim().min(2).max(160),
    classroom_name: z.string().trim().min(1).max(64),
    student_number: z
      .string()
      .trim()
      .max(64)
      .nullable()
      .optional()
      .transform((val) => (val === "" || val === undefined ? null : val)),
    gender: z
      .enum(STUDENT_GENDERS)
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
  })
  .strict();

export const commitStudentImportSchema = z
  .object({
    create_missing_classrooms: z.boolean().optional().default(true),
    rows: z
      .array(commitStudentImportRowSchema)
      .min(1, "Minimal 1 baris siswa valid diperlukan untuk impor.")
      .max(1000, "Maksimal 1.000 baris siswa per impor."),
  })
  .strict();

export type CommitStudentImportInput = z.infer<typeof commitStudentImportSchema>;
