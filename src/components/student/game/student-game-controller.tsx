"use client";

import * as React from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";

import { CheckCircleIcon, LokaAjarMark, WarningTriangleIcon } from "@/components/student/icons";
import { SafeRichHtml } from "@/components/student/safe-rich-html";
import type { McqOptionKey } from "@/db/schema/types";
import type { ScoreDeltaUpdatePayload } from "@/modules/classroom-games/realtime";
import { BoltIcon, OptionShapeSvg } from "./option-shape";
import {
  OPTION_SHAPE_MAP,
  STUDENT_GAME_MODE_LABELS,
  type StudentGameAnswerResponse,
  type StudentGameLookupResponse,
  type StudentGameStateResponse,
} from "./types";

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

const STORAGE_KEY = "lokaajar_active_game_room";

async function postGameJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const parsed = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !parsed.ok || parsed.data === undefined) {
    throw new Error(parsed.error?.message ?? "Permintaan gagal diproses.");
  }
  return parsed.data;
}

async function fetchGameState(): Promise<StudentGameStateResponse> {
  const response = await fetch("/api/v1/student/game/state", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  const parsed = (await response.json()) as ApiEnvelope<StudentGameStateResponse>;
  if (!response.ok || !parsed.ok || parsed.data === undefined) {
    throw new Error(parsed.error?.message ?? "Gagal memuat status permainan.");
  }
  return parsed.data;
}

function hasConfiguredSupabaseRealtime(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || url.includes("placeholder.supabase.co")) {
    return null;
  }
  return { url, anonKey };
}

