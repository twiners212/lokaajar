"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ChevronDown, Eye, EyeOff, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { EditorialSectionBadge } from "@/components/public/editorial-section-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { TENANT_LEVEL_OPTIONS } from "@/db/schema/types";
import { useEditorialGsap } from "@/lib/gsap";
import { validatePasswordStrength } from "@/modules/identity-tenant/password-policy";

const LEVEL_LABELS: Record<(typeof TENANT_LEVEL_OPTIONS)[number], string> = {
  SD: "SD/MI",
  SMP: "SMP/MTs",
  SMA: "SMA/MA",
  SMK: "SMK/MAK",
  BIMBEL: "Lembaga Kursus / Bimbel",
};

const landingTrialSchema = z
  .object({
    institution_name: z
      .string()
      .trim()
      .min(3, "Nama sekolah atau lembaga minimal 3 karakter.")
      .max(160, "Nama sekolah atau lembaga maksimal 160 karakter."),
    level: z.enum(TENANT_LEVEL_OPTIONS, {
      errorMap: () => ({ message: "Pilih jenjang pendidikan terlebih dahulu." }),
    }),
    city: z
      .string()
      .trim()
      .min(2, "Kota atau kabupaten minimal 2 karakter.")
      .max(160, "Kota atau kabupaten maksimal 160 karakter."),
    admin_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter.")
      .max(120, "Nama lengkap maksimal 120 karakter."),
    admin_email: z
      .string()
      .trim()
      .email("Format email admin tidak valid.")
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

type LandingTrialFormValues = z.infer<typeof landingTrialSchema>;

interface ApiErrorPayload {
  error?: {
    message?: string;
    details?: Array<{ field?: string; issue?: string }>;
  };
}

const FAQ_ITEMS = [
  {
    question: "Apakah siswa perlu instal aplikasi?",
    answer:
      "Tidak. Siswa cukup membuka browser di ponsel dan memindai QR atau memasukkan kode sesi dari guru tanpa perlu membuat akun.",
    defaultOpen: true,
  },
  {
    question: "Bagaimana jika sinyal siswa putus saat ujian?",
    answer:
      "Jawaban tersimpan otomatis di penyimpanan lokal IndexedDB pada ponsel siswa dan langsung tersinkron saat koneksi kembali.",
    defaultOpen: false,
  },
  {
    question: "Apakah ada tagihan otomatis setelah 30 hari?",
    answer:
      "Tidak ada tagihan otomatis. Sekolah hanya berlangganan jika memilih paket yang sesuai setelah masa uji coba berakhir.",
    defaultOpen: false,
  },
] as const;

/**
 * Trial registration card wired to POST /api/v1/tenants/register alongside compact FAQ accordion.
 */
export function TrialAndFaqSection() {
  const router = useRouter();
  const sectionRef = React.useRef<HTMLElement>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".trial-reveal", {
      y: 16,
      opacity: 0,
      duration: 0.5,
      ease: "power2.out",
      stagger: 0.1,
      immediateRender: false,
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: sectionRef.current,
        start: "top 85%",
        once: true,
      },
    });
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LandingTrialFormValues>({
    resolver: zodResolver(landingTrialSchema),
    defaultValues: {
      institution_name: "",
      city: "",
      admin_name: "",
      admin_email: "",
      password: "",
    },
  });

  const onSubmit = async (values: LandingTrialFormValues) => {
    setServerError(null);
    try {
      const response = await fetch("/api/v1/tenants/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          institution_name: values.institution_name,
          institution_type: values.level === "BIMBEL" ? "BIMBEL" : "SEKOLAH",
          levels: [values.level],
          address: values.city,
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
            "Pendaftaran gagal. Silakan periksa kembali data Anda."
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
    <section id="uji-coba" ref={sectionRef} className="bg-canvas">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col items-start gap-3">
          <EditorialSectionBadge number="05" label="Uji Coba & Tanya Jawab" />
          <p className="text-text-secondary max-w-2xl text-[15px] leading-relaxed">
            Aktifkan ruang kerja sekolah Anda dalam hitungan menit tanpa kartu kredit, atau pelajari
            hal teknis yang paling sering ditanyakan.
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="trial-reveal border-hairline bg-elevated rounded-lg border p-6 shadow-none sm:p-8 lg:col-span-7">
            <h2 className="text-text-primary mb-2 text-2xl font-semibold tracking-tight">
              Coba Gratis 30 Hari untuk Sekolah Anda
            </h2>
            <p className="text-text-secondary mb-6 text-[15px] leading-relaxed">
              Aktifkan akun Admin Sekolah melalui email. Tanpa kartu kredit dan tanpa tagihan
              otomatis setelah masa uji coba berakhir.
            </p>

            {serverError && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg mb-5 flex items-start gap-2.5 rounded-md border px-4 py-3 text-sm font-medium"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <form
              method="post"
              onSubmit={handleSubmit(onSubmit)}
              className="flex flex-col gap-4"
              noValidate
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="landing-institution-name">Nama Sekolah/Lembaga</Label>
                <Input
                  id="landing-institution-name"
                  type="text"
                  placeholder="mis. SMP Negeri 1 Yogyakarta"
                  className="min-h-11"
                  aria-invalid={Boolean(errors.institution_name)}
                  {...register("institution_name")}
                />
                {errors.institution_name && (
                  <p className="text-danger text-xs font-medium">
                    {errors.institution_name.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="landing-level">Jenjang</Label>
                  <Select
                    id="landing-level"
                    defaultValue=""
                    className="min-h-11"
                    aria-invalid={Boolean(errors.level)}
                    {...register("level")}
                  >
                    <option value="" disabled>
                      Pilih jenjang
                    </option>
                    {TENANT_LEVEL_OPTIONS.map((level) => (
                      <option key={level} value={level}>
                        {LEVEL_LABELS[level]}
                      </option>
                    ))}
                  </Select>
                  {errors.level && (
                    <p className="text-danger text-xs font-medium">{errors.level.message}</p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="landing-city">Kota/Kabupaten</Label>
                  <Input
                    id="landing-city"
                    type="text"
                    placeholder="mis. Kota Yogyakarta"
                    className="min-h-11"
                    aria-invalid={Boolean(errors.city)}
                    {...register("city")}
                  />
                  {errors.city && (
                    <p className="text-danger text-xs font-medium">{errors.city.message}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="landing-admin-name">Nama Lengkap</Label>
                  <Input
                    id="landing-admin-name"
                    type="text"
                    placeholder="mis. Drs. Ahmad Fauzi"
                    className="min-h-11"
                    aria-invalid={Boolean(errors.admin_name)}
                    {...register("admin_name")}
                  />
                  {errors.admin_name && (
                    <p className="text-danger text-xs font-medium">{errors.admin_name.message}</p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="landing-admin-email">Email Admin</Label>
                  <Input
                    id="landing-admin-email"
                    type="email"
                    inputMode="email"
                    placeholder="admin@sekolah.sch.id"
                    className="min-h-11"
                    aria-invalid={Boolean(errors.admin_email)}
                    {...register("admin_email")}
                  />
                  {errors.admin_email && (
                    <p className="text-danger text-xs font-medium">{errors.admin_email.message}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="landing-password">Kata Sandi Admin</Label>
                <div className="relative flex items-center">
                  <Input
                    id="landing-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Minimal 8 karakter"
                    autoComplete="new-password"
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

              <div className="pt-2">
                <Button
                  type="submit"
                  size="lg"
                  disabled={isSubmitting}
                  className="min-h-11 w-full sm:w-auto"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>Ajukan Uji Coba Gratis</span>
                </Button>
              </div>
            </form>
          </div>

          <div id="tanya-jawab" className="trial-reveal flex flex-col gap-4 lg:col-span-5">
            <h2 className="text-text-primary text-2xl font-semibold tracking-tight">Tanya Jawab</h2>
            <div className="border-hairline bg-elevated divide-hairline divide-y overflow-hidden rounded-lg border shadow-none">
              {FAQ_ITEMS.map((item) => (
                <details key={item.question} className="group" open={item.defaultOpen}>
                  <summary className="text-text-primary hover:bg-subtle/40 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-base font-semibold transition-colors duration-150">
                    <span>{item.question}</span>
                    <ChevronDown
                      className="text-text-secondary h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="text-text-secondary px-5 pb-4 text-[15px] leading-relaxed">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
