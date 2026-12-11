"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircleIcon,
  FlagIcon,
  GridIcon,
  LokaAjarMark,
  WarningTriangleIcon,
} from "@/components/student/icons";
import { QuestionCard } from "@/components/student/question-card";
import { isQuestionAnswered, QuestionMapDrawer } from "@/components/student/question-map-drawer";
import { StrikeLockOverlay } from "@/components/student/strike-lock-overlay";
import { SyncStatusPill, type StudentSyncVisualState } from "@/components/student/sync-status-pill";
import type { ExamAnswerPayload, ExamAttemptStatus, ExamNetworkStatus } from "@/db/schema/types";
import {
  acknowledgeSyncResults,
  clearActiveExamSession,
  computeServerOffsetMs,
  enqueueProctorEvent,
  getPendingSyncBatch,
  hydrateActiveExamState,
  saveCurrentQuestionIndex,
  saveLocalAnswer,
  subscribeStorageFallback,
  updateStoredAttemptMeta,
  type StoredExamAnswer,
  type StoredExamAttempt,
  type StoredProctorEvent,
  type StudentSubmitResultDto,
} from "@/lib/student-exam-db";

interface SyncResponseData {
  server_time_utc: string;
  server_ends_at: string;
  grace_window_sec: number;
  attempt_status: ExamAttemptStatus;
  strike_count: number;
  total_away_seconds: number;
  acked_sequences: Record<string, number>;
  acked_event_ids: string[];
}

interface ApiResponseEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

interface TerminalErrorState {
  code: "DEVICE_MISMATCH" | "LATE_CUTOFF" | "UNAUTHORIZED" | "FORBIDDEN_ROLE";
  message: string;
}

const EXIT_DEBOUNCE_MS = 1500;
const LOCK_POLL_INTERVAL_MS = 5000;

function formatCountdownMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (val: number) => String(val).padStart(2, "0");

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

function getNextJitteredSyncDelayMs(): number {
  return 10_000 + Math.floor(Math.random() * 5000);
}

