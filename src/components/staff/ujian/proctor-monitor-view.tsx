"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  KeyRound,
  Lock,
  LockOpen,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  UserX,
  WifiOff,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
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
import { TableCell, TableHead } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { MonitorParticipantState } from "@/modules/exam-engine/state-machine";
import { ApiClientError, fetchApiJson } from "../providers";
import {
  EXAM_SESSION_STATUS_LABELS,
  EXAM_SESSION_STATUS_VARIANTS,
  formatTimeHms,
  MONITOR_STATE_LABELS,
  PROCTOR_LOG_EVENT_LABELS,
  type ExamMonitorParticipant,
  type ExamMonitorResponse,
  type RotateTokenResponse,
} from "./types";

type MonitorFilterKey =
  "all" | "working" | "away" | "locked" | "poor_signal" | "submitted" | "not_started_or_absent";

type PendingConfirmAction =
  | { kind: "force-submit"; participant: ExamMonitorParticipant }
  | { kind: "reset-device"; participant: ExamMonitorParticipant }
  | { kind: "mark-absent"; participant: ExamMonitorParticipant };

export interface ProctorMonitorViewProps {
  sessionId: string;
}

function getParticipantBadgeVariant(
  state: MonitorParticipantState
): "brand" | "warning" | "danger" | "success" | "outline" | "default" {
  switch (state) {
    case "working":
      return "brand";
    case "away":
    case "poor_signal":
      return "warning";
    case "locked":
      return "danger";
    case "submitted":
      return "success";
    case "absent":
      return "default";
    default:
      return "outline";
  }
}

function renderStateIcon(state: MonitorParticipantState) {
  switch (state) {
    case "working":
      return <Edit3 className="h-3 w-3" aria-hidden="true" />;
    case "away":
      return <ExternalLink className="h-3 w-3" aria-hidden="true" />;
    case "locked":
      return <Lock className="h-3 w-3" aria-hidden="true" />;
    case "poor_signal":
      return <WifiOff className="h-3 w-3" aria-hidden="true" />;
    case "submitted":
      return <CheckCircle2 className="h-3 w-3" aria-hidden="true" />;
    case "absent":
      return <UserX className="h-3 w-3" aria-hidden="true" />;
    default:
      return <Clock className="h-3 w-3" aria-hidden="true" />;
  }
}

/**
 * SCR-08 Distraction-Free Fullscreen Live Proctor View (`FR-012`, `FR-013`).
 */
