"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CheckCircle2, RefreshCw, School, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  INSTITUTION_TYPES,
  TENANT_LEVEL_OPTIONS,
  type InstitutionType,
  type TenantLevelOption,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";

export interface TenantSettingsResponse {
  tenant: {
    id: string;
    name: string;
    institution_type: InstitutionType;
    levels: TenantLevelOption[];
    npsn: string | null;
    address: string | null;
    principal_name: string | null;
    principal_nip: string | null;
    letterhead_logo_path: string | null;
    join_code: string | null;
    join_code_enabled: boolean;
    status: string;
  };
  academic_year: {
    id: string;
    label: string;
    active_semester: 1 | 2;
    is_current: boolean;
  } | null;
  letterhead_logo_url: string | null;
}

interface LogoUploadResponse {
  letterhead_logo_path: string;
  signed_url: string;
  expires_in_seconds: number;
}

const LEVEL_LABELS: Record<TenantLevelOption, string> = {
  SD: "SD / MI",
  SMP: "SMP / MTs",
  SMA: "SMA / MA",
  SMK: "SMK / MAK",
  BIMBEL: "Lembaga Kursus / Bimbel",
};

const identitasFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama sekolah atau lembaga minimal 3 karakter.")
    .max(160, "Nama sekolah atau lembaga maksimal 160 karakter."),
  institution_type: z.enum(INSTITUTION_TYPES),
  levels: z.array(z.enum(TENANT_LEVEL_OPTIONS)).min(1, "Pilih minimal satu jenjang pendidikan."),
  npsn: z
    .string()
    .trim()
    .refine((val) => val === "" || /^\d{8}$/.test(val), {
      message: "NPSN harus terdiri dari tepat 8 digit angka.",
    }),
  academic_year_label: z
    .string()
    .trim()
    .regex(/^\d{4}\/\d{4}$/, "Format tahun ajaran harus YYYY/YYYY (mis. 2026/2027)."),
  active_semester: z.union([z.literal(1), z.literal(2)]),
  address: z.string().trim().max(500, "Alamat maksimal 500 karakter."),
  principal_name: z
    .string()
    .trim()
    .refine((val) => val === "" || (val.length >= 2 && val.length <= 120), {
      message: "Nama kepala sekolah minimal 2 dan maksimal 120 karakter.",
    }),
  principal_nip: z.string().trim().max(64, "NIP kepala sekolah maksimal 64 karakter."),
  join_code_enabled: z.boolean(),
  join_code: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || (/^[A-Za-z0-9-]+$/.test(val) && val.length >= 4 && val.length <= 20),
      {
        message: "Kode gabung harus 4–20 karakter (huruf, angka, atau tanda hubung).",
      }
    ),
});

type IdentitasFormValues = z.infer<typeof identitasFormSchema>;

const ALLOWED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024;

function generateRandomJoinCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => chars[b % chars.length] ?? "A").join("");
  return `LOKA-${suffix}`;
}

/**
 * Tab `Identitas & Kop`: school profile form, academic year/semester, join code toggle,
 * letterhead logo upload, and live A4 letterhead preview using Instrument Serif.
 */
