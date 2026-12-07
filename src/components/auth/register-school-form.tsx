"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { INSTITUTION_TYPES, TENANT_LEVEL_OPTIONS, type TenantLevelOption } from "@/db/schema/types";
import { cn } from "@/lib/utils";
import { validatePasswordStrength } from "@/modules/identity-tenant/password-policy";

const LEVEL_LABELS: Record<TenantLevelOption, string> = {
  SD: "SD/MI",
  SMP: "SMP/MTs",
  SMA: "SMA/MA",
  SMK: "SMK/MAK",
  BIMBEL: "Lembaga Kursus / Bimbel",
};

const registerSchoolFormSchema = z
  .object({
    institution_name: z
      .string()
      .trim()
      .min(3, "Nama sekolah atau lembaga minimal 3 karakter.")
      .max(160, "Nama sekolah atau lembaga maksimal 160 karakter."),
    institution_type: z.enum(INSTITUTION_TYPES),
    levels: z.array(z.enum(TENANT_LEVEL_OPTIONS)).min(1, "Pilih minimal satu jenjang pendidikan."),
    npsn: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || /^\d{8}$/.test(val),
        "NPSN harus terdiri dari tepat 8 digit angka."
      ),
    admin_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap admin minimal 2 karakter.")
      .max(120, "Nama lengkap admin maksimal 120 karakter."),
    admin_email: z
      .string()
      .trim()
      .email("Format email tidak valid.")
      .max(255, "Email maksimal 255 karakter."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
  })
  .superRefine((values, ctx) => {
    const check = validatePasswordStrength(values.password, values.admin_email);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["password"],
        message: check.message ?? "Kata sandi belum memenuhi kebijakan keamanan.",
      });
    }
  });

type RegisterSchoolFormValues = z.infer<typeof registerSchoolFormSchema>;

interface ApiErrorPayload {
  error?: {
    message?: string;
    details?: Array<{ field?: string; issue?: string }>;
  };
}

/**
 * School/Bimbel 30-day free trial registration form wired to POST /api/v1/tenants/register.
 */
export function RegisterSchoolForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterSchoolFormValues>({
    resolver: zodResolver(registerSchoolFormSchema),
    defaultValues: {
      institution_name: "",
      institution_type: "SEKOLAH",
      levels: ["SMP"],
      npsn: "",
      admin_name: "",
      admin_email: "",
      password: "",
    },
  });

  const selectedLevels = watch("levels");

  const toggleLevel = (level: TenantLevelOption) => {
    const exists = selectedLevels.includes(level);
    const next = exists
      ? selectedLevels.filter((item) => item !== level)
      : [...selectedLevels, level];
    setValue("levels", next, { shouldValidate: true });
  };

  const onSubmit = async (values: RegisterSchoolFormValues) => {
    setServerError(null);
    try {
      const response = await fetch("/api/v1/tenants/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          institution_name: values.institution_name,
          institution_type: values.institution_type,
          levels: values.levels,
          npsn: values.npsn.trim() === "" ? null : values.npsn.trim(),
          admin_name: values.admin_name,
          admin_email: values.admin_email.trim().toLowerCase(),
          password: values.password,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        const detailIssue = payload?.error?.details?.[0]?.issue;
        setServerError(
          detailIssue ??
            payload?.error?.message ??
            "Pendaftaran sekolah gagal. Periksa kembali isian Anda."
        );
        return;
      }

      router.push("/beranda");
      router.refresh();
    } catch {
      setServerError("Terjadi gangguan jaringan. Periksa koneksi Anda lalu coba lagi.");
    }
  };

  return (
    <form
      method="post"
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col gap-3.5"
      noValidate
    >
      {serverError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-sm font-medium"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-institution-name">Nama Sekolah / Lembaga</Label>
        <Input
          id="register-institution-name"
          type="text"
          placeholder="mis. SMP Cahaya Nusantara"
          aria-invalid={Boolean(errors.institution_name)}
          {...register("institution_name")}
        />
        {errors.institution_name && (
          <p className="text-danger text-xs font-medium">{errors.institution_name.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="register-institution-type">Jenis Instansi</Label>
          <Select id="register-institution-type" {...register("institution_type")}>
            <option value="SEKOLAH">Sekolah Formal</option>
            <option value="BIMBEL">Lembaga Kursus / Bimbel</option>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="register-npsn">NPSN (Opsional)</Label>
          <Input
            id="register-npsn"
            type="text"
            inputMode="numeric"
            maxLength={8}
            placeholder="8 digit angka"
            className="tabular-nums"
            aria-invalid={Boolean(errors.npsn)}
            {...register("npsn")}
          />
          {errors.npsn && <p className="text-danger text-xs font-medium">{errors.npsn.message}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-text-primary text-[13px] font-medium">Jenjang Pendidikan</span>
        <div className="flex flex-wrap gap-2">
          {TENANT_LEVEL_OPTIONS.map((level) => {
            const active = selectedLevels.includes(level);
            return (
              <button
                key={level}
                type="button"
                onClick={() => toggleLevel(level)}
                aria-pressed={active}
                className={cn(
                  "cursor-pointer rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150",
                  active
                    ? "border-brand bg-brand-tint text-brand-on-tint font-semibold"
                    : "border-hairline bg-elevated text-text-secondary hover:text-text-primary"
                )}
              >
                {LEVEL_LABELS[level]}
              </button>
            );
          })}
        </div>
        {errors.levels && (
          <p className="text-danger text-xs font-medium">{errors.levels.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="register-admin-name">Nama Admin Sekolah</Label>
          <Input
            id="register-admin-name"
            type="text"
            placeholder="mis. Budi Santoso"
            aria-invalid={Boolean(errors.admin_name)}
            {...register("admin_name")}
          />
          {errors.admin_name && (
            <p className="text-danger text-xs font-medium">{errors.admin_name.message}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="register-admin-email">Email Admin Sekolah</Label>
          <Input
            id="register-admin-email"
            type="email"
            inputMode="email"
            placeholder="admin@sekolah.sch.id"
            aria-invalid={Boolean(errors.admin_email)}
            {...register("admin_email")}
          />
          {errors.admin_email && (
            <p className="text-danger text-xs font-medium">{errors.admin_email.message}</p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-password">Kata Sandi</Label>
        <div className="relative flex items-center">
          <Input
            id="register-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Minimal 8 karakter"
            className="pr-10"
            aria-invalid={Boolean(errors.password)}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            className="text-text-secondary hover:text-text-primary absolute right-2.5 cursor-pointer rounded p-1"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password && (
          <p className="text-danger text-xs font-medium">{errors.password.message}</p>
        )}
      </div>

      <Button type="submit" disabled={isSubmitting} className="mt-1 w-full">
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>Ajukan Uji Coba 30 Hari</span>
      </Button>
    </form>
  );
}
