import { z } from "zod";
import { INSTITUTION_TYPES, STAFF_ROLES, TENANT_LEVEL_OPTIONS } from "../../db/schema/types";

export const registerTenantSchema = z
  .object({
    institution_name: z
      .string()
      .trim()
      .min(3, "Nama sekolah atau lembaga minimal 3 karakter.")
      .max(160, "Nama sekolah atau lembaga maksimal 160 karakter."),
    institution_type: z.enum(INSTITUTION_TYPES).default("SEKOLAH"),
    levels: z
      .array(z.enum(TENANT_LEVEL_OPTIONS))
      .min(1, "Pilih minimal satu jenjang pendidikan.")
      .max(TENANT_LEVEL_OPTIONS.length),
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
      .transform((val) => (val === "" || val === undefined ? null : val)),
    address: z
      .string()
      .trim()
      .max(500, "Alamat maksimal 500 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" || val === undefined ? null : val)),
    admin_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap admin minimal 2 karakter.")
      .max(120, "Nama lengkap admin maksimal 120 karakter."),
    admin_email: z
      .string()
      .trim()
      .email("Format email tidak valid.")
      .max(255, "Email maksimal 255 karakter.")
      .transform((val) => val.toLowerCase()),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
    initial_roles: z
      .array(z.enum(STAFF_ROLES))
      .min(1, "Minimal satu peran harus dipilih.")
      .optional(),
    academic_year_label: z
      .string()
      .trim()
      .regex(/^\d{4}\/\d{4}$/, "Format tahun ajaran harus YYYY/YYYY (mis. 2026/2027).")
      .optional(),
  })
  .strict();

export type RegisterTenantInput = z.infer<typeof registerTenantSchema>;

export const switchRoleSchema = z
  .object({
    role: z.enum(STAFF_ROLES),
  })
  .strict();

export type SwitchRoleInput = z.infer<typeof switchRoleSchema>;

export const createMemberSchema = z
  .object({
    name: z.string().trim().min(2, "Nama staf minimal 2 karakter.").max(120),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid.")
      .max(255)
      .transform((val) => val.toLowerCase()),
    password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(128).optional(),
    roles: z.array(z.enum(STAFF_ROLES)).min(1, "Pilih minimal satu peran staf."),
    nip_or_id: z
      .string()
      .trim()
      .max(64)
      .optional()
      .nullable()
      .transform((val) => (val === "" || val === undefined ? null : val)),
  })
  .strict();

export type CreateMemberInput = z.infer<typeof createMemberSchema>;

export const updateMemberSchema = z
  .object({
    roles: z.array(z.enum(STAFF_ROLES)).min(1, "Minimal satu peran harus aktif.").optional(),
    is_active: z.boolean().optional(),
    nip_or_id: z
      .string()
      .trim()
      .max(64)
      .optional()
      .nullable()
      .transform((val) => (val === "" ? null : val)),
  })
  .strict()
  .refine(
    (data) =>
      data.roles !== undefined || data.is_active !== undefined || data.nip_or_id !== undefined,
    {
      message: "Minimal satu field perubahan (roles, is_active, atau nip_or_id) wajib diisi.",
    }
  );

export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