export function IdentitasKopTab() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [saveSuccess, setSaveSuccess] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const [logoUrlOverride, setLogoUrlOverride] = React.useState<string | null>(null);

  const settingsQuery = useQuery({
    queryKey: ["tenant-settings"],
    queryFn: () => fetchApiJson<TenantSettingsResponse>("/api/v1/tenant/settings"),
  });

  const form = useForm<IdentitasFormValues>({
    resolver: zodResolver(identitasFormSchema),
    defaultValues: {
      name: "",
      institution_type: "SEKOLAH",
      levels: ["SMP"],
      npsn: "",
      academic_year_label: "2026/2027",
      active_semester: 1,
      address: "",
      principal_name: "",
      principal_nip: "",
      join_code_enabled: false,
      join_code: "",
    },
  });

  React.useEffect(() => {
    if (!settingsQuery.data) return;
    const { tenant, academic_year } = settingsQuery.data;
    form.reset({
      name: tenant.name,
      institution_type: tenant.institution_type,
      levels: tenant.levels.length > 0 ? tenant.levels : ["SMP"],
      npsn: tenant.npsn ?? "",
      academic_year_label: academic_year?.label ?? "2026/2027",
      active_semester: academic_year?.active_semester ?? 1,
      address: tenant.address ?? "",
      principal_name: tenant.principal_name ?? "",
      principal_nip: tenant.principal_nip ?? "",
      join_code_enabled: tenant.join_code_enabled,
      join_code: tenant.join_code ?? "",
    });
  }, [settingsQuery.data, form]);

  const updateMutation = useMutation({
    mutationFn: async (values: IdentitasFormValues) => {
      return fetchApiJson<TenantSettingsResponse>("/api/v1/tenant/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name,
          institution_type: values.institution_type,
          levels: values.levels,
          npsn: values.npsn || null,
          address: values.address || null,
          principal_name: values.principal_name || null,
          principal_nip: values.principal_nip || null,
          join_code_enabled: values.join_code_enabled,
          join_code: values.join_code ? values.join_code.toUpperCase() : null,
          academic_year_label: values.academic_year_label,
          active_semester: values.active_semester,
        }),
      });
    },
    onSuccess: async (data) => {
      setSaveError(null);
      setSaveSuccess("Identitas sekolah dan kop surat berhasil disimpan.");
      queryClient.setQueryData(["tenant-settings"], data);
      await queryClient.invalidateQueries({ queryKey: ["tenant-me"] });
      router.refresh();
    },
    onError: (err) => {
      setSaveSuccess(null);
      setSaveError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan identitas sekolah."
      );
    },
  });

  const logoMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return fetchApiJson<LogoUploadResponse>("/api/v1/tenant/letterhead-logo", {
        method: "POST",
        body: formData,
      });
    },
    onSuccess: async (data) => {
      setLogoError(null);
      setLogoUrlOverride(data.signed_url);
      await queryClient.invalidateQueries({ queryKey: ["tenant-settings"] });
    },
    onError: (err) => {
      setLogoError(
        err instanceof ApiClientError ? err.message : "Gagal mengunggah logo kop surat sekolah."
      );
    },
  });

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setLogoError("Format file tidak didukung. Gunakan PNG, JPG, atau WebP.");
      return;
    }
    if (file.size > MAX_LOGO_SIZE_BYTES) {
      setLogoError("Ukuran file logo maksimal 2 MB.");
      return;
    }

    setLogoError(null);
    logoMutation.mutate(file);
  };

  const watched = form.watch();
  const activeLogoUrl = logoUrlOverride ?? settingsQuery.data?.letterhead_logo_url ?? null;

  const toggleLevel = (lvl: TenantLevelOption) => {
    const current = form.getValues("levels");
    if (current.includes(lvl)) {
      if (current.length === 1) return;
      form.setValue(
        "levels",
        current.filter((item) => item !== lvl),
        { shouldValidate: true, shouldDirty: true }
      );
    } else {
      form.setValue("levels", [...current, lvl], {
        shouldValidate: true,
        shouldDirty: true,
      });
    }
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="text-text-secondary py-8 text-sm">
        Memuat identitas sekolah &amp; konfigurasi kop surat...
      </div>
    );
  }

  if (settingsQuery.isError) {
    return (
      <div
        role="alert"
        className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
      >
        {settingsQuery.error instanceof ApiClientError
          ? settingsQuery.error.message
          : "Gagal memuat pengaturan sekolah."}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
          Identitas Sekolah &amp; Kop Surat Resmi
        </h1>
        <p className="text-text-secondary mt-1 text-sm leading-6">
          Data ini otomatis diisikan ke setiap unduhan Word/PDF Prota, RPM, Berita Acara Ujian, dan
          Analisis Butir Soal.
        </p>
      </header>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* Left: Form */}
        <Card className="lg:col-span-6">
          <CardContent className="p-6">
            <form
              onSubmit={form.handleSubmit((values) => {
                setSaveSuccess(null);
                setSaveError(null);
                updateMutation.mutate(values);
              })}
              className="flex flex-col gap-5"
              noValidate
            >
              {saveError && (
                <div
                  role="alert"
                  className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3.5 py-2.5 text-xs font-medium"
                >
                  {saveError}
                </div>
              )}

              {saveSuccess && (
                <div
                  role="status"
                  className="border-hairline bg-success-bg text-success-fg flex items-center gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saveSuccess}</span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="school-name">Nama Sekolah / Lembaga</Label>
                <Input
                  id="school-name"
                  {...form.register("name")}
                  aria-invalid={Boolean(form.formState.errors.name)}
                />
                {form.formState.errors.name && (
                  <p className="text-danger-fg text-xs">{form.formState.errors.name.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="institution-type">Jenis Instansi</Label>
                  <Select id="institution-type" {...form.register("institution_type")}>
                    <option value="SEKOLAH">Sekolah Formal</option>
                    <option value="BIMBEL">Lembaga Kursus / Bimbel</option>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="school-npsn">NPSN (8 digit, opsional)</Label>
                  <Input
                    id="school-npsn"
                    {...form.register("npsn")}
                    placeholder="20403185"
                    className="tabular-nums"
                    aria-invalid={Boolean(form.formState.errors.npsn)}
                  />
                  {form.formState.errors.npsn && (
                    <p className="text-danger-fg text-xs">{form.formState.errors.npsn.message}</p>
                  )}
                </div>
              </div>

              {/* Jenjang Checkboxes (SD, SMP, SMA, SMK, BIMBEL) */}
              <div className="flex flex-col gap-2">
                <Label>Jenjang Pendidikan</Label>
                <div className="flex flex-wrap gap-2">
                  {TENANT_LEVEL_OPTIONS.map((lvl) => {
                    const checked = watched.levels.includes(lvl);
                    return (
                      <label
                        key={lvl}
                        className={`border-hairline inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          checked
                            ? "border-brand bg-brand-tint text-brand-on-tint"
                            : "bg-elevated text-text-secondary hover:bg-subtle"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLevel(lvl)}
                          className="accent-brand h-3.5 w-3.5"
                        />
                        <span>{LEVEL_LABELS[lvl]}</span>
                      </label>
                    );
                  })}
                </div>
                {form.formState.errors.levels && (
                  <p className="text-danger-fg text-xs">{form.formState.errors.levels.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="academic-year">Tahun Ajaran Aktif</Label>
                  <Input
                    id="academic-year"
                    {...form.register("academic_year_label")}
                    placeholder="2026/2027"
                    className="tabular-nums"
                    aria-invalid={Boolean(form.formState.errors.academic_year_label)}
                  />
                  {form.formState.errors.academic_year_label && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.academic_year_label.message}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="active-semester">Semester Aktif</Label>
                  <Select
                    id="active-semester"
                    value={String(watched.active_semester)}
                    onChange={(e) =>
                      form.setValue("active_semester", e.target.value === "2" ? 2 : 1, {
                        shouldDirty: true,
                      })
                    }
                  >
                    <option value="1">Semester 1 (Ganjil)</option>
                    <option value="2">Semester 2 (Genap)</option>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="school-address">Alamat Lengkap</Label>
                <Input
                  id="school-address"
                  {...form.register("address")}
                  placeholder="Jl. Pendidikan No. 1, Kecamatan, Kota"
                />
                {form.formState.errors.address && (
                  <p className="text-danger-fg text-xs">{form.formState.errors.address.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="principal-name">Nama Kepala Sekolah</Label>
                  <Input
                    id="principal-name"
                    {...form.register("principal_name")}
                    placeholder="Drs. H. Hendra Wijaya, M.Pd."
                  />
                  {form.formState.errors.principal_name && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.principal_name.message}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="principal-nip">NIP Kepala Sekolah</Label>
                  <Input
                    id="principal-nip"
                    {...form.register("principal_nip")}
                    placeholder="19680514 199403 1 004"
                    className="tabular-nums"
                  />
                </div>
              </div>

              {/* Join Code Section */}
              <div className="border-hairline bg-subtle/50 flex flex-col gap-3 rounded-md border p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-text-primary text-[13px] font-semibold">
                      Kode Gabung Sekolah
                    </p>
                    <p className="text-text-secondary text-xs">
                      Izinkan guru bergabung mandiri melalui halaman daftar dengan kode ini.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={watched.join_code_enabled}
                      onChange={(e) =>
                        form.setValue("join_code_enabled", e.target.checked, {
                          shouldDirty: true,
                        })
                      }
                      className="accent-brand h-4 w-4"
                    />
                    <span>{watched.join_code_enabled ? "Aktif" : "Nonaktif"}</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    {...form.register("join_code")}
                    placeholder="LOKA-8421"
                    className="font-mono uppercase tabular-nums"
                    aria-label="Kode Gabung Sekolah"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      form.setValue("join_code", generateRandomJoinCode(), {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                    className="shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Acak Kode</span>
                  </Button>
                </div>
                {form.formState.errors.join_code && (
                  <p className="text-danger-fg text-xs">
                    {form.formState.errors.join_code.message}
                  </p>
                )}
              </div>

              {/* Logo Upload */}
              <div className="flex flex-col gap-1.5">
                <Label>Logo Sekolah (Kop Surat)</Label>
                <div className="border-hairline bg-subtle/50 flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                  <div className="flex items-center gap-3">
                    <div className="border-hairline bg-elevated flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border">
                      {activeLogoUrl ? (
                        <Image
                          src={activeLogoUrl}
                          alt="Logo kop surat sekolah"
                          width={48}
                          height={48}
                          unoptimized
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <School className="text-brand h-6 w-6" aria-hidden="true" />
                      )}
                    </div>
                    <div className="flex flex-col">
                      <span className="text-text-primary text-[13px] font-medium">
                        {activeLogoUrl ? "Logo kop surat tersimpan" : "Belum ada logo diunggah"}
                      </span>
                      <span className="text-text-secondary text-xs tabular-nums">
                        PNG, JPG, atau WebP · Maks. 2 MB
                      </span>
                    </div>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="sr-only"
                    aria-label="Pilih berkas logo kop surat"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={logoMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{logoMutation.isPending ? "Mengunggah..." : "Unggah Logo"}</span>
                  </Button>
                </div>
                {logoError && (
                  <p role="alert" className="text-danger-fg text-xs">
                    {logoError}
                  </p>
                )}
              </div>

              <div className="pt-1">
                <Button type="submit" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? "Menyimpan..." : "Simpan Identitas Sekolah"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Right: Live A4 Print-Style Letterhead Preview */}
        <aside className="flex flex-col gap-3 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-text-secondary text-[13px] font-medium">
              Pratinjau Kop Surat A4 (Cetak PDF)
            </span>
            <Badge variant="success">Siap Cetak</Badge>
          </div>

          <div className="border-hairline bg-subtle rounded-lg border p-4 sm:p-6">
            <Card className="mx-auto flex aspect-[210/297] w-full max-w-[595px] shadow-none">
              <CardContent className="flex flex-1 flex-col gap-6 p-8">
                {/* Formal School Letterhead Header using Instrument Serif */}
                <div className="border-text-primary flex items-center gap-4 border-b-2 pb-4">
                  <div className="border-hairline bg-subtle flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border">
                    {activeLogoUrl ? (
                      <Image
                        src={activeLogoUrl}
                        alt="Pratinjau logo kop surat"
                        width={64}
                        height={64}
                        unoptimized
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <School className="text-brand h-8 w-8" aria-hidden="true" />
                    )}
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-text-secondary font-serif text-sm tracking-wide uppercase">
                      {watched.institution_type === "BIMBEL"
                        ? "LEMBAGA PENDIDIKAN & BIMBINGAN BELAJAR"
                        : "PEMERINTAH / YAYASAN PENDIDIKAN"}
                    </p>
                    <h2 className="text-text-primary font-serif text-2xl leading-7 tracking-tight uppercase">
                      {watched.name.trim() || "NAMA SEKOLAH"}
                    </h2>
                    <p className="text-text-secondary mt-0.5 text-xs tabular-nums">
                      {watched.npsn ? `NPSN: ${watched.npsn} · ` : ""}
                      {watched.address.trim() || "Alamat sekolah belum diisi"}
                    </p>
                  </div>
                </div>

                {/* Sample Print Body */}
                <div className="flex flex-col gap-3">
                  <div className="text-center">
                    <p className="text-text-primary text-sm font-semibold">
                      BERITA ACARA &amp; ANALISIS BUTIR SOAL
                    </p>
                    <p className="text-text-secondary text-xs tabular-nums">
                      Tahun Ajaran {watched.academic_year_label || "2026/2027"} · Semester{" "}
                      {watched.active_semester === 2 ? "Genap" : "Ganjil"}
                    </p>
                  </div>

                  <div className="border-hairline bg-canvas text-text-secondary flex flex-col gap-1.5 rounded border p-3 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <span>Jenjang Terdaftar</span>
                      <span className="text-text-primary font-medium">
                        {watched.levels.join(", ") || "SMP"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Status Kode Gabung</span>
                      <span className="text-text-primary font-medium">
                        {watched.join_code_enabled && watched.join_code
                          ? `Aktif (${watched.join_code.toUpperCase()})`
                          : "Nonaktif"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Signature Block */}
                <div className="flex justify-end pt-4">
                  <div className="flex flex-col gap-1 text-left">
                    <p className="text-text-secondary text-xs">Mengetahui,</p>
                    <p className="text-text-secondary mb-8 text-xs">Kepala Sekolah / Pimpinan,</p>
                    <p className="text-text-primary text-[13px] font-semibold underline">
                      {watched.principal_name.trim() || "Nama Kepala Sekolah"}
                    </p>
                    <p className="text-text-secondary text-xs tabular-nums">
                      NIP. {watched.principal_nip.trim() || "—"}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </aside>
      </div>
    </div>
  );
}
