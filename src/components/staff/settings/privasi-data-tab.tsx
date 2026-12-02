"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, FileText, ShieldCheck, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";

interface PendingDeletionEntry {
  tenant_id: string;
  status: "DELETION_PENDING";
  deletion_requested_at: string | null;
  deletion_scheduled_for: string | null;
}

interface DeletionStatusResponse {
  has_pending_deletion: boolean;
  pending_deletions: PendingDeletionEntry[];
}

function formatDateTimeId(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

/**
 * SCR-03 `Privasi & Data` tab (`SEC-006`, UU PDP): School DPA PDF download,
 * tenant JSON archive export, and 7-day Right to Erasure request & cancellation UI.
 */
export function PrivasiDataTab() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [exportingJson, setExportingJson] = React.useState(false);

  const deletionStatusQuery = useQuery({
    queryKey: ["tenant-deletion-status", context.tenant.id],
    queryFn: () => fetchApiJson<DeletionStatusResponse>("/api/v1/tenant/privacy/deletion-request"),
  });

  const requestDeletionMutation = useMutation({
    mutationFn: (payload: { password: string; reason: string | null }) =>
      fetchApiJson<{
        tenant_id: string;
        status: "DELETION_PENDING";
        deletion_scheduled_for: string;
      }>("/api/v1/tenant/privacy/deletion-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: async (data) => {
      setActionError(null);
      setDeleteDialogOpen(false);
      setPassword("");
      setReason("");
      setActionSuccess(
        `Permintaan penghapusan sekolah tercatat. Penghapusan permanen dijadwalkan pada ${formatDateTimeId(data.deletion_scheduled_for)} dan dapat dibatalkan selama masa tunggu 7 hari.`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-deletion-status"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal mengajukan penghapusan data sekolah."
      );
    },
  });

  const cancelDeletionMutation = useMutation({
    mutationFn: () =>
      fetchApiJson<{ tenant_id: string; status: "ACTIVE" }>(
        "/api/v1/tenant/privacy/deletion-cancel",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenant_id: context.tenant.id }),
        }
      ),
    onSuccess: async () => {
      setActionError(null);
      setActionSuccess("Permintaan penghapusan sekolah dibatalkan. Status sekolah kembali AKTIF.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-deletion-status"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal membatalkan penghapusan sekolah."
      );
    },
  });

  const handleExportArchiveJson = async () => {
    setActionError(null);
    setExportingJson(true);
    try {
      const response = await fetch("/api/v1/tenant/privacy/export?download=true", {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Gagal mengunduh arsip data sekolah.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `lokaajar-privacy-export-${context.tenant.id.slice(0, 8)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setActionSuccess("Arsip data sekolah (JSON) berhasil diunduh.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Gagal mengunduh arsip data sekolah.");
    } finally {
      setExportingJson(false);
    }
  };

  const pendingEntry = deletionStatusQuery.data?.pending_deletions.find(
    (entry) => entry.tenant_id === context.tenant.id
  );
  const hasPendingDeletion = Boolean(
    deletionStatusQuery.data?.has_pending_deletion && pendingEntry
  );

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
          Privasi &amp; Keamanan Data Sekolah (UU PDP)
        </h1>
        <p className="text-text-secondary mt-1 text-sm leading-6">
          Perlindungan data instansi dan peserta didik sesuai standar isolasi multi-tenant dan
          kepatuhan UU No. 27 Tahun 2022 (UU PDP) / PP No. 33 Tahun 2026.
        </p>
      </header>

      {actionSuccess && (
        <div
          role="status"
          className="border-hairline bg-success-bg text-success-fg flex items-start gap-2 rounded-md border px-4 py-3 text-sm font-medium"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-4 py-3 text-sm font-medium"
        >
          {actionError}
        </div>
      )}

      {/* Pending Deletion Banner */}
      {hasPendingDeletion && pendingEntry && (
        <Card className="border-danger">
          <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="text-danger-fg mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Badge variant="danger">DELETION_PENDING</Badge>
                  <span className="text-text-primary text-sm font-semibold">
                    Penghapusan Sekolah Dijadwalkan
                  </span>
                </div>
                <p className="text-text-secondary text-xs leading-5">
                  Diajukan pada {formatDateTimeId(pendingEntry.deletion_requested_at)}. Penghapusan
                  permanen akan dijalankan pada{" "}
                  <strong className="text-text-primary">
                    {formatDateTimeId(pendingEntry.deletion_scheduled_for)}
                  </strong>
                  . Anda masih dapat membatalkan selama jendela 7 hari.
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              disabled={cancelDeletionMutation.isPending}
              onClick={() => cancelDeletionMutation.mutate()}
            >
              {cancelDeletionMutation.isPending ? "Membatalkan..." : "Batalkan Penghapusan"}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* DPA & Data Portability Actions */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <FileText className="text-brand h-4 w-4" aria-hidden="true" />
              <span>School Data Processing Agreement (DPA)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col justify-between gap-4 p-5 text-sm">
            <p className="text-text-secondary text-xs leading-5">
              Unduh perjanjian pemrosesan data resmi antara sekolah (Pengendali Data) dan LokaAjar
              (Prosesor Data) sesuai UU PDP dan PP 33/2026 dalam format PDF.
            </p>
            <div>
              <a
                href="/api/v1/privacy/dpa-template?format=pdf"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button type="button" variant="secondary">
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Unduh School DPA (PDF)</span>
                </Button>
              </a>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Download className="text-brand h-4 w-4" aria-hidden="true" />
              <span>Ekspor Arsip Data Sekolah (Portabilitas)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col justify-between gap-4 p-5 text-sm">
            <p className="text-text-secondary text-xs leading-5">
              Ekspor seluruh data milik sekolah (kelas, siswa, dokumen kurikulum, bank soal, hasil
              ujian, nilai, &amp; riwayat transaksi) dalam format JSON terstruktur tanpa kredensial.
            </p>
            <div>
              <Button
                type="button"
                variant="secondary"
                disabled={exportingJson}
                onClick={() => void handleExportArchiveJson()}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{exportingJson ? "Menyiapkan Arsip..." : "Unduh Arsip Data (JSON)"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Active Safeguards */}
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
        </CardContent>
      </Card>

      {/* Right to Erasure Danger Zone */}
      <Card className="border-danger/40">
        <CardHeader className="border-hairline border-b px-5 py-4">
          <CardTitle className="text-danger-fg flex items-center gap-2 text-base font-semibold">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Penghapusan Data Sekolah (Right to Erasure)</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <p className="text-text-secondary max-w-2xl text-xs leading-5">
            Admin Sekolah berhak meminta penghapusan permanen seluruh data tenant beserta berkas
            penyimpanan. Sistem memberlakukan <strong>masa tunggu 7 hari</strong> (status{" "}
            <code>DELETION_PENDING</code>) sebelum penghapusan permanen dijalankan.
          </p>

          <Button
            type="button"
            variant="destructive"
            disabled={hasPendingDeletion}
            onClick={() => {
              setActionError(null);
              setPassword("");
              setReason("");
              setDeleteDialogOpen(true);
            }}
          >
            {hasPendingDeletion ? "Penghapusan Tertunda" : "Ajukan Penghapusan Sekolah"}
          </Button>
        </CardContent>
      </Card>

      {/* Password Confirmation Modal for Right to Erasure */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Penghapusan Data Sekolah</DialogTitle>
            <DialogDescription>
              Masukkan kata sandi akun Admin Sekolah Anda untuk memulai masa tunggu penghapusan 7
              hari.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestDeletionMutation.mutate({
                password,
                reason: reason.trim() || null,
              });
            }}
            className="mt-4 flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="deletion-confirm-password">Kata Sandi Admin Sekolah</Label>
              <Input
                id="deletion-confirm-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi Anda"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="deletion-reason">Alasan Penghapusan (Opsional)</Label>
              <Textarea
                id="deletion-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Akhir masa evaluasi / migrasi arsip sekolah"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDeleteDialogOpen(false)}>
                Batal
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={requestDeletionMutation.isPending || password.length === 0}
              >
                {requestDeletionMutation.isPending
                  ? "Memproses..."
                  : "Konfirmasi Penghapusan (7 Hari)"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
