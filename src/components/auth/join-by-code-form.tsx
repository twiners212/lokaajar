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
import { validatePasswordStrength } from "@/modules/identity-tenant/password-policy";

const joinByCodeFormSchema = z
  .object({
    join_code: z
      .string()
      .trim()
      .min(4, "Kode gabung sekolah minimal 4 karakter.")
      .max(20, "Kode gabung sekolah maksimal 20 karakter.")
      .regex(/^[A-Za-z0-9-]+$/, "Kode gabung hanya boleh berisi huruf, angka, dan tanda hubung."),
    name: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter.")
      .max(120, "Nama lengkap maksimal 120 karakter."),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid.")
      .max(255, "Email maksimal 255 karakter."),
    nip_or_id: z.string().trim().max(64, "NIP/ID maksimal 64 karakter."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
  })
  .superRefine((values, ctx) => {
    const check = validatePasswordStrength(values.password, values.email);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["password"],
        message: check.message ?? "Kata sandi belum memenuhi kebijakan keamanan.",
      });
    }
  });

type JoinByCodeFormValues = z.infer<typeof joinByCodeFormSchema>;

interface ApiErrorPayload {
  error?: {
    message?: string;
    details?: Array<{ field?: string; issue?: string }>;
  };
}

/**
 * Teacher onboarding form using school join code wired to POST /api/v1/tenants/join-by-code.
 */
export function JoinByCodeForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<JoinByCodeFormValues>({
    resolver: zodResolver(joinByCodeFormSchema),
    defaultValues: {
      join_code: "",
      name: "",
      email: "",
      nip_or_id: "",
      password: "",
    },
  });

  const onSubmit = async (values: JoinByCodeFormValues) => {
    setServerError(null);
    try {
      const response = await fetch("/api/v1/tenants/join-by-code", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          join_code: values.join_code.trim().toUpperCase(),
          name: values.name,
          email: values.email.trim().toLowerCase(),
          password: values.password,
          nip_or_id: values.nip_or_id.trim() === "" ? null : values.nip_or_id.trim(),
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        const detailIssue = payload?.error?.details?.[0]?.issue;
        setServerError(
          detailIssue ??
            payload?.error?.message ??
            "Gagal bergabung dengan sekolah. Periksa kembali kode undangan dan data Anda."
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
        <Label htmlFor="join-code-input">Kode Undangan Sekolah</Label>
        <Input
          id="join-code-input"
          type="text"
          placeholder="mis. LOKA-SMPN1-2026"
          className="min-h-11 uppercase tabular-nums"
          aria-invalid={Boolean(errors.join_code)}
          {...register("join_code")}
        />
        {errors.join_code && (
          <p className="text-danger text-xs font-medium">{errors.join_code.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="join-name-input">Nama Lengkap Guru</Label>
          <Input
            id="join-name-input"
            type="text"
            placeholder="mis. Siti Rahma, S.Pd."
            className="min-h-11"
            aria-invalid={Boolean(errors.name)}
            {...register("name")}
          />
          {errors.name && <p className="text-danger text-xs font-medium">{errors.name.message}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="join-nip-input">NIP / ID Guru (Opsional)</Label>
          <Input
            id="join-nip-input"
            type="text"
            placeholder="Opsional (18 digit NIP)"
            className="min-h-11 tabular-nums"
            aria-invalid={Boolean(errors.nip_or_id)}
            {...register("nip_or_id")}
          />
          {errors.nip_or_id && (
            <p className="text-danger text-xs font-medium">{errors.nip_or_id.message}</p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="join-email-input">Email Guru</Label>
        <Input
          id="join-email-input"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="guru@smpcahayanusantara.sch.id"
          className="min-h-11"
          aria-invalid={Boolean(errors.email)}
          {...register("email")}
        />
        {errors.email && <p className="text-danger text-xs font-medium">{errors.email.message}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="join-password-input">Kata Sandi</Label>
        <div className="relative flex items-center">
          <Input
            id="join-password-input"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Minimal 8 karakter"
            className="min-h-11 pr-11"
            aria-invalid={Boolean(errors.password)}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            className="text-text-secondary hover:text-text-primary absolute right-0 flex h-11 w-11 cursor-pointer items-center justify-center rounded"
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

      <Button type="submit" disabled={isSubmitting} className="mt-1 min-h-11 w-full">
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>Gabung sebagai Guru</span>
      </Button>
    </form>
  );
}