export function ExamRunner() {
  const [hydrated, setHydrated] = React.useState(false);
  const [attempt, setAttempt] = React.useState<StoredExamAttempt | null>(null);
  const [answersByQid, setAnswersByQid] = React.useState<Record<string, StoredExamAnswer>>({});
  const [pendingEvents, setPendingEvents] = React.useState<StoredProctorEvent[]>([]);
  const [storageFallback, setStorageFallback] = React.useState<{
    active: boolean;
    reason: string | null;
  }>({ active: false, reason: null });

  const [networkReachable, setNetworkReachable] = React.useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [lastSyncFailed, setLastSyncFailed] = React.useState(false);
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());

  const [mapOpen, setMapOpen] = React.useState(false);
  const [submitModalOpen, setSubmitModalOpen] = React.useState(false);
  const [submitInFlight, setSubmitInFlight] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const [strikeWarningCount, setStrikeWarningCount] = React.useState<number | null>(null);
  const [terminalError, setTerminalError] = React.useState<TerminalErrorState | null>(null);
  const [rateLimitDelayMs, setRateLimitDelayMs] = React.useState<number>(0);

  const attemptRef = React.useRef<StoredExamAttempt | null>(null);
  attemptRef.current = attempt;

  const syncInFlightRef = React.useRef(false);
  const syncQueuedRef = React.useRef(false);
  const lastExitAtRef = React.useRef<number>(0);
  const wasFullscreenRef = React.useRef<boolean>(false);
  const autoSubmittedTimeoutRef = React.useRef(false);
  const performSyncRef = React.useRef<((networkHint?: ExamNetworkStatus) => Promise<void>) | null>(
    null
  );

  // Hydrate from IndexedDB / memory fallback on mount
  React.useEffect(() => {
    let mounted = true;
    const unsubscribe = subscribeStorageFallback((active, reason) => {
      if (mounted) {
        setStorageFallback({ active, reason });
      }
    });

    hydrateActiveExamState()
      .then((state) => {
        if (!mounted) {
          return;
        }
        attemptRef.current = state.attempt;
        setAttempt(state.attempt);
        setAnswersByQid(state.answersByQuestionId);
        setPendingEvents(state.pendingEvents);
        setStorageFallback({
          active: state.storageFallbackActive,
          reason: state.storageFallbackReason,
        });
        setHydrated(true);

        if (
          state.attempt &&
          (state.attempt.status === "IN_PROGRESS" || state.attempt.status === "LOCKED")
        ) {
          const hasPendingAnswers = Object.values(state.answersByQuestionId).some(
            (a) => a.client_seq > a.acked_seq && a.answer_payload !== null
          );
          if (
            typeof navigator !== "undefined" &&
            navigator.onLine &&
            (hasPendingAnswers ||
              state.pendingEvents.length > 0 ||
              state.attempt.status === "LOCKED")
          ) {
            void performSyncRef.current?.("RECONNECTING");
          }
        }
      })
      .catch(() => {
        if (mounted) {
          setHydrated(true);
        }
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const attemptId = attempt?.attempt_id ?? null;
  const attemptStatus = attempt?.status ?? null;

  // Server-authoritative 1s countdown clock
  React.useEffect(() => {
    if (!attemptId || (attemptStatus !== "IN_PROGRESS" && attemptStatus !== "LOCKED")) {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [attemptId, attemptStatus]);

  const applyServerSyncOutcome = React.useCallback(
    async (
      current: StoredExamAttempt,
      data: SyncResponseData,
      sentAnswersCount: number,
      sentEventsCount: number
    ) => {
      if (sentAnswersCount > 0 || sentEventsCount > 0) {
        await acknowledgeSyncResults({
          attemptId: current.attempt_id,
          ackedSequences: data.acked_sequences,
          ackedEventIds: data.acked_event_ids,
        });
      }

      const nextOffsetMs = computeServerOffsetMs(data.server_time_utc);
      await updateStoredAttemptMeta(current.attempt_id, {
        status: data.attempt_status,
        server_time_utc: data.server_time_utc,
        server_offset_ms: nextOffsetMs,
        server_ends_at: data.server_ends_at,
        grace_window_sec: data.grace_window_sec,
        strike_count: data.strike_count,
        total_away_seconds: data.total_away_seconds,
      });

      setAnswersByQid((prev) => {
        const next = { ...prev };
        for (const [qid, ackSeq] of Object.entries(data.acked_sequences)) {
          const existing = next[qid];
          if (existing && ackSeq > existing.acked_seq) {
            next[qid] = { ...existing, acked_seq: ackSeq };
          }
        }
        return next;
      });

      const ackedSet = new Set(data.acked_event_ids);
      if (ackedSet.size > 0) {
        setPendingEvents((prev) => prev.filter((evt) => !ackedSet.has(evt.client_event_id)));
      }

      setAttempt((prev) => {
        if (!prev || prev.attempt_id !== current.attempt_id) {
          return prev;
        }
        return {
          ...prev,
          status: data.attempt_status,
          server_time_utc: data.server_time_utc,
          server_offset_ms: nextOffsetMs,
          server_ends_at: data.server_ends_at,
          grace_window_sec: data.grace_window_sec,
          strike_count: data.strike_count,
          total_away_seconds: data.total_away_seconds,
        };
      });

      if (data.attempt_status === "IN_PROGRESS" && current.status === "LOCKED") {
        setStrikeWarningCount(null);
      }
      if (data.attempt_status === "LOCKED") {
        setStrikeWarningCount(null);
      }
    },
    []
  );

  const performSync = React.useCallback(
    async (networkHint: ExamNetworkStatus = "ONLINE") => {
      const current = attemptRef.current;
      if (!current || (current.status !== "IN_PROGRESS" && current.status !== "LOCKED")) {
        return;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setNetworkReachable(false);
        return;
      }

      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);

      try {
        const isLocked = current.status === "LOCKED";
        const batch = isLocked
          ? { answers: [], proctorEvents: [], pendingAnswerCount: 0 }
          : await getPendingSyncBatch(current.attempt_id);

        const response = await fetch("/api/v1/student/exam/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            client_sent_at: new Date().toISOString(),
            network_status: networkHint,
            answers: batch.answers,
            proctor_events: batch.proctorEvents,
          }),
        });

        if (response.status === 429) {
          const retryHeader = Number.parseInt(response.headers.get("Retry-After") ?? "5", 10);
          const delay = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader * 1000 : 5000;
          setRateLimitDelayMs(delay);
          setNetworkReachable(true);
          return;
        }

        const body = (await response.json()) as ApiResponseEnvelope<SyncResponseData>;

        if (response.ok && body.ok && body.data) {
          setRateLimitDelayMs(0);
          setNetworkReachable(true);
          setLastSyncFailed(false);
          await applyServerSyncOutcome(
            current,
            body.data,
            batch.answers.length,
            batch.proctorEvents.length
          );
          return;
        }

        const code = body.error?.code;
        if (code === "EXAM_LOCKED") {
          setNetworkReachable(true);
          setLastSyncFailed(false);
          await updateStoredAttemptMeta(current.attempt_id, { status: "LOCKED" });
          setAttempt((prev) => (prev ? { ...prev, status: "LOCKED" } : prev));
          setStrikeWarningCount(null);
          return;
        }

        if (code === "DEVICE_MISMATCH") {
          setTerminalError({
            code: "DEVICE_MISMATCH",
            message:
              body.error?.message ??
              "Sesi ujian ini telah dibuka di perangkat lain atau direset pengawas.",
          });
          return;
        }

        if (code === "LATE_CUTOFF") {
          setTerminalError({
            code: "LATE_CUTOFF",
            message:
              body.error?.message ??
              "Waktu ujian beserta tenggang waktu telah berakhir. Jawaban terlambat tidak dapat disimpan.",
          });
          return;
        }

        if (code === "DUPLICATE_CONFLICT") {
          const submittedPatch: StudentSubmitResultDto = {
            attempt_id: current.attempt_id,
            status: "SUBMITTED",
            submission_reason: "PROCTOR_FORCE",
            submitted_at: new Date().toISOString(),
            essay_review_status: "NOT_REQUIRED",
            show_score_to_student: false,
            auto_score: null,
            final_score_100: null,
          };
          await updateStoredAttemptMeta(current.attempt_id, {
            status: "SUBMITTED",
            submission_result: submittedPatch,
          });
          setAttempt((prev) =>
            prev ? { ...prev, status: "SUBMITTED", submission_result: submittedPatch } : prev
          );
          return;
        }

        if (code === "UNAUTHORIZED" || code === "FORBIDDEN_ROLE") {
          setTerminalError({
            code,
            message:
              body.error?.message ?? "Sesi ujian tidak valid atau peserta ditandai tidak hadir.",
          });
          return;
        }

        setLastSyncFailed(true);
      } catch {
        setNetworkReachable(false);
        setLastSyncFailed(true);
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
        if (syncQueuedRef.current) {
          syncQueuedRef.current = false;
          window.setTimeout(() => {
            void performSyncRef.current?.("RECONNECTING");
          }, 100);
        }
      }
    },
    [applyServerSyncOutcome]
  );

  performSyncRef.current = performSync;

  // Network online/offline listeners with immediate flush on reconnect
  React.useEffect(() => {
    function handleOnline() {
      setNetworkReachable(true);
      setLastSyncFailed(false);
      void performSyncRef.current?.("RECONNECTING");
    }

    function handleOffline() {
      setNetworkReachable(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Jittered 10-15s periodic batch sync while IN_PROGRESS; 5s polling while LOCKED
  React.useEffect(() => {
    if (!attemptId || terminalError) {
      return;
    }
    if (attemptStatus !== "IN_PROGRESS" && attemptStatus !== "LOCKED") {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) {
        return;
      }
      const baseDelay =
        attemptStatus === "LOCKED" ? LOCK_POLL_INTERVAL_MS : getNextJitteredSyncDelayMs();
      const delay = Math.max(baseDelay, rateLimitDelayMs);
      timerId = window.setTimeout(async () => {
        if (cancelled) {
          return;
        }
        await performSyncRef.current?.("ONLINE");
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [attemptId, attemptStatus, terminalError, rateLimitDelayMs]);

  // Anti-cheat: block copy/cut/paste/contextmenu & detect PAGE_EXIT with 1500ms debounce
  React.useEffect(() => {
    if (!attemptId || (attemptStatus !== "IN_PROGRESS" && attemptStatus !== "LOCKED")) {
      return;
    }

    const blockClipboardAction = (event: Event) => {
      event.preventDefault();
    };

    document.addEventListener("copy", blockClipboardAction);
    document.addEventListener("cut", blockClipboardAction);
    document.addEventListener("paste", blockClipboardAction);
    document.addEventListener("contextmenu", blockClipboardAction);

    const recordExitEvent = async () => {
      const current = attemptRef.current;
      if (!current || current.status !== "IN_PROGRESS") {
        return;
      }

      const now = Date.now();
      if (now - lastExitAtRef.current < EXIT_DEBOUNCE_MS) {
        return;
      }
      lastExitAtRef.current = now;

      const createdEvt = await enqueueProctorEvent({
        attemptId: current.attempt_id,
        durationSeconds: 1,
        occurredAt: new Date(now).toISOString(),
      });

      setPendingEvents((prev) => [...prev, createdEvt]);

      if (current.strict_mode) {
        const nextStrike = current.strike_count + 1;
        const shouldLock = nextStrike >= current.max_strikes;
        const nextStatus: ExamAttemptStatus = shouldLock ? "LOCKED" : "IN_PROGRESS";

        await updateStoredAttemptMeta(current.attempt_id, {
          strike_count: nextStrike,
          status: nextStatus,
        });

        setAttempt((prev) =>
          prev ? { ...prev, strike_count: nextStrike, status: nextStatus } : prev
        );

        if (shouldLock) {
          setStrikeWarningCount(null);
        } else {
          setStrikeWarningCount(nextStrike);
        }
      }

      void performSyncRef.current?.("ONLINE");
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void recordExitEvent();
      }
    };

    const handleWindowBlur = (event: FocusEvent) => {
      if (event.target === window) {
        void recordExitEvent();
      }
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        if (attemptRef.current?.strict_mode) {
          void recordExitEvent();
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("copy", blockClipboardAction);
      document.removeEventListener("cut", blockClipboardAction);
      document.removeEventListener("paste", blockClipboardAction);
      document.removeEventListener("contextmenu", blockClipboardAction);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [attemptId, attemptStatus]);

  const handleSubmitExam = React.useCallback(async () => {
    const current = attemptRef.current;
    if (!current || submitInFlight) {
      return;
    }

    setSubmitError(null);
    setSubmitInFlight(true);

    try {
      const batch = await getPendingSyncBatch(current.attempt_id);
      const response = await fetch("/api/v1/student/exam/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          client_sent_at: new Date().toISOString(),
          answers: batch.answers,
          proctor_events: batch.proctorEvents,
        }),
      });

      const body = (await response.json()) as ApiResponseEnvelope<StudentSubmitResultDto>;

      if (response.ok && body.ok && body.data) {
        const ackSeqs: Record<string, number> = {};
        for (const a of batch.answers) {
          ackSeqs[a.session_question_id] = a.client_seq;
        }
        await acknowledgeSyncResults({
          attemptId: current.attempt_id,
          ackedSequences: ackSeqs,
          ackedEventIds: batch.proctorEvents.map((e) => e.client_event_id),
        });
        await updateStoredAttemptMeta(current.attempt_id, {
          status: "SUBMITTED",
          submission_result: body.data,
        });
        setAttempt((prev) =>
          prev ? { ...prev, status: "SUBMITTED", submission_result: body.data ?? null } : prev
        );
        setSubmitModalOpen(false);
        return;
      }

      const code = body.error?.code;
      if (code === "EXAM_LOCKED") {
        await updateStoredAttemptMeta(current.attempt_id, { status: "LOCKED" });
        setAttempt((prev) => (prev ? { ...prev, status: "LOCKED" } : prev));
        setSubmitModalOpen(false);
        return;
      }

      if (code === "DEVICE_MISMATCH") {
        setSubmitModalOpen(false);
        setTerminalError({
          code: "DEVICE_MISMATCH",
          message:
            body.error?.message ??
            "Perangkat tidak cocok atau akses perangkat telah direset oleh pengawas.",
        });
        return;
      }

      if (code === "LATE_CUTOFF") {
        setSubmitModalOpen(false);
        setTerminalError({
          code: "LATE_CUTOFF",
          message:
            body.error?.message ??
            "Waktu ujian beserta tenggang waktu telah berakhir. Pengumpulan terlambat ditolak.",
        });
        return;
      }

      if (code === "DUPLICATE_CONFLICT") {
        const fallbackResult: StudentSubmitResultDto = {
          attempt_id: current.attempt_id,
          status: "SUBMITTED",
          submission_reason: "STUDENT",
          submitted_at: new Date().toISOString(),
          essay_review_status: "NOT_REQUIRED",
          show_score_to_student: false,
          auto_score: null,
          final_score_100: null,
        };
        await updateStoredAttemptMeta(current.attempt_id, {
          status: "SUBMITTED",
          submission_result: fallbackResult,
        });
        setAttempt((prev) =>
          prev ? { ...prev, status: "SUBMITTED", submission_result: fallbackResult } : prev
        );
        setSubmitModalOpen(false);
        return;
      }

      autoSubmittedTimeoutRef.current = false;
      setSubmitError(body.error?.message ?? "Gagal mengumpulkan ujian. Silakan coba lagi.");
    } catch {
      autoSubmittedTimeoutRef.current = false;
      setNetworkReachable(false);
      setSubmitError(
        "Koneksi terputus saat mengumpulkan ujian. Jawaban Anda aman tersimpan di HP — silakan coba lagi saat sinyal tersambung."
      );
    } finally {
      setSubmitInFlight(false);
    }
  }, [submitInFlight]);

  // Compute remaining time & grace window
  const estimatedServerNowMs = attempt ? nowMs + attempt.server_offset_ms : nowMs;
  const serverEndsAtMs = attempt ? Date.parse(attempt.server_ends_at) : 0;
  const graceEndsAtMs = attempt ? serverEndsAtMs + attempt.grace_window_sec * 1000 : 0;
  const remainingExamMs = attempt ? Math.max(0, serverEndsAtMs - estimatedServerNowMs) : 0;
  const remainingGraceMs = attempt ? Math.max(0, graceEndsAtMs - estimatedServerNowMs) : 0;
  const remainingGraceSec = Math.ceil(remainingGraceMs / 1000);
  const isInGraceWindow = Boolean(
    attempt && attempt.status === "IN_PROGRESS" && remainingExamMs === 0 && remainingGraceMs > 0
  );

  // Auto-submit when server timer reaches 0 and device is online
  React.useEffect(() => {
    if (
      !attempt ||
      attempt.status !== "IN_PROGRESS" ||
      terminalError ||
      remainingExamMs > 0 ||
      !networkReachable ||
      autoSubmittedTimeoutRef.current
    ) {
      return;
    }

    autoSubmittedTimeoutRef.current = true;
    void handleSubmitExam();
  }, [attempt, terminalError, remainingExamMs, networkReachable, handleSubmitExam]);

  const handleAnswerChange = React.useCallback(
    async (sessionQuestionId: string, payload: ExamAnswerPayload) => {
      const current = attemptRef.current;
      if (!current || current.status !== "IN_PROGRESS") {
        return;
      }

      const existing = answersByQid[sessionQuestionId];
      const nextSeq = (existing?.client_seq ?? 0) + 1;
      const optimistic: StoredExamAnswer = {
        key: `${current.attempt_id}::${sessionQuestionId}`,
        attempt_id: current.attempt_id,
        session_question_id: sessionQuestionId,
        client_seq: nextSeq,
        acked_seq: existing?.acked_seq ?? 0,
        answer_payload: payload,
        is_flagged_unsure: existing?.is_flagged_unsure ?? false,
        updated_at: Date.now(),
      };

      setAnswersByQid((prev) => ({
        ...prev,
        [sessionQuestionId]: optimistic,
      }));

      await saveLocalAnswer({
        attemptId: current.attempt_id,
        sessionQuestionId,
        answerPayload: payload,
        isFlaggedUnsure: optimistic.is_flagged_unsure,
      });
    },
    [answersByQid]
  );

  const handleToggleFlagUnsure = React.useCallback(
    async (sessionQuestionId: string) => {
      const current = attemptRef.current;
      if (!current || current.status !== "IN_PROGRESS") {
        return;
      }

      const existing = answersByQid[sessionQuestionId];
      const nextFlagged = !(existing?.is_flagged_unsure ?? false);
      const nextSeq = (existing?.client_seq ?? 0) + 1;
      const optimistic: StoredExamAnswer = {
        key: `${current.attempt_id}::${sessionQuestionId}`,
        attempt_id: current.attempt_id,
        session_question_id: sessionQuestionId,
        client_seq: nextSeq,
        acked_seq: existing?.acked_seq ?? 0,
        answer_payload: existing?.answer_payload ?? null,
        is_flagged_unsure: nextFlagged,
        updated_at: Date.now(),
      };

      setAnswersByQid((prev) => ({
        ...prev,
        [sessionQuestionId]: optimistic,
      }));

      await saveLocalAnswer({
        attemptId: current.attempt_id,
        sessionQuestionId,
        answerPayload: optimistic.answer_payload,
        isFlaggedUnsure: nextFlagged,
      });
    },
    [answersByQid]
  );

  const handleSelectQuestionIndex = React.useCallback((nextIndex: number) => {
    const current = attemptRef.current;
    if (!current) {
      return;
    }
    const clamped = Math.max(0, Math.min(nextIndex, current.questions.length - 1));
    setAttempt((prev) => (prev ? { ...prev, current_question_index: clamped } : prev));
    void saveCurrentQuestionIndex(current.attempt_id, clamped);
  }, []);

  if (!hydrated) {
    return (
      <div className="bg-canvas mx-auto flex min-h-screen w-full max-w-md items-center justify-center px-4">
        <p className="text-text-secondary text-sm">Menyiapkan ruang ujian...</p>
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col md:max-w-[680px]">
        <header className="bg-elevated border-hairline flex h-12 shrink-0 items-center justify-center border-b px-4">
          <div className="flex items-center gap-2">
            <LokaAjarMark className="h-5 w-5" />
            <span className="text-text-primary text-sm font-semibold">
              LokaAjar · Ruang Ujian Siswa
            </span>
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 py-8">
          <div className="bg-elevated border-hairline flex w-full flex-col gap-4 rounded-lg border p-6 text-center">
            <h1 className="text-text-primary text-lg font-semibold">Belum Ada Sesi Ujian Aktif</h1>
            <p className="text-text-secondary text-sm leading-relaxed">
              Silakan masuk menggunakan Kode Sesi dan PIN dari guru atau pengawas Anda.
            </p>
            <Link
              href="/masuk-ujian"
              className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-12 w-full items-center justify-center rounded-md px-4 text-sm font-semibold"
            >
              Masuk ke Gerbang Ujian
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const dirtyAnswerCount = Object.values(answersByQid).filter(
    (ans) => ans.client_seq > ans.acked_seq && ans.answer_payload !== null
  ).length;
  const pendingCount = dirtyAnswerCount + pendingEvents.length;

  let answeredCount = 0;
  let flaggedCount = 0;
  for (const q of attempt.questions) {
    const ans = answersByQid[q.session_question_id];
    if (isQuestionAnswered(ans)) {
      answeredCount += 1;
    }
    if (ans?.is_flagged_unsure) {
      flaggedCount += 1;
    }
  }

  // Terminal states (DEVICE_MISMATCH / LATE_CUTOFF / UNAUTHORIZED)
  if (terminalError) {
    return (
      <div
        data-testid={`terminal-error-${terminalError.code}`}
        className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col md:max-w-[680px]"
      >
        <header className="bg-elevated border-hairline flex h-12 shrink-0 items-center justify-center border-b px-4">
          <div className="flex items-center gap-2">
            <LokaAjarMark className="h-5 w-5" />
            <span className="text-text-primary text-sm font-semibold">{attempt.title}</span>
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 py-8">
          <div className="bg-elevated border-danger flex w-full flex-col gap-4 rounded-lg border-2 p-6 text-center">
            <div className="bg-danger-bg text-danger mx-auto flex h-14 w-14 items-center justify-center rounded-full">
              <WarningTriangleIcon className="h-7 w-7" />
            </div>
            <h1 className="text-danger text-lg font-semibold">
              {terminalError.code === "DEVICE_MISMATCH"
                ? "Perangkat Tidak Cocok"
                : terminalError.code === "LATE_CUTOFF"
                  ? "Batas Waktu Ujian Berakhir"
                  : "Sesi Ujian Berakhir"}
            </h1>
            <p className="text-text-primary text-sm leading-relaxed">{terminalError.message}</p>
            {terminalError.code === "LATE_CUTOFF" && (
              <p className="bg-subtle border-hairline text-text-secondary rounded-md border p-3 text-xs tabular-nums">
                Jawaban tersinkron di server: {answeredCount - dirtyAnswerCount} soal. Jawaban belum
                terkirim: {dirtyAnswerCount} soal.
              </p>
            )}
            <Link
              href="/masuk-ujian"
              onClick={() => {
                void clearActiveExamSession(attempt.attempt_id);
              }}
              className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-12 w-full items-center justify-center rounded-md px-4 text-sm font-semibold"
            >
              Kembali ke Gerbang Ujian
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // Submitted confirmation screen
  if (attempt.status === "SUBMITTED") {
    const result = attempt.submission_result;
    return (
      <div
        data-testid="exam-submitted-screen"
        className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col md:max-w-[680px]"
      >
        <header className="bg-elevated border-hairline flex h-12 shrink-0 items-center justify-center border-b px-4">
          <div className="flex items-center gap-2">
            <LokaAjarMark className="h-5 w-5" />
            <span className="text-text-primary text-sm font-semibold">
              LokaAjar · Selesai Ujian
            </span>
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 py-8">
          <section className="bg-elevated border-hairline flex w-full flex-col items-center gap-4 rounded-lg border p-6 text-center">
            <div className="bg-success-bg text-success flex h-16 w-16 items-center justify-center rounded-full">
              <CheckCircleIcon className="h-8 w-8" />
            </div>
            <div className="flex flex-col gap-1">
              <h1 className="text-text-primary text-xl font-semibold">
                Ujian Berhasil Dikumpulkan
              </h1>
              <p className="text-text-secondary text-sm">
                {attempt.title} · {attempt.student_name}
              </p>
            </div>

            {result?.show_score_to_student ? (
              <div className="bg-brand-tint border-brand/30 flex w-full flex-col gap-1 rounded-md border p-4">
                <span className="text-text-secondary text-xs font-medium">
                  {result.essay_review_status === "PENDING"
                    ? "Skor Sementara (Menunggu Koreksi Esai)"
                    : "Nilai Akhir Anda"}
                </span>
                <span
                  data-testid="student-final-score"
                  className="text-brand text-3xl font-bold tabular-nums"
                >
                  {result.final_score_100 !== null
                    ? result.final_score_100
                    : (result.auto_score ?? 0)}
                </span>
              </div>
            ) : (
              <p className="bg-subtle border-hairline text-text-secondary w-full rounded-md border p-3 text-sm">
                Seluruh jawaban Anda telah tersimpan. Nilai akan diumumkan oleh guru.
              </p>
            )}

            <Link
              href="/masuk-ujian"
              onClick={() => {
                void clearActiveExamSession(attempt.attempt_id);
              }}
              className="border-hairline bg-elevated hover:bg-subtle text-text-primary inline-flex min-h-12 w-full items-center justify-center rounded-md border px-4 text-sm font-semibold"
            >
              Selesai &amp; Keluar
            </Link>
          </section>
        </main>
      </div>
    );
  }

  let syncVisualState: StudentSyncVisualState = "synced";
  if (remainingExamMs === 0) {
    syncVisualState = "grace";
  } else if (!networkReachable || (pendingCount > 0 && lastSyncFailed)) {
    syncVisualState = "offline";
  } else if (isSyncing) {
    syncVisualState = "syncing";
  }

  const currentIndex = Math.max(
    0,
    Math.min(attempt.current_question_index, attempt.questions.length - 1)
  );
  const currentQuestion = attempt.questions[currentIndex];
  const currentAnswer = currentQuestion
    ? answersByQid[currentQuestion.session_question_id]
    : undefined;
  const isCurrentFlagged = Boolean(currentAnswer?.is_flagged_unsure);
  const formattedTimer = formatCountdownMs(remainingExamMs);
  const isLastQuestion = currentIndex === attempt.questions.length - 1;

  return (
    <div className="bg-canvas mx-auto flex min-h-screen w-full max-w-md flex-col select-none md:max-w-[680px]">
      {/* GM-11 Zero-Chrome Header: 1 single compact row (48px–52px) */}
      <header className="bg-elevated border-hairline sticky top-0 z-30 flex h-12 max-h-[52px] min-h-[48px] w-full items-center justify-between gap-2 border-b px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <SyncStatusPill
            state={syncVisualState}
            pendingCount={pendingCount}
            graceRemainingSeconds={remainingGraceSec}
            compact
          />
          <span
            data-testid="question-progress"
            className="text-text-secondary shrink-0 text-[11px] font-medium tabular-nums"
          >
            Soal {currentIndex + 1} / {attempt.questions.length}
          </span>
          {attempt.strict_mode && (
            <span
              data-testid="strike-counter-chip"
              aria-label={`Peringatan keluar halaman ${attempt.strike_count} dari ${attempt.max_strikes}`}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                attempt.strike_count > 0
                  ? "bg-danger-bg text-danger-fg border-danger/40"
                  : "bg-subtle text-text-secondary border-hairline"
              }`}
            >
              <WarningTriangleIcon className="h-3 w-3 shrink-0" />
              {attempt.strike_count}/{attempt.max_strikes}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            data-testid="exam-timer"
            aria-label={`Sisa waktu ${formattedTimer}`}
            className={`text-sm font-bold tabular-nums ${
              remainingExamMs <= 60_000 ? "text-danger" : "text-text-primary"
            }`}
          >
            {formattedTimer}
          </span>
          <button
            type="button"
            aria-label={`Buka daftar soal, ${attempt.questions.length} soal, ${answeredCount} terjawab`}
            data-testid="btn-question-map"
            onClick={() => setMapOpen(true)}
            className="bg-subtle border-hairline text-text-primary hover:border-brand focus-visible:border-brand inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border"
          >
            <GridIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Single-Question Viewport (1 question per fold over Warm Paper) */}
      <main className="bg-canvas flex flex-1 flex-col gap-4 px-4 py-4">
        {storageFallback.active && (
          <div
            role="alert"
            data-testid="storage-fallback-warning"
            className="bg-warning-bg border-warning text-warning-fg flex items-start gap-2 rounded-md border p-3 text-xs leading-relaxed"
          >
            <WarningTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {storageFallback.reason ??
                "Penyimpanan offline browser tidak tersedia. Jangan tutup atau muat ulang tab sebelum mengumpulkan ujian."}
            </span>
          </div>
        )}

        {isInGraceWindow && (
          <div
            role="alert"
            data-testid="grace-window-banner"
            className="bg-warning-bg border-warning text-warning-fg flex items-start gap-2 rounded-md border p-3 text-xs leading-relaxed tabular-nums"
          >
            <WarningTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Waktu ujian berakhir! Segera dekati area sinyal agar jawaban tersinkron sebelum batas
              tenggang habis ({remainingGraceSec} detik lagi).
            </span>
          </div>
        )}

        {currentQuestion && (
          <QuestionCard
            question={currentQuestion}
            questionNumber={currentIndex + 1}
            totalQuestions={attempt.questions.length}
            answerPayload={currentAnswer?.answer_payload ?? null}
            disabled={attempt.status !== "IN_PROGRESS"}
            onChangeAnswer={(payload) =>
              void handleAnswerChange(currentQuestion.session_question_id, payload)
            }
          />
        )}
      </main>

      {/* Sticky Bottom Navigation Bar (48px touch targets, 12px gaps, safe-area aware) */}
      <footer className="bg-elevated border-hairline sticky bottom-0 z-20 grid w-full grid-cols-3 items-center gap-3 border-t px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          disabled={currentIndex === 0}
          data-testid="btn-prev-question"
          onClick={() => handleSelectQuestionIndex(currentIndex - 1)}
          className="bg-elevated border-hairline text-text-primary hover:bg-subtle inline-flex min-h-12 cursor-pointer items-center justify-center rounded-md border px-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
        >
          ← Sebelumnya
        </button>

        <button
          type="button"
          aria-pressed={isCurrentFlagged}
          data-testid="btn-flag-unsure"
          onClick={() => {
            if (currentQuestion) {
              void handleToggleFlagUnsure(currentQuestion.session_question_id);
            }
          }}
          className={`inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition-colors ${
            isCurrentFlagged
              ? "bg-warning dark:text-canvas border-warning text-white"
              : "bg-warning-bg text-warning-fg border-warning/60"
          }`}
        >
          <FlagIcon className="h-4 w-4 shrink-0" />
          <span>Ragu-ragu</span>
        </button>

        {isLastQuestion ? (
          <button
            type="button"
            data-testid="btn-open-submit"
            onClick={() => {
              setSubmitError(null);
              setSubmitModalOpen(true);
            }}
            className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-12 cursor-pointer items-center justify-center rounded-md px-2 text-xs font-semibold"
          >
            Kumpulkan
          </button>
        ) : (
          <button
            type="button"
            data-testid="btn-next-question"
            onClick={() => handleSelectQuestionIndex(currentIndex + 1)}
            className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-12 cursor-pointer items-center justify-center rounded-md px-2 text-xs font-semibold"
          >
            Berikutnya →
          </button>
        )}
      </footer>

      {/* Question Map Drawer */}
      <QuestionMapDrawer
        open={mapOpen}
        questions={attempt.questions}
        answersByQuestionId={answersByQid}
        currentIndex={currentIndex}
        onSelectQuestion={handleSelectQuestionIndex}
        onClose={() => setMapOpen(false)}
        onRequestSubmit={() => {
          setSubmitError(null);
          setSubmitModalOpen(true);
        }}
      />

      {/* Strike 1–2 Warning Modal */}
      {attempt.status === "IN_PROGRESS" && strikeWarningCount !== null && (
        <div
          data-testid="strike-warning-modal"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="strike-warning-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-4"
        >
          <div className="bg-elevated border-warning flex w-full max-w-sm flex-col gap-4 rounded-lg border-2 p-5">
            <div className="flex items-center gap-3">
              <div className="bg-warning-bg text-warning flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
                <WarningTriangleIcon className="h-6 w-6" />
              </div>
              <div>
                <h2 id="strike-warning-title" className="text-text-primary text-base font-semibold">
                  Peringatan Keluar Halaman ({strikeWarningCount}/{attempt.max_strikes})
                </h2>
              </div>
            </div>

            <p className="text-text-primary text-sm leading-relaxed">
              {strikeWarningCount >= attempt.max_strikes - 1
                ? `Peringatan terakhir (${strikeWarningCount}/${attempt.max_strikes}). Keluar sekali lagi akan mengunci ujian hingga dibuka oleh guru atau pengawas.`
                : `Terdeteksi keluar halaman ujian (${strikeWarningCount}/${attempt.max_strikes}). Pastikan Mode Jangan Ganggu aktif agar ujian tidak terganggu.`}
            </p>

            <button
              type="button"
              data-testid="btn-dismiss-strike-warning"
              onClick={() => setStrikeWarningCount(null)}
              className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 w-full cursor-pointer rounded-md px-4 text-sm font-semibold"
            >
              Lanjutkan Ujian
            </button>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {submitModalOpen && (
        <div
          data-testid="submit-confirm-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-confirm-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-4"
        >
          <div className="bg-elevated border-hairline flex w-full max-w-sm flex-col gap-4 rounded-lg border p-5">
            <h2 id="submit-confirm-title" className="text-text-primary text-lg font-semibold">
              Kumpulkan Ujian?
            </h2>
            <p className="text-text-secondary text-sm leading-relaxed tabular-nums">
              Terjawab {answeredCount} dari {attempt.questions.length} soal
              {flaggedCount > 0 ? ` (${flaggedCount} ditandai ragu-ragu)` : ""}. Setelah
              dikumpulkan, jawaban tidak dapat diubah lagi.
            </p>

            {submitError && (
              <div
                role="alert"
                data-testid="submit-error"
                className="bg-danger-bg border-danger/40 text-danger-fg rounded-md border p-3 text-xs"
              >
                {submitError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={submitInFlight}
                data-testid="btn-cancel-submit"
                onClick={() => setSubmitModalOpen(false)}
                className="border-hairline bg-elevated hover:bg-subtle text-text-primary min-h-12 cursor-pointer rounded-md border px-3 text-sm font-semibold"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                disabled={submitInFlight}
                data-testid="btn-confirm-submit"
                onClick={() => void handleSubmitExam()}
                className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 cursor-pointer rounded-md px-3 text-sm font-semibold disabled:opacity-60"
              >
                {submitInFlight ? "Mengirim..." : "Ya, Kumpulkan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCR-13B: Unbypassable 3-Strike Lock Overlay */}
      {attempt.status === "LOCKED" && (
        <StrikeLockOverlay
          examTitle={attempt.title}
          formattedTimer={formattedTimer}
          strikeCount={attempt.strike_count}
          maxStrikes={attempt.max_strikes}
          answeredCount={answeredCount}
          totalQuestions={attempt.questions.length}
          studentName={attempt.student_name}
        />
      )}
    </div>
  );
}
