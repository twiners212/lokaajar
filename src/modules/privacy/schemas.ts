import { z } from "zod";

export const dpaTemplateQuerySchema = z
  .object({
    format: z.enum(["pdf", "json"]).default("pdf"),
  })
  .strict();

export type DpaTemplateQueryInput = z.infer<typeof dpaTemplateQuerySchema>;

export const exportTenantPrivacyQuerySchema = z
  .object({
    download: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => val === "true"),
  })
  .strict();

export type ExportTenantPrivacyQueryInput = z.infer<typeof exportTenantPrivacyQuerySchema>;

export const requestTenantDeletionSchema = z
  .object({
    password: z
      .string()
      .min(1, "Kata sandi konfirmasi wajib diisi.")
      .max(128, "Kata sandi maksimal 128 karakter."),
    reason: z
      .string()
      .trim()
      .max(500, "Alasan penghapusan maksimal 500 karakter.")
      .optional()
      .nullable()
      .transform((val) => (val === "" || val === undefined ? null : val)),
  })
  .strict();

export type RequestTenantDeletionInput = z.infer<typeof requestTenantDeletionSchema>;

export const cancelTenantDeletionSchema = z
  .object({
    tenant_id: z.string().uuid("ID sekolah tidak valid.").optional(),
    password: z
      .string()
      .min(1, "Kata sandi minimal 1 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter.")
      .optional(),
  })
  .strict();

export type CancelTenantDeletionInput = z.infer<typeof cancelTenantDeletionSchema>;