function computeSecondsLeft(roundEndsAtUtc: string | null): number | null {
  if (!roundEndsAtUtc) return null;
  const endMs = new Date(roundEndsAtUtc).getTime();
  if (Number.isNaN(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
}

/**
 * SCR-13C Ultra-Light Accountless Student Game Controller (`/main`, `NFR-001`, `FR-016`).
 */
export function StudentGameController() {
  const searchParams = useSearchParams();
  const initialCode = (searchParams.get("code") ?? "").trim().toUpperCase();

  const [roomCode, setRoomCode] = React.useState(initialCode);
  const [lookupData, setLookupData] = React.useState<StudentGameLookupResponse | null>(null);
  const [displayName, setDisplayName] = React.useState("");
  const [selectedStudentId, setSelectedStudentId] = React.useState("");
  const [studentFilter, setStudentFilter] = React.useState("");
  const [loadingLookup, setLoadingLookup] = React.useState(false);
  const [joining, setJoining] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [gameState, setGameState] = React.useState<StudentGameStateResponse | null>(null);
  const [liveDelta, setLiveDelta] = React.useState<ScoreDeltaUpdatePayload | null>(null);
  const [realtimeActive, setRealtimeActive] = React.useState(false);

  const [selectedOption, setSelectedOption] = React.useState<McqOptionKey | null>(null);
  const [submittingAnswer, setSubmittingAnswer] = React.useState(false);
  const [answerFeedback, setAnswerFeedback] = React.useState<{
    questionId: string;
    isCorrect: boolean;
    scoreAwarded: number;
    isCritical?: boolean;
  } | null>(null);
  const [pullTaps, setPullTaps] = React.useState(0);
  const [homeworkIndex, setHomeworkIndex] = React.useState(0);
  const [secondsLeft, setSecondsLeft] = React.useState<number | null>(null);

  const runLookup = React.useCallback(async (codeToLookup: string) => {
    const cleanCode = codeToLookup.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setErrorMsg("Masukkan kode permainan minimal 4 karakter.");
      return;
    }
    setErrorMsg(null);
    setLoadingLookup(true);
    try {
      const data = await postGameJson<StudentGameLookupResponse>("/api/v1/student/game/lookup", {
        room_code: cleanCode,
      });
      setLookupData(data);
      setRoomCode(data.room_code);
      if (data.students.length > 0 && !data.allow_nickname) {
        setSelectedStudentId(data.students[0]!.id);
      }
    } catch (err) {
      setLookupData(null);
      setErrorMsg(err instanceof Error ? err.message : "Ruang permainan tidak ditemukan.");
    } finally {
      setLoadingLookup(false);
    }
  }, []);

  // Restore existing session cookie if student refreshes, or auto-lookup `?code=`
  React.useEffect(() => {
    let active = true;
    const savedSession =
      typeof window !== "undefined" ? window.sessionStorage.getItem(STORAGE_KEY) : null;

    if (savedSession && !initialCode) {
      fetchGameState()
        .then((state) => {
          if (active) {
            setGameState(state);
          }
        })
        .catch(() => {
          if (typeof window !== "undefined") {
            window.sessionStorage.removeItem(STORAGE_KEY);
          }
        });
    } else if (initialCode.length >= 4) {
      void runLookup(initialCode);
    }

    return () => {
      active = false;
    };
  }, [initialCode, runLookup]);

  const activeQuestion = React.useMemo(() => {
    if (!gameState) return null;
    if (gameState.session.play_mode === "HOMEWORK") {
      const list = gameState.questions ?? [];
      return list[homeworkIndex] ?? list[0] ?? null;
    }
    return gameState.current_question;
  }, [gameState, homeworkIndex]);

  const activeQuestionId = activeQuestion?.question_id ?? null;

  // Reset per-question selection when active question changes
  React.useEffect(() => {
    setSelectedOption(null);
    setPullTaps(0);
    setAnswerFeedback((prev) => (prev && prev.questionId !== activeQuestionId ? null : prev));
  }, [activeQuestionId]);

  // Countdown timer
  React.useEffect(() => {
    if (
      !gameState ||
      gameState.session.status !== "RUNNING" ||
      gameState.session.play_mode === "HOMEWORK"
    ) {
      setSecondsLeft(null);
      return;
    }
    setSecondsLeft(computeSecondsLeft(gameState.session.round_ends_at_utc));
    const timer = window.setInterval(() => {
      setSecondsLeft(computeSecondsLeft(gameState.session.round_ends_at_utc));
    }, 500);
    return () => window.clearInterval(timer);
  }, [gameState]);

  // Realtime subscription + HTTP polling fallback while session not finished
  const sessionId = gameState?.session.id ?? null;
  const sessionStatus = gameState?.session.status ?? null;
  const participantId = gameState?.participant.id ?? null;
  const participantName = gameState?.participant.display_name ?? "";
  const participantTeam = gameState?.participant.team_side ?? null;

  React.useEffect(() => {
    if (!sessionId || !participantId || sessionStatus === "FINISHED") {
      setRealtimeActive(false);
      return;
    }

    let cancelled = false;
    const refreshState = async () => {
      try {
        const next = await fetchGameState();
        if (!cancelled) {
          setGameState(next);
        }
      } catch {
        // Keep current state on transient network glitch
      }
    };

    const pollInterval = window.setInterval(() => {
      void refreshState();
    }, 2500);

    const realtimeConfig = hasConfiguredSupabaseRealtime();
    let handle: { unsubscribe: () => Promise<void> } | null = null;

    if (realtimeConfig) {
      void Promise.all([
        import("@supabase/supabase-js"),
        import("@/modules/classroom-games/realtime"),
      ]).then(([{ createClient }, { subscribeToGameRealtimeChannel }]) => {
        if (cancelled) return;
        const client = createClient(realtimeConfig.url, realtimeConfig.anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        handle = subscribeToGameRealtimeChannel({
          client,
          sessionId,
          presence: {
            participant_id: participantId,
            display_name: participantName,
            team_side: participantTeam,
            is_host: false,
          },
          onPresenceSync: () => {
            if (!cancelled) setRealtimeActive(true);
          },
          onStateChanged: () => {
            void refreshState();
          },
          onScoreDelta: (payload) => {
            if (!cancelled) {
              setLiveDelta(payload);
            }
          },
          onGameFinished: () => {
            if (!cancelled) {
              setRealtimeActive(false);
              void refreshState();
            }
          },
          onAutoUnsubscribed: () => {
            if (!cancelled) setRealtimeActive(false);
          },
        });
      });
    }

    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
      if (handle) {
        void handle.unsubscribe();
      }
      setRealtimeActive(false);
    };
  }, [sessionId, sessionStatus, participantId, participantName, participantTeam]);

  const handleJoinSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!lookupData) return;

    setErrorMsg(null);
    setJoining(true);
    try {
      const body: Record<string, unknown> = {
        room_code: lookupData.room_code,
      };
      if (selectedStudentId) {
        body.student_id = selectedStudentId;
      }
      if (lookupData.allow_nickname && displayName.trim().length > 0) {
        body.display_name = displayName.trim();
      }

      const joined = await postGameJson<StudentGameStateResponse>(
        "/api/v1/student/game/join",
        body
      );
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(STORAGE_KEY, joined.session.id);
      }
      setGameState(joined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal bergabung ke permainan.");
    } finally {
      setJoining(false);
    }
  };

  const submitAnswer = async (key: McqOptionKey) => {
    if (!gameState || !activeQuestion || submittingAnswer) return;
    setErrorMsg(null);
    setSubmittingAnswer(true);
    setSelectedOption(key);
    try {
      const res = await postGameJson<StudentGameAnswerResponse>("/api/v1/student/game/answer", {
        question_id: activeQuestion.question_id,
        selected_key: key,
        game_session_id: gameState.session.id,
        client_sent_at: new Date().toISOString(),
      });

      setAnswerFeedback({
        questionId: res.question_id,
        isCorrect: res.is_correct,
        scoreAwarded: res.score_awarded,
        isCritical: res.is_critical,
      });

      setGameState((prev) => {
        if (!prev) return prev;
        const answeredSet = new Set(prev.answered_question_ids);
        answeredSet.add(res.question_id);
        return {
          ...prev,
          participant: res.participant,
          answered_question_ids: Array.from(answeredSet),
          has_answered_current: true,
          tug_of_war: res.tug_of_war
            ? {
                rope_position: res.tug_of_war.rope_position,
                base_pull_force: prev.tug_of_war?.base_pull_force ?? 100,
                win_threshold: prev.tug_of_war?.win_threshold ?? 100,
                winner_team: res.tug_of_war.winner_team,
              }
            : prev.tug_of_war,
          coop_boss: res.coop_boss ?? prev.coop_boss,
        };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengirim jawaban.");
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleResetToJoin = () => {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
    setGameState(null);
    setLookupData(null);
    setLiveDelta(null);
    setAnswerFeedback(null);
    setSelectedOption(null);
    setErrorMsg(null);
  };

  const filteredStudents = React.useMemo(() => {
    if (!lookupData) return [];
    const q = studentFilter.trim().toLowerCase();
    if (!q) return lookupData.students;
    return lookupData.students.filter((s) => s.full_name.toLowerCase().includes(q));
  }, [lookupData, studentFilter]);

  // 1. JOIN / ENTRY SCREEN (when not yet joined)
  if (!gameState) {
    return (
      <div className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-4 py-8 md:max-w-[720px]">
        <header className="flex flex-col items-center gap-2 text-center">
          <LokaAjarMark className="h-10 w-10" />
          <h1 className="text-text-primary text-2xl font-bold tracking-tight">
            Masuk Permainan Kelas
          </h1>
          <p className="text-text-secondary text-sm">
            Tanpa akun siswa — masukkan kode ruang dari layar proyektor guru.
          </p>
        </header>

        {errorMsg && (
          <div
            role="alert"
            className="border-hairline bg-danger-bg text-danger-fg flex items-start gap-2 rounded-md border px-3.5 py-3 text-sm"
          >
            <WarningTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <section className="border-hairline bg-elevated flex flex-col gap-4 rounded-lg border p-5 shadow-none">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runLookup(roomCode);
            }}
            className="flex flex-col gap-3"
          >
            <label htmlFor="student-room-code" className="text-text-primary text-sm font-semibold">
              Kode Permainan
            </label>
            <input
              id="student-room-code"
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Contoh: AB12CD"
              className="border-hairline bg-canvas text-text-primary placeholder:text-text-secondary focus:border-brand min-h-14 w-full rounded-md border px-4 text-center font-mono text-2xl font-bold tracking-[0.3em] uppercase focus:outline-none"
            />
            <button
              type="submit"
              disabled={loadingLookup}
              className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 w-full cursor-pointer rounded-md px-4 text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {loadingLookup ? "Mencari Ruang..." : "Cari Ruang Permainan"}
            </button>
          </form>

          {lookupData && (
            <form
              onSubmit={handleJoinSubmit}
              className="border-hairline flex flex-col gap-4 border-t pt-4"
            >
              <div className="bg-subtle rounded-md p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-brand-tint text-brand-on-tint rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    {STUDENT_GAME_MODE_LABELS[lookupData.game_mode]}
                  </span>
                  <span className="text-text-secondary text-xs tabular-nums">
                    {lookupData.question_count} Soal
                  </span>
                </div>
                <p className="text-text-primary mt-1.5 text-sm font-semibold">{lookupData.title}</p>
              </div>

              {lookupData.play_mode === "SPLIT_SCREEN" ? (
                <div className="border-hairline bg-warning-bg text-warning-fg rounded-md border p-3 text-xs leading-5">
                  Sesi ini menggunakan mode <strong>Layar Terbagi (2 Tim)</strong> dan dimainkan
                  langsung pada layar guru tanpa ponsel siswa.
                </div>
              ) : (
                <>
                  {lookupData.allow_nickname && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="student-display-name"
                        className="text-text-primary text-sm font-semibold"
                      >
                        Nama Panggilan
                      </label>
                      <input
                        id="student-display-name"
                        type="text"
                        maxLength={60}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Tulis nama panggilanmu"
                        className="border-hairline bg-canvas text-text-primary focus:border-brand min-h-14 w-full rounded-md border px-3.5 text-base focus:outline-none"
                      />
                    </div>
                  )}

                  {lookupData.students.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="student-picker"
                        className="text-text-primary text-sm font-semibold"
                      >
                        {lookupData.requires_student_pick
                          ? "Pilih Namamu dari Daftar Kelas"
                          : "Atau Pilih dari Daftar Kelas (Opsional)"}
                      </label>
                      {lookupData.students.length > 8 && (
                        <input
                          type="search"
                          value={studentFilter}
                          onChange={(e) => setStudentFilter(e.target.value)}
                          placeholder="Cari nama..."
                          className="border-hairline bg-canvas text-text-primary min-h-11 rounded-md border px-3 text-sm"
                        />
                      )}
                      <select
                        id="student-picker"
                        value={selectedStudentId}
                        onChange={(e) => setSelectedStudentId(e.target.value)}
                        className="border-hairline bg-canvas text-text-primary min-h-14 w-full rounded-md border px-3 text-sm"
                      >
                        {lookupData.allow_nickname && (
                          <option value="">— Pakai Nama Panggilan —</option>
                        )}
                        {filteredStudents.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={joining}
                    className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 w-full cursor-pointer rounded-md px-4 text-base font-bold transition-colors disabled:opacity-60"
                  >
                    {joining ? "Bergabung..." : "Gabung Permainan"}
                  </button>
                </>
              )}
            </form>
          )}
        </section>
      </div>
    );
  }

  const { participant, session } = gameState;
  const ropePosition =
    liveDelta?.game_mode === "TARIK_TAMBANG_TIM"
      ? liveDelta.rope_position
      : (gameState.tug_of_war?.rope_position ?? 0);
  const teamAPct = Math.max(10, Math.min(90, Math.round(50 + ropePosition / 2)));
  const teamBPct = 100 - teamAPct;

  const activeBoss =
    liveDelta?.game_mode === "TANTANGAN_KELAS"
      ? {
          boss_name: gameState.coop_boss?.boss_name ?? "Penjaga Puncak Ilmu",
          boss_hp_current: liveDelta.boss_hp_current,
          boss_hp_max: liveDelta.boss_hp_max,
          boss_defeated: liveDelta.boss_defeated,
        }
      : gameState.coop_boss;

  const bossHpPct =
    activeBoss && activeBoss.boss_hp_max > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((activeBoss.boss_hp_current / activeBoss.boss_hp_max) * 100))
        )
      : 0;

  const isHomework = session.play_mode === "HOMEWORK";
  const homeworkList = gameState.questions ?? [];
  const allHomeworkAnswered =
    isHomework &&
    homeworkList.length > 0 &&
    homeworkList.every((q) => gameState.answered_question_ids.includes(q.question_id));

  const hasAnsweredCurrent = activeQuestion
    ? gameState.answered_question_ids.includes(activeQuestion.question_id)
    : false;

  const teamLabel =
    participant.team_side === "A"
      ? "Tim Biru"
      : participant.team_side === "B"
        ? "Tim Zamrud"
        : participant.team_side === "COOP"
          ? "Tim Kelas"
          : STUDENT_GAME_MODE_LABELS[session.game_mode];

  const teamBadgeClass =
    participant.team_side === "B"
      ? "bg-success text-white dark:text-[#0f141e]"
      : "bg-brand text-primary-foreground";

  // 2. END SCREEN (`FINISHED` or all homework completed)
  if (session.status === "FINISHED" || allHomeworkAnswered) {
    return (
      <div className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col md:max-w-[720px]">
        <header className="border-hairline bg-elevated sticky top-0 z-30 flex h-12 items-center justify-between border-b px-4">
          <div className="flex items-center gap-2">
            <LokaAjarMark className="h-5 w-5" />
            <span className="text-text-primary text-sm font-semibold">
              {participant.display_name}
            </span>
          </div>
          <span className="bg-brand-tint text-brand-on-tint rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums">
            {participant.total_score} Poin
          </span>
        </header>

        <main className="flex flex-1 flex-col justify-center gap-5 px-4 py-8">
          <section
            data-testid="student-game-finished"
            className="border-hairline bg-elevated flex flex-col items-center gap-4 rounded-lg border p-6 text-center"
          >
            <CheckCircleIcon className="text-success-fg h-12 w-12" />
            <div className="flex flex-col gap-1">
              <h1 className="text-text-primary text-2xl font-bold">Permainan Selesai!</h1>
              <p className="text-text-secondary text-sm">{session.title}</p>
            </div>

            <div className="border-hairline bg-subtle grid w-full grid-cols-2 gap-3 rounded-md border p-4">
              <div>
                <p className="text-text-secondary text-xs">Total Skor</p>
                <p className="text-brand text-2xl font-bold tabular-nums">
                  {participant.total_score}
                </p>
              </div>
              <div>
                <p className="text-text-secondary text-xs">Jawaban Benar</p>
                <p className="text-success-fg text-2xl font-bold tabular-nums">
                  {participant.correct_count}/{participant.answered_count}
                </p>
              </div>
            </div>

            {session.game_mode === "TARIK_TAMBANG_TIM" && gameState.tug_of_war && (
              <p className="text-text-primary text-sm font-medium">
                {gameState.tug_of_war.winner_team === "A"
                  ? "Tim Biru unggul dalam tarikan!"
                  : gameState.tug_of_war.winner_team === "B"
                    ? "Tim Zamrud unggul dalam tarikan!"
                    : "Kedua tim bermain seri!"}
              </p>
            )}

            {session.game_mode === "TANTANGAN_KELAS" && activeBoss && (
              <p className="text-text-primary text-sm font-medium">
                {activeBoss.boss_defeated
                  ? `${activeBoss.boss_name} berhasil dikalahkan bersama!`
                  : `Sisa HP ${activeBoss.boss_name}: ${activeBoss.boss_hp_current}/${activeBoss.boss_hp_max}`}
              </p>
            )}

            <button
              type="button"
              onClick={handleResetToJoin}
              className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-14 w-full cursor-pointer rounded-md px-4 text-sm font-semibold"
            >
              Masuk Ruang Permainan Lain
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="bg-canvas mx-auto flex h-[100dvh] max-h-[100dvh] w-full max-w-md flex-col overflow-hidden md:max-w-[720px]">
      {/* GM-12 single-row 48px header: name + 0 Poin + ● Langsung (no duplicate mode label) */}
      <header className="border-hairline bg-elevated sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${teamBadgeClass}`}
          >
            {teamLabel}
          </span>
          <span className="text-text-primary truncate text-sm font-semibold">
            {participant.display_name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            data-testid="student-score-pill"
            className="bg-brand-tint text-brand-on-tint rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
          >
            {participant.total_score} Poin
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              realtimeActive
                ? "bg-success-bg text-success-fg border-success/30"
                : "bg-subtle text-text-secondary border-hairline"
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${realtimeActive ? "bg-success" : "bg-text-secondary"}`}
              aria-hidden="true"
            />
            {realtimeActive ? "Langsung" : "Terhubung"}
          </span>
        </div>
      </header>

      {/* Main Mobile Controller Stage — question card top, thumb-zone answers bottom */}
      <main className="flex min-h-0 flex-1 flex-col gap-3 px-3 py-3">
        {errorMsg && (
          <div
            role="alert"
            className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs font-medium"
          >
            {errorMsg}
          </div>
        )}

        {session.status === "LOBBY" ? (
          <section
            data-testid="student-lobby-waiting"
            className="border-hairline bg-elevated my-auto flex flex-col items-center gap-3 rounded-lg border p-6 text-center"
          >
            <LokaAjarMark className="h-9 w-9" />
            <h1 className="text-text-primary text-lg font-bold">{session.title}</h1>
            <p className="text-text-secondary text-sm">
              Kamu sudah masuk sebagai <strong>{participant.display_name}</strong> ({teamLabel}).
            </p>
            <span className="border-hairline bg-subtle text-brand-on-tint rounded-full border px-3 py-1 text-xs font-semibold">
              Menunggu Guru Memulai Permainan...
            </span>
          </section>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              {session.status === "PAUSED" && (
                <div className="border-hairline bg-warning-bg text-warning-fg rounded-md border px-3 py-2 text-center text-xs font-semibold">
                  Permainan Sedang Dijeda oleh Guru
                </div>
              )}

              {/* Compact Mode Status Card */}
              <section
                aria-label="Status permainan"
                className="border-hairline bg-elevated flex shrink-0 flex-col gap-2 rounded-md border p-3 shadow-none"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-primary font-semibold tabular-nums">
                    {session.game_mode === "TARIK_TAMBANG_TIM"
                      ? `Tim Biru ${teamAPct}% vs Tim Zamrud ${teamBPct}%`
                      : session.game_mode === "TANTANGAN_KELAS" && activeBoss
                        ? `${activeBoss.boss_name}: ${activeBoss.boss_hp_current}/${activeBoss.boss_hp_max} HP`
                        : STUDENT_GAME_MODE_LABELS[session.game_mode]}
                  </span>
                  <span className="border-hairline bg-subtle text-brand-on-tint rounded-full border px-2.5 py-0.5 font-semibold tabular-nums">
                    Soal{" "}
                    {isHomework
                      ? `${homeworkIndex + 1} dari ${homeworkList.length}`
                      : `${Math.max(1, session.current_question_index + 1)} dari ${session.question_count}`}
                    {secondsLeft !== null ? ` · ${secondsLeft} dtk` : ""}
                  </span>
                </div>

                {session.game_mode === "TARIK_TAMBANG_TIM" && (
                  <div className="border-hairline bg-subtle flex h-3 w-full items-center overflow-hidden rounded-full border">
                    <div
                      className="bg-brand h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${teamAPct}%` }}
                    />
                    <div className="bg-text-primary h-full w-1 shrink-0" />
                    <div
                      className="bg-success h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${teamBPct}%` }}
                    />
                  </div>
                )}

                {session.game_mode === "TANTANGAN_KELAS" && activeBoss && (
                  <div className="border-hairline bg-subtle h-3 w-full overflow-hidden rounded-full border">
                    <div
                      className="bg-danger h-full transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${bossHpPct}%` }}
                    />
                  </div>
                )}
              </section>

              {/* Question Stem (upper half) */}
              {activeQuestion ? (
                <>
                  <section
                    aria-label="Pertanyaan aktif"
                    className="border-hairline bg-elevated flex min-h-0 flex-col gap-2 overflow-y-auto rounded-lg border p-3 shadow-none"
                  >
                    <SafeRichHtml
                      html={activeQuestion.stem_html}
                      className="text-text-primary text-base leading-snug font-semibold"
                    />
                    {activeQuestion.media_signed_url && (
                      <Image
                        src={activeQuestion.media_signed_url}
                        alt={`Gambar soal ${activeQuestion.order_index}`}
                        width={400}
                        height={220}
                        unoptimized
                        className="border-hairline mt-1 max-h-32 w-auto self-center rounded border object-contain"
                      />
                    )}
                  </section>

                  {/* 2x2 Thumb-Zone Grid — semantic shape + color + letter (>=108px each) */}
                  <section
                    aria-label="Pilihan jawaban permainan"
                    className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-3"
                  >
                    {activeQuestion.options.map((opt) => {
                      const style = OPTION_SHAPE_MAP[opt.key];
                      const isSelected = selectedOption === opt.key;
                      const isDisabled =
                        hasAnsweredCurrent || submittingAnswer || session.status !== "RUNNING";

                      return (
                        <button
                          key={opt.key}
                          type="button"
                          data-testid={`game-option-${opt.key}`}
                          disabled={isDisabled}
                          onClick={() => {
                            if (session.game_mode === "TARIK_TAMBANG_TIM") {
                              setSelectedOption(opt.key);
                            } else {
                              void submitAnswer(opt.key);
                            }
                          }}
                          className={`flex min-h-[108px] cursor-pointer flex-col items-start justify-between gap-2 rounded-lg border-2 p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-65 ${
                            isSelected ? style.selectedClasses : style.idleClasses
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${style.iconClasses}`}
                            >
                              <OptionShapeSvg shape={style.shape} />
                            </span>
                            <span className="text-base font-bold">
                              <span className="sr-only">Pilihan </span>
                              {opt.key}
                            </span>
                          </div>
                          <SafeRichHtml
                            html={opt.label_html}
                            className="text-text-primary line-clamp-4 text-sm leading-snug font-semibold"
                          />
                        </button>
                      );
                    })}
                  </section>
                </>
              ) : (
                <p className="text-text-secondary py-6 text-center text-sm">
                  Menunggu soal berikutnya...
                </p>
              )}
            </div>

            {/* Bottom Prominent Action Zone */}
            <section className="border-hairline flex flex-col items-center gap-2 border-t pt-3">
              {session.game_mode === "TARIK_TAMBANG_TIM" && (
                <button
                  id="btn-pull-rope"
                  type="button"
                  data-testid="pull-rope-button"
                  disabled={
                    session.status !== "RUNNING" ||
                    submittingAnswer ||
                    (!hasAnsweredCurrent && !selectedOption)
                  }
                  onClick={() => {
                    if (!hasAnsweredCurrent && selectedOption) {
                      void submitAnswer(selectedOption);
                    } else if (hasAnsweredCurrent) {
                      setPullTaps((prev) => prev + 1);
                    }
                  }}
                  className="bg-success flex min-h-16 w-full cursor-pointer items-center justify-center gap-2 rounded-md px-4 py-3 text-base font-bold tracking-wide text-white uppercase transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none dark:text-[#0f141e]"
                >
                  <BoltIcon className="h-5 w-5" />
                  <span>
                    {hasAnsweredCurrent
                      ? "TARIK TALI! (Ketuk Cepat)"
                      : selectedOption
                        ? `TARIK TALI! (Kirim ${selectedOption})`
                        : "Pilih Jawaban Lalu TARIK TALI!"}
                  </span>
                </button>
              )}

              {answerFeedback && activeQuestion?.question_id === answerFeedback.questionId && (
                <div
                  data-testid="answer-feedback-banner"
                  className={`flex items-center gap-1.5 text-sm font-semibold ${
                    answerFeedback.isCorrect ? "text-success-fg" : "text-danger-fg"
                  }`}
                >
                  <CheckCircleIcon className="h-4 w-4" />
                  <span>
                    {answerFeedback.isCorrect
                      ? session.game_mode === "TANTANGAN_KELAS"
                        ? `${answerFeedback.isCritical ? "Serangan Kritis! " : ""}Serangan Berhasil (-${answerFeedback.scoreAwarded} HP Bos)`
                        : `${pullTaps > 0 ? `${pullTaps} ketukan terkirim · ` : ""}Jawaban Benar! (+${answerFeedback.scoreAwarded} Poin)`
                      : "Jawaban Kurang Tepat"}
                  </span>
                </div>
              )}

              {hasAnsweredCurrent && !answerFeedback && (
                <p className="text-text-secondary text-xs font-medium">
                  Jawaban terkirim. Menunggu soal berikutnya dari guru.
                </p>
              )}

              {isHomework && homeworkList.length > 1 && (
                <div className="flex w-full items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={homeworkIndex <= 0}
                    onClick={() => setHomeworkIndex((prev) => Math.max(0, prev - 1))}
                    className="border-hairline bg-elevated text-text-primary min-h-14 flex-1 cursor-pointer rounded-md border px-3 text-xs font-semibold disabled:opacity-40"
                  >
                    ← Soal Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={homeworkIndex >= homeworkList.length - 1}
                    onClick={() =>
                      setHomeworkIndex((prev) => Math.min(homeworkList.length - 1, prev + 1))
                    }
                    className="border-hairline bg-elevated text-text-primary min-h-14 flex-1 cursor-pointer rounded-md border px-3 text-xs font-semibold disabled:opacity-40"
                  >
                    Soal Berikutnya →
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
