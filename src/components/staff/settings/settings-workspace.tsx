"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { StaffRole } from "@/db/schema/types";
import { ApiClientError, fetchApiJson, ROLE_LABELS } from "../providers";
import { useStaffContext } from "../staff-shell";
import { GuruPeranTab } from "./guru-peran-tab";
import { IdentitasKopTab } from "./identitas-kop-tab";
import { KelasSiswaTab } from "./kelas-siswa-tab";
import { LanggananKuotaTab } from "./langganan-kuota-tab";
import { PrivasiDataTab } from "./privasi-data-tab";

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
    return <LanggananKuotaTab />;
  }

  if (activeTab === "privasi") {
    return <PrivasiDataTab />;
  }

  return <IdentitasKopTab />;
}