export function ProctorMonitorView({ sessionId }: ProctorMonitorViewProps) {
  const queryClient = useQueryClient();

  const [filter, setFilter] = React.useState<MonitorFilterKey>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  // Action dialogs state
  const [confirmAction, setConfirmAction] = React.useState<PendingConfirmAction | null>(null);
  const [actionNote, setActionNote] = React.useState("");
  const [extraTimeTarget, setExtraTimeTarget] = React.useState<ExamMonitorParticipant | null>(null);
  const [extraSeconds, setExtraSeconds] = React.useState<number>(300);
  const [extraNote, setExtraNote] = React.useState("");
  const [extraFormError, setExtraFormError] = React.useState<string | null>(null);

  const monitorQuery = useQuery({
    queryKey: ["exam-session-monitor", sessionId],
    queryFn: () => fetchApiJson<ExamMonitorResponse>(`/api/v1/exam-sessions/${sessionId}/monitor`),
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
  });

  const invalidateMonitor = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["exam-session-monitor", sessionId] });
  }, [queryClient, sessionId]);

  const unlockMutation = useMutation({
    mutationFn: async (participant: ExamMonitorParticipant) => {
      if (!participant.attempt_id) {
        throw new Error("Attempt ID tidak ditemukan.");
      }
      return fetchApiJson<{ attempt_id: string; status: string }>(
        `/api/v1/exam-sessions/${sessionId}/attempts/${participant.attempt_id}/unlock`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }
      );
    },
    onSuccess: async (_data, participant) => {
      setActionError(null);
      setActionNotice(`Kunci ujian untuk ${participant.full_name} berhasil dibuka.`);
      await invalidateMonitor();
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal membuka kunci peserta ujian."
      );
    },
  });

  const confirmActionMutation = useMutation({
    mutationFn: async (params: { action: PendingConfirmAction; note: string }) => {
      const trimmedNote = params.note.trim();
      const body = JSON.stringify(trimmedNote ? { note: trimmedNote } : {});

      if (params.action.kind === "mark-absent") {
        return fetchApiJson(
          `/api/v1/exam-sessions/${sessionId}/students/${params.action.participant.student_id}/mark-absent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          }
        );
      }

      const attemptId = params.action.participant.attempt_id;
      if (!attemptId) {
        throw new Error("Peserta belum memulai ujian.");
      }

      const endpoint = params.action.kind === "force-submit" ? "force-submit" : "reset-device";
      return fetchApiJson(`/api/v1/exam-sessions/${sessionId}/attempts/${attemptId}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
    },
    onSuccess: async (_data, vars) => {
      setActionError(null);
      const name = vars.action.participant.full_name;
      if (vars.action.kind === "force-submit") {
        setActionNotice(`Ujian ${name} berhasil dikumpulkan paksa.`);
      } else if (vars.action.kind === "reset-device") {
        setActionNotice(`Ikatan perangkat untuk ${name} berhasil direset.`);
      } else {
        setActionNotice(`${name} ditandai tidak hadir.`);
      }
      setConfirmAction(null);
      setActionNote("");
      await invalidateMonitor();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menjalankan tindakan.");
      setConfirmAction(null);
    },
  });

  const extraTimeMutation = useMutation({
    mutationFn: async (params: { attemptId: string; seconds: number; note: string }) => {
      return fetchApiJson(
        `/api/v1/exam-sessions/${sessionId}/attempts/${params.attemptId}/extra-time`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            extra_time_seconds: params.seconds,
            note: params.note.trim(),
          }),
        }
      );
    },
    onSuccess: async () => {
      setActionError(null);
      setExtraFormError(null);
      if (extraTimeTarget) {
        setActionNotice(
          `Tambahan waktu ${extraSeconds} detik berhasil diberikan kepada ${extraTimeTarget.full_name}.`
        );
      }
      setExtraTimeTarget(null);
      setExtraNote("");
      await invalidateMonitor();
    },
    onError: (err) => {
      setExtraFormError(
        err instanceof ApiClientError ? err.message : "Gagal menambah waktu darurat."
      );
    },
  });

  const rotateTokenMutation = useMutation({
    mutationFn: async () => {
      return fetchApiJson<RotateTokenResponse>(`/api/v1/exam-sessions/${sessionId}/rotate-token`, {
        method: "POST",
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionNotice(`Token sesi baru diterbitkan: ${data.active_token}`);
      await invalidateMonitor();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal memutar token sesi.");
    },
  });

  const data = monitorQuery.data;
  const participants = React.useMemo(() => data?.participants ?? [], [data?.participants]);

  const lockedParticipants = React.useMemo(
    () => participants.filter((p) => p.monitor_state === "locked" || p.attempt_status === "LOCKED"),
    [participants]
  );

  const filteredParticipants = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return participants.filter((p) => {
      if (q && !p.full_name.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === "all") return true;
      if (filter === "not_started_or_absent") {
        return p.monitor_state === "not_started" || p.monitor_state === "absent";
      }
      return p.monitor_state === filter;
    });
  }, [participants, filter, searchQuery]);

  if (monitorQuery.isLoading) {
    return (
      <div className="bg-canvas flex min-h-screen items-center justify-center p-6">
        <p className="text-text-secondary text-sm">Memuat layar pantau pengawas...</p>
      </div>
    );
  }

  if (monitorQuery.isError || !data) {
    return (
      <div className="bg-canvas flex min-h-screen flex-col items-center justify-center gap-4 p-6">
        <p className="text-danger-fg text-sm">
          {monitorQuery.error instanceof ApiClientError
            ? monitorQuery.error.message
            : "Gagal memuat data pemantauan sesi ujian."}
        </p>
        <Link
          href="/ujian"
          className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Daftar Ujian</span>
        </Link>
      </div>
    );
  }

  const { exam_session: session, metrics, recent_logs: recentLogs } = data;
  const lastUpdatedText = formatTimeHms(
    monitorQuery.dataUpdatedAt > 0 ? new Date(monitorQuery.dataUpdatedAt) : data.server_time_utc
  );

  return (
    <div className="bg-canvas flex min-h-screen w-full flex-col">
      {/* Compact Distraction-Free Fullscreen Topbar */}
      <header className="border-hairline bg-elevated sticky top-0 z-30 w-full border-b px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Back Link + Session Metadata */}
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Link
              href="/ujian"
              className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Keluar Layar Penuh</span>
            </Link>

            <div className="border-hairline flex flex-wrap items-center gap-2 border-l pl-3">
              <h1 className="text-text-primary text-base font-semibold tracking-tight">
                {session.title}
                {session.room_label ? ` · ${session.room_label}` : ""}
              </h1>
              <Badge variant={EXAM_SESSION_STATUS_VARIANTS[session.status]}>
                {EXAM_SESSION_STATUS_LABELS[session.status]}
              </Badge>
              <Badge variant="brand" className="font-mono tabular-nums">
                Kode: {session.session_code}
              </Badge>
              {session.active_token && (
                <Badge variant="outline" className="font-mono tabular-nums">
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  <span>Token: {session.active_token}</span>
                </Badge>
              )}
            </div>
          </div>

          {/* Right: 10s Live Timestamp + Manual Refresh + Token Rotate + Theme */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="status"
              className="border-hairline bg-subtle flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs"
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  monitorQuery.isFetching ? "bg-warning animate-pulse" : "bg-success"
                )}
                aria-hidden="true"
              />
              <span className="text-text-secondary tabular-nums">
                Diperbarui setiap 10 dtk ·{" "}
                <strong className="text-text-primary">{lastUpdatedText}</strong>
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => monitorQuery.refetch()}
              disabled={monitorQuery.isFetching}
              data-testid="monitor-refresh-btn"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", monitorQuery.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              <span>Muat Ulang</span>
            </Button>

            {session.status === "OPEN" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rotateTokenMutation.isPending}
                onClick={() => rotateTokenMutation.mutate()}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.active_token ? "Putar Token" : "Buat Token"}</span>
              </Button>
            )}

            <ThemeToggle />
          </div>
        </div>

        {/* Sub-metadata strip */}
        <div className="text-text-secondary mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
          <span>{session.classroom_name}</span>
          <span>·</span>
          <span>{session.subject_name}</span>
          <span>·</span>
          <span>Durasi {session.duration_minutes} mnt</span>
          <span>·</span>
          <span>Tenggang {session.grace_window_sec} dtk</span>
          <span>·</span>
          <span>
            {session.strict_mode ? `Mode Ketat (${session.max_strikes}-Strike)` : "Standar"}
          </span>
          {session.proctor_name && (
            <>
              <span>·</span>
              <span>Pengawas: {session.proctor_name}</span>
            </>
          )}
        </div>
      </header>

      {/* Main Fluid Proctor Workspace */}
      <div className="flex w-full flex-1 flex-col gap-5 p-6">
        {/* Action Feedback Alerts */}
        {actionError && (
          <div
            role="alert"
            className="border-danger bg-danger-bg text-danger-fg flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-semibold underline"
            >
              Tutup
            </button>
          </div>
        )}

        {actionNotice && (
          <div
            role="status"
            className="border-success/40 bg-success-bg text-success-fg flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm"
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {actionNotice}
            </span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-xs font-semibold underline"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Row 1: 5-Metric Strip */}
        <section aria-label="Ringkasan status peserta ujian">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <button
              type="button"
              onClick={() => setFilter((prev) => (prev === "working" ? "all" : "working"))}
              className={cn(
                "border-hairline bg-elevated flex flex-col justify-between gap-2 rounded-lg border p-4 text-left transition-colors",
                filter === "working" && "border-brand ring-brand ring-1"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary text-xs font-medium">Mengerjakan</span>
                <Edit3 className="text-brand h-4 w-4" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-brand text-2xl font-bold">{metrics.working}</span>
                <span className="text-text-secondary text-xs">
                  dari {metrics.total_students} siswa
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFilter((prev) => (prev === "away" ? "all" : "away"))}
              className={cn(
                "flex flex-col justify-between gap-2 rounded-lg border p-4 text-left transition-colors",
                metrics.away > 0
                  ? "border-warning bg-warning-bg text-warning-fg"
                  : "border-hairline bg-elevated",
                filter === "away" && "ring-warning ring-1"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-xs font-medium",
                    metrics.away > 0 ? "text-warning-fg" : "text-text-secondary"
                  )}
                >
                  Di Luar Halaman
                </span>
                <ExternalLink
                  className={cn("h-4 w-4", metrics.away > 0 ? "text-warning-fg" : "text-warning")}
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span
                  className={cn(
                    "text-2xl font-bold",
                    metrics.away > 0 ? "text-warning-fg" : "text-text-primary"
                  )}
                >
                  {metrics.away}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    metrics.away > 0 ? "text-warning-fg" : "text-text-secondary"
                  )}
                >
                  Perlu pantauan
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFilter((prev) => (prev === "locked" ? "all" : "locked"))}
              className={cn(
                "flex flex-col justify-between gap-2 rounded-lg border p-4 text-left transition-colors",
                metrics.locked > 0
                  ? "border-danger bg-danger-bg text-danger-fg"
                  : "border-hairline bg-elevated",
                filter === "locked" && "ring-danger ring-1"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-xs font-medium",
                    metrics.locked > 0 ? "text-danger-fg" : "text-text-secondary"
                  )}
                >
                  Terkunci
                </span>
                <Lock
                  className={cn("h-4 w-4", metrics.locked > 0 ? "text-danger-fg" : "text-danger")}
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span
                  className={cn(
                    "text-2xl font-bold",
                    metrics.locked > 0 ? "text-danger-fg" : "text-text-primary"
                  )}
                >
                  {metrics.locked}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    metrics.locked > 0 ? "text-danger-fg" : "text-text-secondary"
                  )}
                >
                  Butuh buka kunci
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFilter((prev) => (prev === "poor_signal" ? "all" : "poor_signal"))}
              className={cn(
                "border-hairline bg-elevated flex flex-col justify-between gap-2 rounded-lg border p-4 text-left transition-colors",
                filter === "poor_signal" && "border-warning ring-warning ring-1"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary text-xs font-medium">Sinyal Bermasalah</span>
                <WifiOff className="text-warning h-4 w-4" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-warning text-2xl font-bold">{metrics.poor_signal}</span>
                <span className="text-text-secondary text-xs">Simpan lokal aktif</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFilter((prev) => (prev === "submitted" ? "all" : "submitted"))}
              className={cn(
                "border-hairline bg-elevated flex flex-col justify-between gap-2 rounded-lg border p-4 text-left transition-colors",
                filter === "submitted" && "border-success ring-success ring-1"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary text-xs font-medium">Selesai</span>
                <CheckCircle2 className="text-success h-4 w-4" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-success text-2xl font-bold">{metrics.submitted}</span>
                <span className="text-text-secondary text-xs">Jawaban terkirim</span>
              </div>
            </button>
          </div>
        </section>

        {/* Row 2: High-Priority "Perlu Tindakan" Panel */}
        {lockedParticipants.length > 0 && (
          <section
            aria-label="Perlu Tindakan"
            data-testid="proctor-action-required"
            className="border-danger bg-danger-bg text-danger-fg flex flex-col gap-3 rounded-lg border p-4"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold tabular-nums">
                Perlu Tindakan ({lockedParticipants.length} Siswa Terkunci)
              </h2>
            </div>

            <div className="flex flex-col gap-2.5">
              {lockedParticipants.map((participant) => (
                <div
                  key={participant.student_id}
                  className="border-danger/40 bg-elevated text-text-primary flex flex-col justify-between gap-3 rounded-md border p-3.5 lg:flex-row lg:items-center"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{participant.full_name}</span>
                      <Badge variant="danger">Terkunci (3-Strike)</Badge>
                    </div>
                    <p className="text-text-secondary text-xs tabular-nums">
                      Keluar halaman: {participant.strike_count}x · {participant.total_away_seconds}{" "}
                      dtk · Detak terakhir: {formatTimeHms(participant.last_heartbeat_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={unlockMutation.isPending}
                      onClick={() => unlockMutation.mutate(participant)}
                      data-testid={`unlock-btn-${participant.student_id}`}
                      className="min-h-11 sm:min-h-9"
                    >
                      <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Buka Kunci</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setActionNote("");
                        setConfirmAction({ kind: "force-submit", participant });
                      }}
                      className="min-h-11 sm:min-h-9"
                    >
                      <Send className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kumpulkan Paksa</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setActionNote("");
                        setConfirmAction({ kind: "reset-device", participant });
                      }}
                      className="min-h-11 sm:min-h-9"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset Perangkat</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setExtraSeconds(300);
                        setExtraNote("");
                        setExtraFormError(null);
                        setExtraTimeTarget(participant);
                      }}
                      className="min-h-11 sm:min-h-9"
                    >
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>+ Tambah Waktu Darurat</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Row 3: Live Participant Table */}
        <section
          aria-label="Daftar peserta ujian langsung"
          className="border-hairline bg-elevated overflow-hidden rounded-lg border"
        >
          {/* Filter Tabs & Search */}
          <div className="border-hairline flex flex-col justify-between gap-3 border-b p-4 lg:flex-row lg:items-center">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="tablist"
              aria-label="Filter status peserta"
            >
              {(
                [
                  { id: "all", label: `Semua (${metrics.total_students})` },
                  { id: "locked", label: `Terkunci (${metrics.locked})` },
                  { id: "away", label: `Di Luar Halaman (${metrics.away})` },
                  { id: "poor_signal", label: `Sinyal Bermasalah (${metrics.poor_signal})` },
                  { id: "working", label: `Mengerjakan (${metrics.working})` },
                  { id: "submitted", label: `Selesai (${metrics.submitted})` },
                  {
                    id: "not_started_or_absent",
                    label: `Belum Mulai / Absen (${metrics.not_started + metrics.absent})`,
                  },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={cn(
                      "rounded-md border px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors",
                      active
                        ? "border-brand/30 bg-brand-tint text-brand-on-tint font-semibold"
                        : "text-text-secondary hover:bg-subtle border-transparent"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama siswa..."
                aria-label="Cari nama siswa"
                className="pl-9"
              />
            </div>
          </div>

          {/* Mobile Stacked Participant Cards (<md) */}
          <div className="divide-hairline flex flex-col divide-y md:hidden">
            {filteredParticipants.length === 0 ? (
              <div className="text-text-secondary px-4 py-10 text-center text-sm">
                Tidak ada peserta pada filter yang dipilih.
              </div>
            ) : (
              filteredParticipants.map((p) => {
                const isLocked = p.monitor_state === "locked" || p.attempt_status === "LOCKED";
                const canAttemptActions =
                  Boolean(p.attempt_id) &&
                  p.attempt_status !== "SUBMITTED" &&
                  p.attempt_status !== "ABSENT" &&
                  p.attempt_status !== "NOT_STARTED";
                const canMarkAbsent = p.attempt_status === "NOT_STARTED" || p.attempt_id === null;

                return (
                  <article
                    key={p.student_id}
                    data-testid={`mobile-participant-card-${p.student_id}`}
                    className={cn(
                      "flex flex-col gap-3 p-4 transition-colors duration-150",
                      isLocked && "bg-danger-bg/35"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-text-primary truncate text-sm font-semibold">
                          {p.full_name}
                        </p>
                        {p.extra_time_seconds > 0 && (
                          <p className="text-info-fg text-xs font-medium tabular-nums">
                            +{p.extra_time_seconds} dtk tambahan waktu
                          </p>
                        )}
                      </div>
                      <Badge
                        variant={getParticipantBadgeVariant(p.monitor_state)}
                        className="shrink-0"
                      >
                        {renderStateIcon(p.monitor_state)}
                        <span>{MONITOR_STATE_LABELS[p.monitor_state]}</span>
                      </Badge>
                    </div>

                    <div className="border-hairline bg-subtle/40 grid grid-cols-3 gap-2 rounded-md border px-3 py-2 text-xs tabular-nums">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-text-secondary text-[11px]">Pelanggaran</span>
                        <span
                          className={cn(
                            "font-medium",
                            p.strike_count >= session.max_strikes
                              ? "text-danger-fg font-semibold"
                              : p.strike_count > 0
                                ? "text-warning-fg"
                                : "text-text-primary"
                          )}
                        >
                          {p.strike_count}x · {p.total_away_seconds} dtk
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-text-secondary text-[11px]">Detak Terakhir</span>
                        <span className="text-text-primary font-medium">
                          {formatTimeHms(p.last_heartbeat_at)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-text-secondary text-[11px]">
                          {p.attempt_status === "SUBMITTED" ? "Kumpul" : "Batas Waktu"}
                        </span>
                        <span className="text-text-primary font-medium">
                          {p.attempt_status === "SUBMITTED"
                            ? formatTimeHms(p.submitted_at)
                            : formatTimeHms(p.server_ends_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isLocked && p.attempt_id && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={unlockMutation.isPending}
                          onClick={() => unlockMutation.mutate(p)}
                          className="min-h-11"
                        >
                          <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Buka Kunci</span>
                        </Button>
                      )}

                      {canAttemptActions && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setActionNote("");
                              setConfirmAction({ kind: "force-submit", participant: p });
                            }}
                            className="min-h-11"
                          >
                            <span>Kumpulkan Paksa</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setActionNote("");
                              setConfirmAction({ kind: "reset-device", participant: p });
                            }}
                            className="min-h-11"
                          >
                            <span>Reset Perangkat</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setExtraSeconds(300);
                              setExtraNote("");
                              setExtraFormError(null);
                              setExtraTimeTarget(p);
                            }}
                            className="min-h-11"
                          >
                            <span>+ Tambah Waktu Darurat</span>
                          </Button>
                        </>
                      )}

                      {canMarkAbsent && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setActionNote("");
                            setConfirmAction({ kind: "mark-absent", participant: p });
                          }}
                          className="min-h-11"
                        >
                          <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tandai Tidak Hadir</span>
                        </Button>
                      )}

                      {p.attempt_status === "SUBMITTED" && (
                        <span className="text-success text-xs font-medium">Sudah Dikumpulkan</span>
                      )}
                      {p.attempt_status === "ABSENT" && (
                        <span className="text-text-secondary text-xs font-medium">Tidak Hadir</span>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          <div className="hidden w-full overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="bg-subtle border-hairline border-b">
                  <TableHead>Nama Siswa</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pelanggaran &amp; Keluar</TableHead>
                  <TableHead>Detak Terakhir</TableHead>
                  <TableHead>Batas Waktu</TableHead>
                  <TableHead className="text-right">Tindakan Pengawas</TableHead>
                </tr>
              </thead>
              <tbody className="divide-hairline divide-y">
                {filteredParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-text-secondary px-4 py-10 text-center text-sm">
                      Tidak ada peserta pada filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  filteredParticipants.map((p) => {
                    const isLocked = p.monitor_state === "locked" || p.attempt_status === "LOCKED";
                    const canAttemptActions =
                      Boolean(p.attempt_id) &&
                      p.attempt_status !== "SUBMITTED" &&
                      p.attempt_status !== "ABSENT" &&
                      p.attempt_status !== "NOT_STARTED";
                    const canMarkAbsent =
                      p.attempt_status === "NOT_STARTED" || p.attempt_id === null;

                    return (
                      <tr
                        key={p.student_id}
                        data-testid={`participant-row-${p.student_id}`}
                        className={cn(
                          "transition-colors duration-100",
                          isLocked ? "bg-danger-bg/35" : "hover:bg-subtle/50"
                        )}
                      >
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-text-primary font-semibold">{p.full_name}</span>
                            {p.extra_time_seconds > 0 && (
                              <span className="text-info-fg text-xs font-medium tabular-nums">
                                +{p.extra_time_seconds} dtk tambahan waktu
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell>
                          <Badge variant={getParticipantBadgeVariant(p.monitor_state)}>
                            {renderStateIcon(p.monitor_state)}
                            <span>{MONITOR_STATE_LABELS[p.monitor_state]}</span>
                          </Badge>
                        </TableCell>

                        <TableCell>
                          <span
                            className={cn(
                              "font-medium tabular-nums",
                              p.strike_count >= session.max_strikes
                                ? "text-danger-fg font-semibold"
                                : p.strike_count > 0
                                  ? "text-warning-fg"
                                  : "text-text-secondary"
                            )}
                          >
                            {p.strike_count}x · {p.total_away_seconds} dtk
                          </span>
                        </TableCell>

                        <TableCell>
                          <span className="text-text-primary tabular-nums">
                            {formatTimeHms(p.last_heartbeat_at)}
                          </span>
                        </TableCell>

                        <TableCell>
                          <span className="text-text-secondary tabular-nums">
                            {p.attempt_status === "SUBMITTED"
                              ? `Kumpul ${formatTimeHms(p.submitted_at)}`
                              : formatTimeHms(p.server_ends_at)}
                          </span>
                        </TableCell>

                        <TableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {isLocked && p.attempt_id && (
                              <Button
                                type="button"
                                size="sm"
                                disabled={unlockMutation.isPending}
                                onClick={() => unlockMutation.mutate(p)}
                              >
                                <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Buka Kunci</span>
                              </Button>
                            )}

                            {canAttemptActions && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setActionNote("");
                                    setConfirmAction({ kind: "force-submit", participant: p });
                                  }}
                                >
                                  <span>Kumpulkan Paksa</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setActionNote("");
                                    setConfirmAction({ kind: "reset-device", participant: p });
                                  }}
                                >
                                  <span>Reset Perangkat</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setExtraSeconds(300);
                                    setExtraNote("");
                                    setExtraFormError(null);
                                    setExtraTimeTarget(p);
                                  }}
                                >
                                  <span>+ Tambah Waktu Darurat</span>
                                </Button>
                              </>
                            )}

                            {canMarkAbsent && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setActionNote("");
                                  setConfirmAction({ kind: "mark-absent", participant: p });
                                }}
                              >
                                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Tandai Tidak Hadir</span>
                              </Button>
                            )}

                            {p.attempt_status === "SUBMITTED" && (
                              <span className="text-success text-xs font-medium">
                                Sudah Dikumpulkan
                              </span>
                            )}
                            {p.attempt_status === "ABSENT" && (
                              <span className="text-text-secondary text-xs font-medium">
                                Tidak Hadir
                              </span>
                            )}
                          </div>
                        </TableCell>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Proctor Activity Logs */}
        {recentLogs.length > 0 && (
          <Card>
            <CardHeader className="border-hairline border-b px-5 py-3.5">
              <CardTitle className="text-sm font-semibold">
                Log Pengawasan Terbaru ({recentLogs.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-hairline max-h-60 divide-y overflow-y-auto">
                {recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {PROCTOR_LOG_EVENT_LABELS[log.event_type] ?? log.event_type}
                      </Badge>
                      <span className="text-text-primary font-semibold">{log.student_name}</span>
                      {log.duration_seconds !== null && log.duration_seconds > 0 && (
                        <span className="text-text-secondary tabular-nums">
                          ({log.duration_seconds} dtk)
                        </span>
                      )}
                      {log.note && (
                        <span className="text-text-secondary">&ldquo;{log.note}&rdquo;</span>
                      )}
                    </div>
                    <span className="text-text-secondary tabular-nums">
                      {formatTimeHms(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Confirmation Dialog for Force Submit / Reset Device / Mark Absent */}
      <Dialog
        open={Boolean(confirmAction)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setConfirmAction(null);
            setActionNote("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirmAction?.kind === "force-submit"
                ? "Kumpulkan Paksa Ujian Siswa"
                : confirmAction?.kind === "reset-device"
                  ? "Reset Ikatan Perangkat Siswa"
                  : "Tandai Siswa Tidak Hadir"}
            </DialogTitle>
            <DialogDescription>
              {confirmAction?.kind === "force-submit" &&
                `Jawaban ${confirmAction.participant.full_name} yang sudah tersimpan akan langsung dikumpulkan dan dinilai.`}
              {confirmAction?.kind === "reset-device" &&
                `Siswa ${confirmAction.participant.full_name} akan diizinkan masuk kembali menggunakan perangkat pengganti.`}
              {confirmAction?.kind === "mark-absent" &&
                `${confirmAction.participant.full_name} akan dicatat sebagai tidak hadir (ABSENT) pada berita acara ujian.`}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-1.5">
            <Label htmlFor="proctor-action-note">Catatan Pengawas (Opsional)</Label>
            <Textarea
              id="proctor-action-note"
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              maxLength={500}
              placeholder="Contoh: Ponsel siswa mati mendadak dan pindah ke perangkat cadangan"
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmAction(null)}
              disabled={confirmActionMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant={confirmAction?.kind === "reset-device" ? "default" : "destructive"}
              disabled={!confirmAction || confirmActionMutation.isPending}
              onClick={() => {
                if (confirmAction) {
                  confirmActionMutation.mutate({ action: confirmAction, note: actionNote });
                }
              }}
              data-testid="confirm-proctor-action-btn"
            >
              {confirmActionMutation.isPending ? "Memproses..." : "Konfirmasi Tindakan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Extra Time Dialog (requires note >= 3 chars) */}
      <Dialog
        open={Boolean(extraTimeTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setExtraTimeTarget(null);
            setExtraFormError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>+ Tambah Waktu Darurat</DialogTitle>
            <DialogDescription>
              Berikan tambahan waktu ujian untuk{" "}
              <strong>{extraTimeTarget?.full_name ?? "siswa"}</strong>. Alasan wajib dicatat untuk
              audit berita acara.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!extraTimeTarget?.attempt_id) return;
              if (!Number.isFinite(extraSeconds) || extraSeconds < 1 || extraSeconds > 7200) {
                setExtraFormError("Tambahan waktu harus antara 1 hingga 7.200 detik.");
                return;
              }
              if (extraNote.trim().length < 3) {
                setExtraFormError("Alasan penambahan waktu wajib diisi minimal 3 karakter.");
                return;
              }
              setExtraFormError(null);
              extraTimeMutation.mutate({
                attemptId: extraTimeTarget.attempt_id,
                seconds: Math.floor(extraSeconds),
                note: extraNote,
              });
            }}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {extraFormError && (
              <div
                role="alert"
                className="border-danger bg-danger-bg text-danger-fg flex items-center gap-2 rounded-md border px-3 py-2 text-xs"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{extraFormError}</span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor="extra-time-seconds">Durasi Tambahan (Detik)</Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "+2 Menit", sec: 120 },
                  { label: "+5 Menit", sec: 300 },
                  { label: "+10 Menit", sec: 600 },
                  { label: "+15 Menit", sec: 900 },
                ].map((preset) => (
                  <Button
                    key={preset.sec}
                    type="button"
                    size="sm"
                    variant={extraSeconds === preset.sec ? "default" : "secondary"}
                    onClick={() => setExtraSeconds(preset.sec)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <Input
                id="extra-time-seconds"
                type="number"
                min={1}
                max={7200}
                value={extraSeconds}
                onChange={(e) => setExtraSeconds(Number(e.target.value))}
                className="tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="extra-time-note">Alasan Penambahan Waktu (Min. 3 Karakter) *</Label>
              <Textarea
                id="extra-time-note"
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                minLength={3}
                maxLength={500}
                required
                placeholder="Contoh: Gangguan listrik dan pergantian perangkat siswa"
                rows={3}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setExtraTimeTarget(null)}
                disabled={extraTimeMutation.isPending}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={extraTimeMutation.isPending}
                data-testid="confirm-extra-time-btn"
              >
                {extraTimeMutation.isPending ? "Menyimpan..." : "Simpan Tambahan Waktu"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
