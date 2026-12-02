"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowRight, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Format email tidak valid.")
    .max(255, "Email maksimal 255 karakter."),
  password: z
    .string()
    .min(1, "Kata sandi wajib diisi.")
    .max(128, "Kata sandi maksimal 128 karakter."),
});

type SignInFormValues = z.infer<typeof signInSchema>;

interface BetterAuthErrorResponse {
  message?: string;
  code?: string;
  error?: {
    message?: string;
  };
}

function mapSignInErrorMessage(payload: BetterAuthErrorResponse | null, status: number): string {
  if (status === 429) {
    return (
      payload?.error?.message ?? "Terlalu banyak percobaan masuk. Silakan coba beberapa menit lagi."
    );
  }

  const raw = payload?.error?.message ?? payload?.message ?? "";
  const normalized = raw.toLowerCase();

  if (
    normalized.includes("invalid email or password") ||
    normalized.includes("invalid credentials")
  ) {
    return "Email atau kata sandi tidak sesuai. Periksa kembali kredensial Anda.";
  }
  if (normalized.includes("user not found")) {
    return "Akun dengan email tersebut tidak ditemukan.";
  }
  if (normalized.includes("too many")) {
    return "Terlalu banyak percobaan masuk. Silakan coba beberapa saat lagi.";
  }

  return raw || "Gagal masuk ke ruang kerja. Silakan periksa email dan kata sandi Anda.";
}

/**
 * Staff sign-in form submitting to Better Auth POST /api/auth/sign-in/email.
 */
export function SignInForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [showResetHint, setShowResetHint] = React.useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (values: SignInFormValues) => {
    setServerError(null);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: values.email.trim().toLowerCase(),
          password: values.password,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as BetterAuthErrorResponse | null;
        setServerError(mapSignInErrorMessage(payload, response.status));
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
      className="flex flex-col gap-4"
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
        <Label htmlFor="signin-email">Email Staf / Admin</Label>
        <Input
          id="signin-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="budi.santoso@smpcahayanusantara.sch.id"
          aria-invalid={Boolean(errors.email)}
          {...register("email")}
        />
        {errors.email && <p className="text-danger text-xs font-medium">{errors.email.message}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="signin-password">Kata Sandi</Label>
          <button
            type="button"
            onClick={() => setShowResetHint((prev) => !prev)}
            className="text-brand cursor-pointer text-xs font-medium hover:underline"
          >
            Lupa kata sandi?
          </button>
        </div>
        <div className="relative flex items-center">
          <Input
            id="signin-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Masukkan kata sandi"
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
        {showResetHint && (
          <p className="border-hairline bg-subtle text-text-secondary rounded-md border px-3 py-2 text-xs">
            Hubungi Admin Sekolah Anda di menu <strong>Pengaturan → Guru &amp; Peran</strong> untuk
            pembaruan akses akun staf.
          </p>
        )}
      </div>

      <div className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-md border px-3.5 py-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="text-xs leading-relaxed font-medium text-pretty">
          1 email untuk semua peran — Admin Sekolah, Guru, dan Pengawas bisa berpindah peran
          langsung tanpa akun kedua.
        </p>
      </div>

      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        <span>Masuk ke Ruang Kerja</span>
        {!isSubmitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </form>
  );
}
