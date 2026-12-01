"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CreditCard, Lock, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { StaffRole } from "@/db/schema/types";
import { ApiClientError, fetchApiJson, ROLE_LABELS } from "../providers";
import { useStaffContext } from "../staff-shell";
import { GuruPeranTab } from "./guru-peran-tab";
import { IdentitasKopTab } from "./identitas-kop-tab";
import { KelasSiswaTab } from "./kelas-siswa-tab";

function formatPeriodDate(iso: string | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

/**
 * SCR-03 School Settings workspace routing between Identitas & Kop, Guru & Peran,
 * Kelas & Siswa, Langganan & Kuota, and Privasi & Data.
 */
export function SettingsWorkspace() {
  const context = useStaffContext();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  const switchToAdminMutation = useMutation({
    mutationFn: () =>
      fetchApiJson<{ active_role: StaffRole }>("/api/v1/auth/switch-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "SCHOOL_ADMIN" }),
      }),
    onSuccess: async () => {
      setSwitchError(null);
      await queryClient.invalidateQueries({ queryKey: ["tenant-me"] });
      router.refresh();
    },
    onError: (err) => {
      setSwitchError(
        err instanceof ApiClientError ? err.message : "Gagal beralih ke peran Admin Sekolah."
      );
    },
  });

  if (context.user.active_role !== "SCHOOL_ADMIN") {
    const canSwitchToAdmin = context.user.available_roles.includes("SCHOOL_ADMIN");
    return (
      <Card className="mx-auto mt-6 max-w-xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Lock className="text-brand h-5 w-5" aria-hidden="true" />
            <span>Akses Pengaturan Sekolah</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-text-secondary text-sm leading-6">
            Menu Pengaturan Sekolah hanya dapat diakses saat peran aktif Anda adalah{" "}
            <strong className="text-text-primary">Admin Sekolah</strong>. Peran aktif Anda saat ini
            adalah{" "}
            <strong className="text-text-primary">{ROLE_LABELS[context.user.active_role]}</strong>.
          </p>

          {switchError && (
            <div
              role="alert"
              className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
            >
              {switchError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {canSwitchToAdmin && (
              <Button
                type="button"
                disabled={switchToAdminMutation.isPending}
                onClick={() => switchToAdminMutation.mutate()}
              >
                {switchToAdminMutation.isPending
                  ? "Mengalihkan Peran..."
                  : "Beralih ke Peran Admin Sekolah"}
              </Button>
            )}
            <Link href="/beranda">
              <Button type="button" variant="secondary">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Kembali ke Beranda</span>
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const activeTab = searchParams.get("tab") ?? "identitas";

  if (activeTab === "guru") {
    return <GuruPeranTab />;
  }

  if (activeTab === "kelas-siswa") {
    return <KelasSiswaTab />;
  }

  if (activeTab === "langganan") {
    const sub = context.subscription;
    return (
      <div className="flex flex-col gap-6">
        <header>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Langganan &amp; Kuota Sekolah
          </h1>
          <p className="text-text-secondary mt-1 text-sm leading-6">
            Ringkasan paket aktif, batas guru, kuota unit AI, dan kapasitas ujian serentak.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="flex flex-col gap-1 p-5">
              <span className="text-text-secondary text-xs font-medium">Paket Aktif</span>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-primary text-xl font-semibold">
                  {sub?.plan_name ?? "Uji Coba Gratis"}
                </span>
                <Badge variant="success">{sub?.status ?? "ACTIVE"}</Badge>
              </div>
              <span className="text-text-secondary mt-1 text-xs tabular-nums">
                Berlaku s.d. {formatPeriodDate(sub?.current_period_end)} · Tanpa perpanjangan
                otomatis
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-1 p-5">
              <span className="text-text-secondary text-xs font-medium">Sisa Kuota AI</span>
              <span className="text-text-primary text-xl font-semibold tabular-nums">
                {sub?.ai_units_balance ?? 0} / {sub?.monthly_ai_units ?? 0} unit
              </span>
              <span className="text-text-secondary mt-1 text-xs">
                1 unit = 1 dokumen kurikulum atau hingga 20 draf soal AI. Impor Excel = 0 unit AI.
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-1 p-5">
              <span className="text-text-secondary text-xs font-medium">
                Batas Guru &amp; Ujian
              </span>
              <span className="text-text-primary text-xl font-semibold tabular-nums">
                Maks. {sub?.max_teachers ?? 10} Guru · {sub?.max_concurrent_exam ?? 60} Siswa
              </span>
              <span className="text-text-secondary mt-1 text-xs">
                Kapasitas peserta ujian serentak per sesi sekolah.
              </span>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <CreditCard className="text-brand h-4 w-4" aria-hidden="true" />
              <span>Peningkatan Paket, Top-Up +100 AI &amp; Invoice/Kwitansi SPJ</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 text-sm">
            <p className="text-text-secondary leading-6">
              Transaksi peningkatan paket (Hemat Rp990.000/tahun, Standar Rp1.990.000/tahun, Sekolah
              Besar Rp3.490.000/tahun), top-up +100 unit AI (Rp25.000), serta unduhan PDF Surat
              Penawaran, Invoice, dan Kwitansi SPJ akan aktif penuh pada Milestone M6.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (activeTab === "privasi") {
    return (
      <div className="flex flex-col gap-6">
        <header>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Privasi &amp; Keamanan Data Sekolah (UU PDP)
          </h1>
          <p className="text-text-secondary mt-1 text-sm leading-6">
            Perlindungan data instansi dan peserta didik sesuai standar isolasi multi-tenant dan
            kepatuhan UU PDP / PP 33/2026.
          </p>
        </header>

        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <ShieldCheck className="text-success h-4 w-4" aria-hidden="true" />
              <span>Kontrol Keamanan Aktif pada Ruang Kerja Anda</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 p-5 text-sm">
            <div className="border-hairline bg-subtle/50 rounded-md border p-3.5">
              <p className="text-text-primary font-semibold">
                Isolasi Tingkat Baris (PostgreSQL FORCE RLS)
              </p>
              <p className="text-text-secondary mt-0.5 text-xs leading-5">
                Seluruh data sekolah (staf, kelas, mapel, siswa, dan berkas) terisolasi pada ID
                instansi <code className="tabular-nums">{context.tenant.id}</code> dengan penegakan
                RLS sisi server.
              </p>
            </div>
            <div className="border-hairline bg-subtle/50 rounded-md border p-3.5">
              <p className="text-text-primary font-semibold">
                Siswa Tanpa Akun &amp; Nol PII Siswa ke Penyedia AI
              </p>
              <p className="text-text-secondary mt-0.5 text-xs leading-5">
                Daftar siswa tidak memiliki akun login permanen dan tidak pernah dikirimkan ke model
                AI eksternal.
              </p>
            </div>
            <div className="border-hairline bg-subtle/50 rounded-md border p-3.5">
              <p className="text-text-primary font-semibold">
                Unduhan School DPA, Ekspor Arsip &amp; Penghapusan Data (Right to Erasure)
              </p>
              <p className="text-text-secondary mt-0.5 text-xs leading-5">
                Portal unduhan dokumen School DPA, ekspor arsip data sekolah lengkap, dan pengajuan
                penghapusan tenant tersedia pada Milestone M6.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <IdentitasKopTab />;
}
