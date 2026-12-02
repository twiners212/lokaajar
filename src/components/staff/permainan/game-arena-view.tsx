"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Check,
  Copy,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipForward,
  Square,
  Swords,
  Trophy,
  Users,
} from "lucide-react";

import { SafeRichHtml } from "@/components/student/safe-rich-html";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { McqOptionKey } from "@/db/schema/types";
import { cn } from "@/lib/utils";
import {
  subscribeToGameRealtimeChannel,
  type GameStateChangedPayload,
  type ScoreDeltaUpdatePayload,
} from "@/modules/classroom-games/realtime";
import { ApiClientError, fetchApiJson } from "../providers";
import { QrSvg } from "../ujian/qr-svg";
import {
  GAME_MODE_LABELS,
  GAME_PLAY_MODE_LABELS,
  GAME_STATUS_LABELS,
  GAME_STATUS_VARIANTS,
  MCQ_OPTION_STYLES,
  type GameControlResponse,
  type GameSessionDetailResponse,
  type GameSessionSummaryResponse,
} from "./types";

function OptionShapeIcon({
  shape,
}: {
  shape: "circle" | "triangle" | "square" | "diamond" | "star";
}) {
  switch (shape) {
    case "circle":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
        </svg>
      );
    case "triangle":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,2 14,13 2,13" />
        </svg>
      );
    case "square":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" rx="1" />
        </svg>
      );
    case "diamond":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,1 15,8 8,15 1,8" />
        </svg>
      );
    case "star":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,1 10,6 15,6 11,9 12.5,14.5 8,11 3.5,14.5 5,9 1,6 6,6" />
        </svg>
      );
  }
}

function getBrowserRealtimeClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || url.includes("placeholder.supabase.co")) {
    return null;
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function computeSecondsLeft(roundEndsAtUtc: string | null): number | null {
  if (!roundEndsAtUtc) return null;
  const endMs = new Date(roundEndsAtUtc).getTime();
  if (Number.isNaN(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
}

export interface GameArenaViewProps {
  sessionId: string;
}

/**
 * SCR-11 Distraction-Free 16:9 1280x720 zero-scroll Classroom Game Projector & Summary Arena (`FR-016`).
 */
export function GameArenaView({ sessionId }: GameArenaViewProps) {
  const queryClient = useQueryClient();
  const stageRef = React.useRef<HTMLDivElement>(null);

  const [origin, setOrigin] = React.useState("");
  const [copiedField, setCopiedField] = React.useState<"code" | "url" | null>(null);
  const [projectorMode, setProjectorMode] = React.useState(true);
  const [realtimeConnected, setRealtimeConnected] = React.useState(false);
  const [controlError, setControlError] = React.useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState<number | null>(null);
  const [liveDelta, setLiveDelta] = React.useState<ScoreDeltaUpdatePayload | null>(null);
  const [splitAnsweredTeams, setSplitAnsweredTeams] = React.useState<{
    questionId: string;
    A?: { isCorrect: boolean; scoreAwarded: number };
    B?: { isCorrect: boolean; scoreAwarded: number };
  }>({ questionId: "" });

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const detailQuery = useQuery({
    queryKey: ["game-session-detail", sessionId],
    queryFn: () => fetchApiJson<GameSessionDetailResponse>(`/api/v1/games/sessions/${sessionId}`),
    refetchInterval: (query) => {
      const status = query.state.data?.game_session.status;
      return status === "FINISHED" ? false : 2500;
    },
  });

  const session = detailQuery.data?.game_session ?? null;
  const currentQuestion = detailQuery.data?.current_question ?? null;
  const participants = detailQuery.data?.participants ?? [];
  const isFinished = session?.status === "FINISHED";

  const summaryQuery = useQuery({
    queryKey: ["game-session-summary", sessionId],
    queryFn: () =>
      fetchApiJson<GameSessionSummaryResponse>(`/api/v1/games/sessions/${sessionId}/summary`),
    enabled: isFinished,
  });

  // Reset split-screen answered badges when question changes
  React.useEffect(() => {
    const qId = currentQuestion?.question_id ?? "";
    setSplitAnsweredTeams((prev) => (prev.questionId === qId ? prev : { questionId: qId }));
  }, [currentQuestion?.question_id]);

  const sessionRecordId = session?.id ?? null;
  const sessionStatus = session?.status ?? null;
  const sessionPlayMode = session?.play_mode ?? null;
  const sessionRoundEndsAtUtc = session?.round_ends_at_utc ?? null;

  // Live countdown timer from server round_ends_at_utc
  React.useEffect(() => {
    if (sessionStatus !== "RUNNING" || sessionPlayMode === "HOMEWORK") {
      setSecondsLeft(null);
      return;
    }
    setSecondsLeft(computeSecondsLeft(sessionRoundEndsAtUtc));
    const timer = window.setInterval(() => {
      setSecondsLeft(computeSecondsLeft(sessionRoundEndsAtUtc));
    }, 500);
    return () => window.clearInterval(timer);
  }, [sessionStatus, sessionPlayMode, sessionRoundEndsAtUtc]);

  // Supabase Realtime channel `lokaajar:game:{sessionId}` with automatic unsubscribe()
  React.useEffect(() => {
    if (!sessionRecordId || sessionStatus === "FINISHED") {
      setRealtimeConnected(false);
      return;
    }
    const client = getBrowserRealtimeClient();
    if (!client) {
      setRealtimeConnected(false);
      return;
    }

    const handle = subscribeToGameRealtimeChannel({
      client,
      sessionId,
      presence: {
        participant_id: `host-${sessionId}`,
        display_name: "Guru Host",
        team_side: null,
        is_host: true,
      },
      onPresenceSync: () => {
        setRealtimeConnected(true);
        void queryClient.invalidateQueries({ queryKey: ["game-session-detail", sessionId] });
      },
      onStateChanged: (_payload: GameStateChangedPayload) => {
        void queryClient.invalidateQueries({ queryKey: ["game-session-detail", sessionId] });
      },
      onScoreDelta: (payload: ScoreDeltaUpdatePayload) => {
        setLiveDelta(payload);
        void queryClient.invalidateQueries({ queryKey: ["game-session-detail", sessionId] });
      },
      onGameFinished: () => {
        setRealtimeConnected(false);
        void queryClient.invalidateQueries({ queryKey: ["game-session-detail", sessionId] });
        void queryClient.invalidateQueries({ queryKey: ["game-session-summary", sessionId] });
      },
      onAutoUnsubscribed: () => {
        setRealtimeConnected(false);
      },
    });

    return () => {
      void handle.unsubscribe();
      setRealtimeConnected(false);
    };
  }, [sessionRecordId, sessionStatus, sessionId, queryClient]);

  const controlMutation = useMutation({
    mutationFn: (payload: {
      action: "START" | "NEXT_QUESTION" | "PAUSE" | "RESUME" | "FINISH" | "SPLIT_SCREEN_ANSWER";
      team_side?: "A" | "B";
      question_id?: string;
      selected_key?: McqOptionKey;
    }) =>
      fetchApiJson<GameControlResponse>(`/api/v1/games/sessions/${sessionId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: async (data, variables) => {
      setControlError(null);
      if (variables.action === "SPLIT_SCREEN_ANSWER" && data.split_screen_result) {
        const res = data.split_screen_result;
        setSplitAnsweredTeams((prev) => ({
          ...prev,
          questionId: res.question_id,
          [res.team_side]: {
            isCorrect: res.is_correct,
            scoreAwarded: res.score_awarded,
          },
        }));
      }
      await queryClient.invalidateQueries({ queryKey: ["game-session-detail", sessionId] });
      if (data.game_session.status === "FINISHED") {
        await queryClient.invalidateQueries({ queryKey: ["game-session-summary", sessionId] });
      }
    },
    onError: (err) => {
      setControlError(
        err instanceof ApiClientError ? err.message : "Gagal memperbarui status permainan."
      );
    },
  });

  const handleToggleBrowserFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Browser fullscreen may be restricted in headless contexts
    }
  };

  const handleCopy = async (field: "code" | "url", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Clipboard API fallback
    }
  };

  if (detailQuery.isLoading) {
    return <div className="text-text-secondary p-8 text-sm">Memuat arena permainan...</div>;
  }

  if (detailQuery.isError || !session) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardContent className="flex flex-col gap-4 p-6">
          <p className="text-danger-fg text-sm font-semibold">
            {detailQuery.error instanceof ApiClientError
              ? detailQuery.error.message
              : "Sesi permainan tidak ditemukan."}
          </p>
          <Link href="/permainan">
            <Button variant="secondary">Kembali ke Permainan Kelas</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const relativeJoinUrl = `/main?code=${encodeURIComponent(session.room_code)}`;
  const fullJoinUrl = origin ? `${origin}${relativeJoinUrl}` : relativeJoinUrl;

  const tugState = detailQuery.data?.tug_of_war;
  const ropePos =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.rope_position
      : (tugState?.rope_position ?? 0);
  const teamAAvgPull =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.team_a_avg_pull
      : (tugState?.team_a_avg_pull ?? 0);
  const teamBAvgPull =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.team_b_avg_pull
      : (tugState?.team_b_avg_pull ?? 0);
  const teamACount =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.team_a_count
      : (tugState?.team_a_count ?? 0);
  const teamBCount =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.team_b_count
      : (tugState?.team_b_count ?? 0);
  const strongestPuller =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.strongest_puller
      : (tugState?.strongest_puller ?? null);

  const teamAPercent = Math.max(10, Math.min(90, Math.round(50 + ropePos / 2)));
  const teamBPercent = 100 - teamAPercent;

  const bossState =
    liveDelta?.game_mode === "TANTANGAN_KELAS"
      ? {
          boss_name: detailQuery.data?.coop_boss?.boss_name ?? "Penjaga Puncak Ilmu",
          boss_hp_current: liveDelta.boss_hp_current,
          boss_hp_max: liveDelta.boss_hp_max,
          boss_defeated: liveDelta.boss_defeated,
          last_hit_damage: liveDelta.last_hit_damage,
          is_critical: liveDelta.is_critical,
        }
      : detailQuery.data?.coop_boss
        ? {
            boss_name: detailQuery.data.coop_boss.boss_name,
            boss_hp_current: detailQuery.data.coop_boss.boss_hp_current,
            boss_hp_max: detailQuery.data.coop_boss.boss_hp_max,
            boss_defeated: detailQuery.data.coop_boss.boss_defeated,
            last_hit_damage: 0,
            is_critical: false,
          }
        : null;

  const bossHpPct =
    bossState && bossState.boss_hp_max > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((bossState.boss_hp_current / bossState.boss_hp_max) * 100))
        )
      : 0;

  const answeredCount = liveDelta?.game_mode === "KUIS_SERENTAK" ? liveDelta.answered_count : null;

  const summary = summaryQuery.data;

  // Post-game Summary View (`FINISHED`)
  if (isFinished) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand">{GAME_MODE_LABELS[session.game_mode]}</Badge>
              <Badge variant="default">Selesai</Badge>
              <span className="border-hairline bg-subtle rounded border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums">
                {session.room_code}
              </span>
            </div>
            <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
              Ringkasan Pasca-Permainan: {session.title}
            </h1>
          </div>

          <Link href="/permainan">
            <Button type="button" variant="secondary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Daftar Permainan</span>
            </Button>
          </Link>
        </div>

        {/* Mode Outcome Banner */}
        {session.game_mode === "TARIK_TAMBANG_TIM" && summary?.tug_of_war && (
          <Card>
            <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <span className="bg-brand-tint text-brand flex h-10 w-10 items-center justify-center rounded-md">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-text-primary text-base font-semibold">
                    {summary.tug_of_war.winner_team === "A"
                      ? "Pemenang: Tim Biru (Tim A)"
                      : summary.tug_of_war.winner_team === "B"
                        ? "Pemenang: Tim Zamrud (Tim B)"
                        : "Hasil Seri Seimbang"}
                  </p>
                  <p className="text-text-secondary text-xs tabular-nums">
                    Rata-rata Tarikan Tim Biru: {summary.tug_of_war.team_a_avg_pull} · Tim Zamrud:{" "}
                    {summary.tug_of_war.team_b_avg_pull}
                    {summary.tug_of_war.strongest_puller
                      ? ` · Penarik Terkuat: ${summary.tug_of_war.strongest_puller.display_name}`
                      : ""}
                  </p>
                </div>
              </div>
              <Badge variant="success" className="tabular-nums">
                Posisi Tali: {summary.tug_of_war.rope_position}
              </Badge>
            </CardContent>
          </Card>
        )}

        {session.game_mode === "TANTANGAN_KELAS" && summary?.coop_boss && (
          <Card>
            <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <span className="bg-success-bg text-success-fg flex h-10 w-10 items-center justify-center rounded-md">
                  <Swords className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-text-primary text-base font-semibold">
                    {summary.coop_boss.boss_defeated
                      ? `Kemenangan Kelas! ${summary.coop_boss.boss_name} Berhasil Dikalahkan`
                      : `Pertempuran Selesai: Sisa HP ${summary.coop_boss.boss_name}`}
                  </p>
                  <p className="text-text-secondary text-xs tabular-nums">
                    Sisa HP Bos: {summary.coop_boss.boss_hp_current} /{" "}
                    {summary.coop_boss.boss_hp_max}
                  </p>
                </div>
              </div>
              <Badge variant={summary.coop_boss.boss_defeated ? "success" : "warning"}>
                {summary.coop_boss.boss_defeated ? "Bos Kalah" : "Waktu Habis"}
              </Badge>
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Topik Paling Banyak Salah */}
          <Card className="lg:col-span-6">
            <CardHeader className="border-hairline border-b px-5 py-4">
              <CardTitle className="text-base font-semibold">Topik Paling Banyak Salah</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {summaryQuery.isLoading ? (
                <p className="text-text-secondary text-sm">Menghitung ringkasan topik...</p>
              ) : (summary?.wrong_topics_summary.length ?? 0) === 0 ? (
                <p className="text-text-secondary text-sm">Belum ada jawaban peserta tercatat.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {summary!.wrong_topics_summary.map((topic) => (
                    <div
                      key={topic.topic_tag}
                      className="border-hairline bg-subtle/40 flex flex-col gap-2 rounded-md border p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-text-primary text-sm font-semibold">
                          {topic.topic_tag}
                        </span>
                        <Badge
                          variant={topic.wrong_rate_pct >= 50 ? "danger" : "outline"}
                          className="tabular-nums"
                        >
                          {topic.wrong_count} salah / {topic.total_answers} ({topic.wrong_rate_pct}
                          %)
                        </Badge>
                      </div>
                      <div className="bg-subtle h-2 w-full overflow-hidden rounded-full">
                        <div
                          className="bg-danger h-full rounded-full motion-reduce:transition-none"
                          style={{ width: `${Math.min(100, topic.wrong_rate_pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Papan Skor Akhir */}
          <Card className="lg:col-span-6">
            <CardHeader className="border-hairline border-b px-5 py-4">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Trophy className="text-brand h-4 w-4" aria-hidden="true" />
                <span>Papan Skor Akhir</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {summaryQuery.isLoading ? (
                <p className="text-text-secondary p-5 text-sm">Memuat papan skor...</p>
              ) : (summary?.leaderboard.length ?? 0) === 0 ? (
                <p className="text-text-secondary p-5 text-sm">Belum ada peserta bergabung.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-14">#</TableHead>
                      <TableHead>Peserta</TableHead>
                      <TableHead className="text-right">Benar</TableHead>
                      <TableHead className="text-right">Skor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary!.leaderboard.map((row) => (
                      <TableRow key={row.participant_id}>
                        <TableCell className="font-semibold tabular-nums">{row.rank}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{row.display_name}</span>
                            {row.team_side === "A" && <Badge variant="brand">Tim Biru</Badge>}
                            {row.team_side === "B" && <Badge variant="success">Tim Zamrud</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="text-text-secondary text-right text-xs tabular-nums">
                          {row.correct_count}/{row.answered_count} ({row.accuracy_pct}%)
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {row.total_score}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Hardest Questions Breakdown */}
        {summary && summary.hardest_questions.length > 0 && (
          <Card>
            <CardHeader className="border-hairline border-b px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Daftar Butir Soal untuk Dibahas di Kelas
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">No</TableHead>
                    <TableHead>Topik</TableHead>
                    <TableHead>Pertanyaan</TableHead>
                    <TableHead>Kunci</TableHead>
                    <TableHead className="text-right">Tingkat Salah</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.hardest_questions.map((item) => (
                    <TableRow key={item.question_id}>
                      <TableCell className="font-semibold tabular-nums">
                        #{item.order_index}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{item.topic_tag}</Badge>
                      </TableCell>
                      <TableCell className="max-w-md">
                        <SafeRichHtml html={item.stem_html} className="line-clamp-2 text-xs" />
                      </TableCell>
                      <TableCell className="font-semibold">{item.correct_key}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {item.wrong_count}/{item.total_answers} ({item.wrong_rate_pct}%)
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const isSplitScreen =
    session.game_mode === "TARIK_TAMBANG_TIM" && session.play_mode === "SPLIT_SCREEN";
  const isLastQuestion = session.current_question_index + 1 >= session.question_count;

  return (
    <div
      ref={stageRef}
      className={cn(
        "bg-canvas flex flex-col",
        projectorMode
          ? "fixed inset-0 z-40 h-screen w-screen overflow-hidden"
          : "border-hairline min-h-[680px] overflow-hidden rounded-lg border"
      )}
    >
      {/* Top Projector Header Bar (56px, #FFFFFF / bg-elevated, 1px border) */}
      <header className="border-hairline bg-elevated flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link href="/permainan" className="flex shrink-0 items-center gap-2">
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect width="28" height="28" rx="6" fill="#1E40AF" />
              <rect x="6" y="7" width="7" height="14" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="7" width="7" height="6" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="15" width="7" height="6" rx="1.5" fill="#93C5FD" />
            </svg>
            <span className="text-text-primary hidden text-sm font-semibold sm:inline">
              LokaAjar
            </span>
          </Link>

          <Badge variant="brand" className="shrink-0">
            {GAME_MODE_LABELS[session.game_mode]}
          </Badge>
          <Badge variant="outline" className="hidden shrink-0 md:inline-flex">
            {GAME_PLAY_MODE_LABELS[session.play_mode]}
          </Badge>
          <span className="text-text-secondary hidden truncate text-xs font-medium lg:inline">
            {session.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={GAME_STATUS_VARIANTS[session.status]}>
            {GAME_STATUS_LABELS[session.status]}
          </Badge>
          <Badge variant="success" className="tabular-nums">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{participants.length} Siswa Bergabung</span>
          </Badge>
          <span
            className={cn(
              "hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium xl:inline-flex",
              realtimeConnected ? "bg-success-bg text-success-fg" : "bg-subtle text-text-secondary"
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                realtimeConnected ? "bg-success" : "bg-text-secondary"
              )}
              aria-hidden="true"
            />
            {realtimeConnected ? "Realtime" : "Sinkronisasi Otomatis"}
          </span>

          {/* Host Controls */}
          {session.status === "LOBBY" && (
            <Button
              type="button"
              size="sm"
              disabled={controlMutation.isPending}
              onClick={() => controlMutation.mutate({ action: "START" })}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mulai Permainan</span>
            </Button>
          )}

          {session.status === "RUNNING" && (
            <>
              {session.play_mode !== "HOMEWORK" && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={controlMutation.isPending}
                    onClick={() => controlMutation.mutate({ action: "PAUSE" })}
                  >
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Jeda</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={controlMutation.isPending}
                    onClick={() => controlMutation.mutate({ action: "NEXT_QUESTION" })}
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isLastQuestion ? "Selesaikan Soal" : "Soal Berikutnya"}</span>
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={controlMutation.isPending}
                onClick={() => controlMutation.mutate({ action: "FINISH" })}
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Akhiri Sesi</span>
              </Button>
            </>
          )}

          {session.status === "PAUSED" && (
            <>
              <Button
                type="button"
                size="sm"
                disabled={controlMutation.isPending}
                onClick={() => controlMutation.mutate({ action: "RESUME" })}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lanjutkan</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={controlMutation.isPending}
                onClick={() => controlMutation.mutate({ action: "FINISH" })}
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Akhiri Sesi</span>
              </Button>
            </>
          )}

          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="h-8 w-8"
            aria-label={projectorMode ? "Tampilkan Navigasi" : "Mode Proyektor Penuh"}
            title={projectorMode ? "Keluar Mode Proyektor" : "Mode Proyektor Penuh"}
            onClick={() => {
              setProjectorMode((prev) => !prev);
            }}
          >
            {projectorMode ? (
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="hidden sm:inline-flex"
            onClick={() => void handleToggleBrowserFullscreen()}
          >
            Layar Penuh
          </Button>
        </div>
      </header>

      {controlError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg shrink-0 border-b px-6 py-2 text-xs font-medium"
        >
          {controlError}
        </div>
      )}

      {/* Main 16:9 1280x720 Zero-Scroll Projector Stage */}
      <main className="mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col justify-between gap-2.5 overflow-hidden px-5 py-3">
        {session.status === "LOBBY" ? (
          /* LOBBY VIEW */
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Giant Join QR + Room Code */}
            <section className="border-hairline bg-elevated flex min-h-0 flex-col items-center justify-center gap-3 rounded-lg border p-5 text-center lg:col-span-5">
              <span className="text-text-secondary text-sm font-medium">
                {isSplitScreen
                  ? "Mode Layar Terbagi — Dimainkan Langsung di Layar Guru"
                  : "Pindai QR atau masukkan kode di peramban siswa"}
              </span>

              {!isSplitScreen && (
                <QrSvg
                  value={fullJoinUrl}
                  size={160}
                  label={`Kode QR bergabung ke permainan ${session.room_code}`}
                />
              )}

              <div className="flex flex-col items-center gap-1">
                <span className="text-text-secondary text-xs font-medium">Kode Ruang</span>
                <span
                  data-testid="projector-room-code"
                  className="text-brand text-4xl font-bold tracking-widest tabular-nums"
                >
                  {session.room_code}
                </span>
                <span className="text-text-primary text-sm font-medium">{relativeJoinUrl}</span>
              </div>

              {!isSplitScreen && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopy("code", session.room_code)}
                  >
                    {copiedField === "code" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedField === "code" ? "Kode Disalin" : "Salin Kode"}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopy("url", fullJoinUrl)}
                  >
                    {copiedField === "url" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedField === "url" ? "Tautan Disalin" : "Salin Tautan"}</span>
                  </Button>
                </div>
              )}
            </section>

            {/* Right: Live Participant Roster & Start CTA */}
            <section className="border-hairline bg-elevated flex min-h-0 flex-col justify-between gap-4 rounded-lg border p-6 lg:col-span-7">
              <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h1 className="text-text-primary text-xl font-semibold">
                    Menunggu Peserta Bergabung ({participants.length}/{session.max_participants})
                  </h1>
                  <Badge variant="outline" className="tabular-nums">
                    {session.question_count} Soal · {session.time_per_question_sec} dtk/soal
                  </Badge>
                </div>

                {session.game_mode === "TANTANGAN_KELAS" && bossState && (
                  <div className="border-hairline bg-subtle/60 flex items-center justify-between rounded-md border px-4 py-2.5 text-xs">
                    <span className="text-text-primary font-semibold">
                      Bos: {bossState.boss_name}
                    </span>
                    <span className="text-brand font-semibold tabular-nums">
                      HP Terskala: {bossState.boss_hp_max} HP
                    </span>
                  </div>
                )}

                <div className="border-hairline bg-subtle/40 min-h-0 flex-1 overflow-y-auto rounded-md border p-4">
                  {participants.length === 0 ? (
                    <p className="text-text-secondary text-sm">
                      Belum ada siswa di ruang tunggu. Bagikan kode{" "}
                      <strong className="text-text-primary">{session.room_code}</strong> agar siswa
                      dapat masuk melalui <code>/main</code>.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {participants.map((p) => (
                        <span
                          key={p.id}
                          className={cn(
                            "rounded-full border px-3 py-1 text-xs font-semibold",
                            p.team_side === "A"
                              ? "border-brand/30 bg-brand-tint text-brand"
                              : p.team_side === "B"
                                ? "border-success/30 bg-success-bg text-success-fg"
                                : "border-hairline bg-elevated text-text-primary"
                          )}
                        >
                          {p.display_name}
                          {p.team_side === "A" ? " (Tim Biru)" : ""}
                          {p.team_side === "B" ? " (Tim Zamrud)" : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="border-hairline flex items-center justify-between gap-3 border-t pt-4">
                <Link
                  href="/permainan"
                  className="text-text-secondary hover:text-text-primary text-xs font-medium hover:underline"
                >
                  ← Kembali ke Daftar Permainan
                </Link>
                <Button
                  type="button"
                  size="lg"
                  disabled={controlMutation.isPending}
                  onClick={() => controlMutation.mutate({ action: "START" })}
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>Mulai Permainan Sekarang</span>
                </Button>
              </div>
            </section>
          </div>
        ) : session.play_mode === "HOMEWORK" ? (
          /* HOMEWORK MODE LIVE MONITOR */
          <div className="border-hairline bg-elevated flex min-h-0 flex-1 flex-col gap-4 rounded-lg border p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-text-primary text-xl font-semibold">
                  Mode PR Aktif — {session.title}
                </h1>
                <p className="text-text-secondary text-xs tabular-nums">
                  Kode Ruang: <strong>{session.room_code}</strong> · Batas Waktu:{" "}
                  {session.homework_deadline_at
                    ? new Intl.DateTimeFormat("id-ID", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(session.homework_deadline_at))
                    : "—"}
                </p>
              </div>
              <QrSvg value={fullJoinUrl} size={96} label={`QR Mode PR ${session.room_code}`} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Siswa</TableHead>
                    <TableHead className="text-right">Progres</TableHead>
                    <TableHead className="text-right">Benar</TableHead>
                    <TableHead className="text-right">Skor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {participants.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.display_name}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.answered_count} / {session.question_count}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.correct_count}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {p.total_score}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : (
          /* ACTIVE LIVE / SPLIT_SCREEN 16:9 PROJECTOR STAGE */
          <>
            {/* Upper Arena Zone */}
            <section
              aria-label="Arena soal permainan kelas"
              className="border-hairline bg-elevated flex min-h-0 flex-1 flex-col justify-between gap-2.5 overflow-hidden rounded-lg border p-4"
            >
              {/* Question Stem + Counter */}
              <div className="flex min-h-0 items-start justify-between gap-4">
                <div className="max-h-32 min-w-0 flex-1 overflow-y-auto pr-1">
                  {currentQuestion ? (
                    <div className="flex flex-col gap-2">
                      <SafeRichHtml
                        html={currentQuestion.stem_html}
                        className="text-text-primary text-xl leading-snug font-bold lg:text-2xl"
                      />
                      {currentQuestion.media_signed_url && (
                        <Image
                          src={currentQuestion.media_signed_url}
                          alt={`Gambar soal ${currentQuestion.order_index}`}
                          width={480}
                          height={240}
                          unoptimized
                          className="border-hairline max-h-24 w-auto self-start rounded border object-contain"
                        />
                      )}
                    </div>
                  ) : (
                    <p className="text-text-secondary text-base">Memuat butir soal aktif...</p>
                  )}
                </div>
                <span className="border-hairline bg-subtle text-text-secondary shrink-0 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums">
                  Soal {Math.max(1, session.current_question_index + 1)} / {session.question_count}
                </span>
              </div>

              {/* Mode-Specific Live Arena Strip */}
              {session.game_mode === "TARIK_TAMBANG_TIM" && (
                <div
                  data-testid="tug-of-war-arena"
                  className="border-hairline bg-subtle flex flex-col gap-2 rounded-md border px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-2">
                      <span className="bg-brand inline-block h-3 w-3 rounded-full" />
                      <span className="text-brand font-semibold tabular-nums">
                        Tim Biru ({teamACount} · Rata-rata {teamAAvgPull})
                      </span>
                    </div>
                    <span className="text-text-secondary text-xs">
                      {strongestPuller
                        ? `Penarik Terkuat: ${strongestPuller.display_name} (${strongestPuller.pull_force})`
                        : "Tarikan dihitung dari rata-rata tim agar adil"}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-success-fg font-semibold tabular-nums">
                        Tim Zamrud ({teamBCount} · Rata-rata {teamBAvgPull})
                      </span>
                      <span className="bg-success inline-block h-3 w-3 rounded-full" />
                    </div>
                  </div>
                  <div
                    className="border-hairline bg-elevated flex h-4 w-full items-center overflow-hidden rounded-full border"
                    aria-label={`Posisi tali Tim Biru ${teamAPercent}% berbanding Tim Zamrud ${teamBPercent}%`}
                  >
                    <div
                      className="bg-brand h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${teamAPercent}%` }}
                    />
                    <div className="bg-text-primary h-full w-1.5 shrink-0" />
                    <div
                      className="bg-success h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${teamBPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {session.game_mode === "TANTANGAN_KELAS" && bossState && (
                <div
                  data-testid="coop-boss-arena"
                  className="border-hairline bg-subtle flex flex-col gap-2 rounded-md border px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Swords className="text-danger-fg h-4 w-4" aria-hidden="true" />
                      <span className="text-text-primary text-sm font-bold">
                        {bossState.boss_name}
                      </span>
                      {bossState.is_critical && (
                        <Badge variant="warning">
                          Serangan Kritis! -{bossState.last_hit_damage} HP
                        </Badge>
                      )}
                      {bossState.boss_defeated && <Badge variant="success">Bos Dikalahkan!</Badge>}
                    </div>
                    <span
                      data-testid="boss-hp-label"
                      className="text-text-primary text-sm font-bold tabular-nums"
                    >
                      {bossState.boss_hp_current} / {bossState.boss_hp_max} HP
                    </span>
                  </div>
                  <div className="border-hairline bg-elevated h-4 w-full overflow-hidden rounded-full border">
                    <div
                      className="bg-danger h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${bossHpPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Answer Options Grid OR Split-Screen Dual Team Arena */}
              {currentQuestion && isSplitScreen ? (
                <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
                  {(["A", "B"] as const).map((side) => {
                    const teamResult = splitAnsweredTeams[side];
                    const alreadyAnswered = Boolean(teamResult);
                    return (
                      <div
                        key={side}
                        data-testid={`split-screen-team-${side}`}
                        className={cn(
                          "flex flex-col justify-between gap-2 rounded-md border p-3",
                          side === "A"
                            ? "border-brand/40 bg-brand-tint/30"
                            : "border-success/40 bg-success-bg/30"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "text-sm font-bold",
                              side === "A" ? "text-brand" : "text-success-fg"
                            )}
                          >
                            {side === "A" ? "Tim Biru (A)" : "Tim Zamrud (B)"}
                          </span>
                          {teamResult && (
                            <Badge variant={teamResult.isCorrect ? "success" : "danger"}>
                              {teamResult.isCorrect
                                ? `Benar (+${teamResult.scoreAwarded})`
                                : "Kurang Tepat"}
                            </Badge>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {currentQuestion.options.map((opt) => {
                            const style = MCQ_OPTION_STYLES[opt.key];
                            return (
                              <button
                                key={`${side}-${opt.key}`}
                                type="button"
                                disabled={
                                  alreadyAnswered ||
                                  session.status !== "RUNNING" ||
                                  controlMutation.isPending
                                }
                                onClick={() =>
                                  controlMutation.mutate({
                                    action: "SPLIT_SCREEN_ANSWER",
                                    team_side: side,
                                    question_id: currentQuestion.question_id,
                                    selected_key: opt.key,
                                  })
                                }
                                className={cn(
                                  "flex min-h-14 items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                                  style.containerClass
                                )}
                              >
                                <span
                                  className={cn(
                                    "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-xs font-bold",
                                    style.badgeClass
                                  )}
                                >
                                  {opt.key}
                                </span>
                                <SafeRichHtml
                                  html={opt.label_html}
                                  className="text-text-primary line-clamp-2 text-xs font-semibold"
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                currentQuestion && (
                  <div className="grid grid-cols-2 gap-3">
                    {currentQuestion.options.map((opt) => {
                      const style = MCQ_OPTION_STYLES[opt.key];
                      return (
                        <div
                          key={opt.key}
                          className={cn(
                            "flex items-center gap-3 rounded-md border px-4 py-3",
                            style.containerClass
                          )}
                        >
                          <span
                            className={cn(
                              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded",
                              style.badgeClass
                            )}
                          >
                            <OptionShapeIcon shape={style.shape} />
                          </span>
                          <div className="flex min-w-0 items-baseline gap-2">
                            <span className={cn("text-lg font-bold", style.labelClass)}>
                              {opt.key}.
                            </span>
                            <SafeRichHtml
                              html={opt.label_html}
                              className="text-text-primary line-clamp-2 text-base font-semibold"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </section>

            {/* Lower Join & Live Status Strip */}
            <section
              aria-label="Kode gabung dan status peserta langsung"
              className="grid shrink-0 grid-cols-1 items-stretch gap-3 lg:grid-cols-12"
            >
              <div className="border-hairline bg-elevated flex items-center gap-4 rounded-lg border px-4 py-3 lg:col-span-5">
                {!isSplitScreen && (
                  <QrSvg value={fullJoinUrl} size={76} label={`QR Gabung ${session.room_code}`} />
                )}
                <div className="flex min-w-0 flex-col">
                  <span className="text-text-secondary text-xs font-medium">
                    {isSplitScreen ? "Mode Layar Terbagi" : "Gabung di peramban siswa:"}
                  </span>
                  <span className="text-brand text-2xl font-bold tracking-wider tabular-nums">
                    {session.room_code}
                  </span>
                  <span className="text-text-primary truncate text-xs font-medium">
                    {relativeJoinUrl}
                  </span>
                </div>
              </div>

              <div className="border-hairline bg-elevated flex items-center justify-between gap-4 rounded-lg border px-4 py-3 lg:col-span-7">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="text-text-secondary text-xs font-medium">
                    {answeredCount !== null
                      ? `${answeredCount} jawaban masuk untuk soal ini`
                      : `Peserta Aktif (${participants.length})`}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {participants.slice(0, 6).map((p) => (
                      <span
                        key={p.id}
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-xs font-medium",
                          p.team_side === "A"
                            ? "bg-brand-tint text-brand"
                            : p.team_side === "B"
                              ? "bg-success-bg text-success-fg"
                              : "bg-subtle text-text-primary"
                        )}
                      >
                        {p.display_name} · {p.total_score}
                      </span>
                    ))}
                    {participants.length > 6 && (
                      <span className="border-hairline bg-subtle text-text-secondary rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums">
                        +{participants.length - 6} lainnya
                      </span>
                    )}
                  </div>
                </div>

                <div className="border-hairline flex shrink-0 flex-col items-end border-l pl-4">
                  <span className="text-text-secondary text-xs font-medium">Sisa Waktu</span>
                  <span className="text-brand text-3xl font-bold tabular-nums">
                    {session.status === "PAUSED"
                      ? "Jeda"
                      : secondsLeft !== null
                        ? `${secondsLeft} dtk`
                        : "—"}
                  </span>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
