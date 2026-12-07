"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Gamepad2, Play, Plus, Swords, Trash2, Trophy, Users } from "lucide-react";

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
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { GAME_MODES, GAME_SESSION_STATUSES, type GameMode } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import { GameLauncherDialog } from "./game-launcher-dialog";
import {
  formatGameDateTime,
  GAME_MODE_DESCRIPTIONS,
  GAME_MODE_LABELS,
  GAME_PLAY_MODE_LABELS,
  GAME_STATUS_LABELS,
  GAME_STATUS_VARIANTS,
  type GameSessionListResponse,
  type GameSessionSummaryItem,
} from "./types";

const MODE_ICON_MAP: Record<GameMode, React.ComponentType<{ className?: string }>> = {
  KUIS_SERENTAK: Trophy,
  TARIK_TAMBANG_TIM: Users,
  TANTANGAN_KELAS: Swords,
};

/**
 * SCR-11 Permainan Kelas lobby, 3-mode launcher, and session history workspace (`FR-016`).
 */
export function PermainanWorkspace() {
  const context = useStaffContext();
  const router = useRouter();
  const queryClient = useQueryClient();

  const canManageGames =
    context.user.active_role === "TEACHER" || context.user.active_role === "SCHOOL_ADMIN";

  const [modeFilter, setModeFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [launcherOpen, setLauncherOpen] = React.useState(false);
  const [launcherMode, setLauncherMode] = React.useState<GameMode>("KUIS_SERENTAK");
  const [deleteTarget, setDeleteTarget] = React.useState<GameSessionSummaryItem | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ["game-sessions", context.tenant.id, modeFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "50" });
      if (modeFilter) params.set("game_mode", modeFilter);
      if (statusFilter) params.set("status", statusFilter);
      return fetchApiJson<GameSessionListResponse>(`/api/v1/games/sessions?${params.toString()}`);
    },
    enabled: canManageGames,
  });

  const deleteMutation = useMutation({
    mutationFn: (sessionId: string) =>
      fetchApiJson<{ deleted_id: string }>(`/api/v1/games/sessions/${sessionId}`, {
        method: "DELETE",
      }),
    onSuccess: async () => {
      setActionError(null);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["game-sessions"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal menghapus sesi permainan."
      );
    },
  });

  if (!canManageGames) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle className="text-lg">Akses Permainan Kelas</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="text-text-secondary">
            Fitur Permainan Kelas hanya tersedia untuk peran <strong>Guru</strong> atau{" "}
            <strong>Admin Sekolah</strong>.
          </p>
          <div>
            <Link href="/beranda">
              <Button variant="secondary">Kembali ke Beranda</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const sessions = sessionsQuery.data?.game_sessions ?? [];

  const openLauncherWithMode = (mode: GameMode) => {
    setLauncherMode(mode);
    setLauncherOpen(true);
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Permainan Kelas Interaktif
          </h1>
          <p className="text-text-secondary mt-0.5 text-sm">
            Pilih salah satu dari 3 mode resmi berbasis Bank Soal Pilihan Ganda untuk proyektor
            kelas atau mode PR mandiri.
          </p>
        </div>

        <Button type="button" onClick={() => openLauncherWithMode("KUIS_SERENTAK")}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Buat Sesi Permainan</span>
        </Button>
      </header>

      {/* 3 Official Phase 1 MVP Modes */}
      <section
        aria-label="Tiga mode permainan resmi"
        className="grid grid-cols-1 gap-3.5 md:grid-cols-3"
      >
        {GAME_MODES.map((mode) => {
          const Icon = MODE_ICON_MAP[mode];
          return (
            <Card key={mode} className="flex flex-col justify-between">
              <CardContent className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="bg-brand-tint text-brand-on-tint flex h-8 w-8 shrink-0 items-center justify-center rounded-md">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h2 className="text-text-primary text-base font-semibold">
                      {GAME_MODE_LABELS[mode]}
                    </h2>
                  </div>
                  <p className="text-text-secondary text-xs leading-5">
                    {GAME_MODE_DESCRIPTIONS[mode]}
                  </p>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full justify-between"
                  onClick={() => openLauncherWithMode(mode)}
                >
                  <span>Luncurkan {GAME_MODE_LABELS[mode]}</span>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {actionError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-4 py-3 text-sm"
        >
          {actionError}
        </div>
      )}

      {/* Session History & Active Rooms */}
      <Card>
        <CardHeader className="border-hairline flex flex-col justify-between gap-3 space-y-0 border-b px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Gamepad2 className="text-brand h-4 w-4" aria-hidden="true" />
            <CardTitle className="text-base font-semibold">
              Daftar &amp; Riwayat Sesi Permainan
            </CardTitle>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Select
              aria-label="Filter mode permainan"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="h-9 w-44 text-xs"
            >
              <option value="">Semua Mode</option>
              {GAME_MODES.map((m) => (
                <option key={m} value={m}>
                  {GAME_MODE_LABELS[m]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter status sesi"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 w-40 text-xs"
            >
              <option value="">Semua Status</option>
              {GAME_SESSION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {GAME_STATUS_LABELS[st]}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {sessionsQuery.isLoading ? (
            <div className="text-text-secondary p-5 text-sm">Memuat daftar sesi permainan...</div>
          ) : sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-text-primary text-sm font-semibold">
                Belum ada sesi permainan kelas
              </p>
              <p className="text-text-secondary max-w-md text-xs leading-5">
                Klik tombol &ldquo;Buat Sesi Permainan&rdquo; atau pilih salah satu mode di atas
                untuk membuka ruang lobi proyektor.
              </p>
            </div>
          ) : (
            <div className="max-h-[210px] overflow-x-auto overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Judul &amp; Mode</TableHead>
                    <TableHead>Kode Ruang</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Peserta / Soal</TableHead>
                    <TableHead>Dibuat</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((session) => (
                    <TableRow key={session.id}>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="text-text-primary font-semibold">{session.title}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="brand">{GAME_MODE_LABELS[session.game_mode]}</Badge>
                            <Badge variant="outline">
                              {GAME_PLAY_MODE_LABELS[session.play_mode]}
                            </Badge>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="border-hairline bg-subtle text-text-primary inline-flex rounded border px-2 py-0.5 font-mono text-xs font-bold tracking-wider tabular-nums">
                          {session.room_code}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={GAME_STATUS_VARIANTS[session.status]}>
                          {GAME_STATUS_LABELS[session.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-text-secondary text-xs tabular-nums">
                        {session.participant_count ?? 0} peserta · {session.question_count} soal
                      </TableCell>
                      <TableCell className="text-text-secondary text-xs tabular-nums">
                        {formatGameDateTime(session.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link href={`/permainan/${session.id}`}>
                            <Button type="button" size="sm" variant="default">
                              <span>
                                {session.status === "FINISHED" ? "Lihat Ringkasan" : "Buka Arena"}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={session.status === "RUNNING"}
                            title={
                              session.status === "RUNNING"
                                ? "Akhiri sesi sebelum menghapus"
                                : "Hapus sesi permainan"
                            }
                            aria-label={`Hapus sesi ${session.title}`}
                            onClick={() => setDeleteTarget(session)}
                          >
                            <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <GameLauncherDialog
        open={launcherOpen}
        initialGameMode={launcherMode}
        onOpenChange={setLauncherOpen}
        onCreated={(created) => {
          router.push(`/permainan/${created.id}`);
        }}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Sesi Permainan?</DialogTitle>
            <DialogDescription>
              Sesi <strong>{deleteTarget?.title}</strong> ({deleteTarget?.room_code}) beserta
              seluruh skor dan jawaban peserta akan dihapus permanen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Hapus Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
