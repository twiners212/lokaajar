"use client";

import Dexie, { type Table } from "dexie";
import type {
  EssayReviewStatus,
  ExamAnswerPayload,
  ExamAttemptStatus,
  ExamSubmissionReason,
} from "@/db/schema/types";
import type {
  StudentExamPayloadDto,
  StudentExamQuestionDto,
} from "@/modules/exam-engine/serializer";

export interface StudentSubmitResultDto {
  attempt_id: string;
  status: "SUBMITTED";
  submission_reason: ExamSubmissionReason;
  submitted_at: string;
  essay_review_status: EssayReviewStatus;
  show_score_to_student: boolean;
  auto_score: number | null;
  final_score_100: number | null;
}

export interface StoredExamAttempt {
  attempt_id: string;
  exam_session_id: string;
  session_code: string;
  student_id: string;
  student_name: string;
  title: string;
  room_label: string | null;
  classroom_name: string;
  subject_name: string;
  status: ExamAttemptStatus;
  server_time_utc: string;
  server_offset_ms: number;
  server_started_at: string;
  server_ends_at: string;
  grace_window_sec: number;
  strict_mode: boolean;
  max_strikes: number;
  strike_count: number;
  total_away_seconds: number;
  questions: StudentExamQuestionDto[];
  current_question_index: number;
  submission_result: StudentSubmitResultDto | null;
  updated_at: number;
}

export interface StoredExamAnswer {
  key: string;
  attempt_id: string;
  session_question_id: string;
  client_seq: number;
  acked_seq: number;
  answer_payload: ExamAnswerPayload | null;
  is_flagged_unsure: boolean;
  updated_at: number;
}

export interface StoredProctorEvent {
  client_event_id: string;
  attempt_id: string;
  event_type: "PAGE_EXIT";
  duration_seconds: number;
  occurred_at: string;
  acked: boolean;
}

interface StoredMetaEntry {
  key: string;
  value: string;
}

export interface SyncQueueAnswerPayload {
  session_question_id: string;
  client_seq: number;
  answer_payload: ExamAnswerPayload;
  is_flagged_unsure: boolean;
}

export interface SyncQueueProctorEventPayload {
  client_event_id: string;
  event_type: "PAGE_EXIT";
  duration_seconds: number;
  occurred_at: string;
}

export interface HydratedExamState {
  attempt: StoredExamAttempt | null;
  answersByQuestionId: Record<string, StoredExamAnswer>;
  pendingEvents: StoredProctorEvent[];
  storageFallbackActive: boolean;
  storageFallbackReason: string | null;
}

const ACTIVE_ATTEMPT_META_KEY = "active_attempt_id";

class StudentExamDexieDb extends Dexie {
  attempts!: Table<StoredExamAttempt, string>;
  answers!: Table<StoredExamAnswer, string>;
  proctorEvents!: Table<StoredProctorEvent, string>;
  meta!: Table<StoredMetaEntry, string>;

  constructor() {
    super("lokaajar_student_exam_v1");
    this.version(1).stores({
      attempts: "attempt_id, exam_session_id, updated_at",
      answers: "key, attempt_id, session_question_id",
      proctorEvents: "client_event_id, attempt_id, acked",
      meta: "key",
    });
  }
}

interface MemoryFallbackStore {
  attempts: Map<string, StoredExamAttempt>;
  answers: Map<string, StoredExamAnswer>;
  proctorEvents: Map<string, StoredProctorEvent>;
  meta: Map<string, string>;
}

const memoryStore: MemoryFallbackStore = {
  attempts: new Map(),
  answers: new Map(),
  proctorEvents: new Map(),
  meta: new Map(),
};

let dexieInstance: StudentExamDexieDb | null = null;
let fallbackActive = false;
let fallbackReason: string | null = null;
const fallbackListeners = new Set<(active: boolean, reason: string | null) => void>();

function notifyFallbackListeners(): void {
  for (const listener of fallbackListeners) {
    listener(fallbackActive, fallbackReason);
  }
}

function classifyStorageFailure(error: unknown): string {
  const errName = error instanceof Error ? error.name : "";
  const errMsg = error instanceof Error ? error.message : String(error ?? "");
  const combined = `${errName} ${errMsg}`.toLowerCase();

  if (combined.includes("quota")) {
    return "Kuota penyimpanan browser penuh. Jawaban disimpan di memori tab — jangan tutup halaman sebelum mengumpulkan ujian.";
  }
  if (
    combined.includes("security") ||
    combined.includes("private") ||
    combined.includes("incognito")
  ) {
    return "Browser sedang dalam mode Penyamaran/Privat sehingga IndexedDB diblokir. Jawaban disimpan di memori tab — jangan muat ulang halaman.";
  }
  return "Penyimpanan offline browser (IndexedDB) tidak tersedia. Jawaban disimpan di memori sementara — jangan muat ulang halaman.";
}

function markStorageFallback(error?: unknown): void {
  const nextReason = error
    ? classifyStorageFailure(error)
    : "Penyimpanan offline browser (IndexedDB) tidak tersedia. Jawaban disimpan di memori sementara — jangan muat ulang halaman.";
  if (!fallbackActive || fallbackReason !== nextReason) {
    fallbackActive = true;
    fallbackReason = nextReason;
    notifyFallbackListeners();
  }
}

function getDexieDb(): StudentExamDexieDb | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    if (typeof window !== "undefined") {
      markStorageFallback();
    }
    return null;
  }

  if (fallbackActive) {
    return null;
  }

  if (!dexieInstance) {
    try {
      dexieInstance = new StudentExamDexieDb();
    } catch (error) {
      markStorageFallback(error);
      return null;
    }
  }
  return dexieInstance;
}

export function subscribeStorageFallback(
  listener: (active: boolean, reason: string | null) => void
): () => void {
  fallbackListeners.add(listener);
  listener(fallbackActive, fallbackReason);
  return () => {
    fallbackListeners.delete(listener);
  };
}

export function getStorageFallbackStatus(): { active: boolean; reason: string | null } {
  return { active: fallbackActive, reason: fallbackReason };
}

export function makeAnswerKey(attemptId: string, sessionQuestionId: string): string {
  return `${attemptId}::${sessionQuestionId}`;
}

export function computeServerOffsetMs(serverTimeUtc: string): number {
  const parsed = Date.parse(serverTimeUtc);
  if (Number.isNaN(parsed)) {
    return 0;
  }
  return parsed - Date.now();
}

/**
 * Persists a freshly joined/restored exam payload into IndexedDB (with in-memory fallback).
 * Preserves any higher local `client_seq` if the student already had unsynced local edits.
 */
export async function saveJoinedExamPayload(params: {
  payload: StudentExamPayloadDto;
  studentId: string;
  studentName: string;
  sessionCode: string;
}): Promise<HydratedExamState> {
  const { payload, studentId, studentName, sessionCode } = params;
  const now = Date.now();
  const offsetMs = computeServerOffsetMs(payload.server_time_utc);

  const db = getDexieDb();
  let existingAttempt: StoredExamAttempt | undefined;
  let existingAnswers: StoredExamAnswer[] = [];

  if (db) {
    try {
      existingAttempt = await db.attempts.get(payload.attempt_id);
      existingAnswers = await db.answers.where("attempt_id").equals(payload.attempt_id).toArray();
    } catch (error) {
      markStorageFallback(error);
    }
  }

  if (!existingAttempt) {
    existingAttempt = memoryStore.attempts.get(payload.attempt_id);
  }
  if (existingAnswers.length === 0) {
    existingAnswers = Array.from(memoryStore.answers.values()).filter(
      (a) => a.attempt_id === payload.attempt_id
    );
  }

  const attemptRecord: StoredExamAttempt = {
    attempt_id: payload.attempt_id,
    exam_session_id: payload.exam_session_id,
    session_code: sessionCode,
    student_id: studentId,
    student_name: studentName,
    title: payload.title,
    room_label: payload.room_label,
    classroom_name: payload.classroom_name,
    subject_name: payload.subject_name,
    status: payload.status,
    server_time_utc: payload.server_time_utc,
    server_offset_ms: offsetMs,
    server_started_at: payload.server_started_at,
    server_ends_at: payload.server_ends_at,
    grace_window_sec: payload.grace_window_sec,
    strict_mode: payload.strict_mode,
    max_strikes: payload.max_strikes,
    strike_count: payload.strike_count,
    total_away_seconds: payload.total_away_seconds,
    questions: payload.questions,
    current_question_index:
      existingAttempt && existingAttempt.current_question_index < payload.questions.length
        ? existingAttempt.current_question_index
        : 0,
    submission_result: existingAttempt?.submission_result ?? null,
    updated_at: now,
  };

  const mergedByQid = new Map<string, StoredExamAnswer>();
  for (const ans of existingAnswers) {
    mergedByQid.set(ans.session_question_id, ans);
  }

  for (const restored of payload.restored_answers) {
    const local = mergedByQid.get(restored.session_question_id);
    if (!local || restored.client_seq >= local.client_seq) {
      mergedByQid.set(restored.session_question_id, {
        key: makeAnswerKey(payload.attempt_id, restored.session_question_id),
        attempt_id: payload.attempt_id,
        session_question_id: restored.session_question_id,
        client_seq: restored.client_seq,
        acked_seq: restored.client_seq,
        answer_payload: restored.answer_payload,
        is_flagged_unsure: restored.is_flagged_unsure,
        updated_at: now,
      });
    } else {
      mergedByQid.set(restored.session_question_id, {
        ...local,
        acked_seq: Math.max(local.acked_seq, restored.client_seq),
      });
    }
  }

  const mergedAnswers = Array.from(mergedByQid.values());

  memoryStore.attempts.set(attemptRecord.attempt_id, attemptRecord);
  memoryStore.meta.set(ACTIVE_ATTEMPT_META_KEY, attemptRecord.attempt_id);
  for (const ans of mergedAnswers) {
    memoryStore.answers.set(ans.key, ans);
  }

  const activeDb = getDexieDb();
  if (activeDb) {
    try {
      await activeDb.transaction(
        "rw",
        activeDb.attempts,
        activeDb.answers,
        activeDb.meta,
        async () => {
          await activeDb.attempts.put(attemptRecord);
          await activeDb.meta.put({
            key: ACTIVE_ATTEMPT_META_KEY,
            value: attemptRecord.attempt_id,
          });
          if (mergedAnswers.length > 0) {
            await activeDb.answers.bulkPut(mergedAnswers);
          }
        }
      );
    } catch (error) {
      markStorageFallback(error);
    }
  }

  return hydrateActiveExamState();
}

/**
 * Loads the active exam attempt, answers, and unacked proctor events from Dexie (or fallback memory).
 */
export async function hydrateActiveExamState(): Promise<HydratedExamState> {
  const db = getDexieDb();
  let attempt: StoredExamAttempt | null = null;
  let answers: StoredExamAnswer[] = [];
  let events: StoredProctorEvent[] = [];

  if (db) {
    try {
      const metaEntry = await db.meta.get(ACTIVE_ATTEMPT_META_KEY);
      if (metaEntry?.value) {
        attempt = (await db.attempts.get(metaEntry.value)) ?? null;
      }
      if (!attempt) {
        const latest = await db.attempts.orderBy("updated_at").reverse().first();
        attempt = latest ?? null;
      }
      if (attempt) {
        answers = await db.answers.where("attempt_id").equals(attempt.attempt_id).toArray();
        const allEvents = await db.proctorEvents
          .where("attempt_id")
          .equals(attempt.attempt_id)
          .toArray();
        events = allEvents.filter((evt) => !evt.acked);

        memoryStore.attempts.set(attempt.attempt_id, attempt);
        memoryStore.meta.set(ACTIVE_ATTEMPT_META_KEY, attempt.attempt_id);
        for (const ans of answers) {
          memoryStore.answers.set(ans.key, ans);
        }
        for (const evt of allEvents) {
          memoryStore.proctorEvents.set(evt.client_event_id, evt);
        }
      }
    } catch (error) {
      markStorageFallback(error);
    }
  }

  if (!attempt) {
    const activeId = memoryStore.meta.get(ACTIVE_ATTEMPT_META_KEY);
    if (activeId) {
      attempt = memoryStore.attempts.get(activeId) ?? null;
    }
    if (!attempt && memoryStore.attempts.size > 0) {
      const all = Array.from(memoryStore.attempts.values()).sort(
        (a, b) => b.updated_at - a.updated_at
      );
      attempt = all[0] ?? null;
    }
    if (attempt) {
      answers = Array.from(memoryStore.answers.values()).filter(
        (a) => a.attempt_id === attempt!.attempt_id
      );
      events = Array.from(memoryStore.proctorEvents.values()).filter(
        (evt) => evt.attempt_id === attempt!.attempt_id && !evt.acked
      );
    }
  }

  const answersByQuestionId: Record<string, StoredExamAnswer> = {};
  for (const ans of answers) {
    answersByQuestionId[ans.session_question_id] = ans;
  }

  return {
    attempt,
    answersByQuestionId,
    pendingEvents: events,
    storageFallbackActive: fallbackActive,
    storageFallbackReason: fallbackReason,
  };
}

/**
 * Updates a single answer or unsure flag locally with strictly monotonic `client_seq`.
 */
export async function saveLocalAnswer(params: {
  attemptId: string;
  sessionQuestionId: string;
  answerPayload: ExamAnswerPayload | null;
  isFlaggedUnsure: boolean;
}): Promise<StoredExamAnswer> {
  const { attemptId, sessionQuestionId, answerPayload, isFlaggedUnsure } = params;
  const key = makeAnswerKey(attemptId, sessionQuestionId);
  const now = Date.now();

  let existing = memoryStore.answers.get(key);
  const db = getDexieDb();
  if (!existing && db) {
    try {
      existing = await db.answers.get(key);
    } catch (error) {
      markStorageFallback(error);
    }
  }

  const nextSeq = (existing?.client_seq ?? 0) + 1;
  const record: StoredExamAnswer = {
    key,
    attempt_id: attemptId,
    session_question_id: sessionQuestionId,
    client_seq: nextSeq,
    acked_seq: existing?.acked_seq ?? 0,
    answer_payload: answerPayload,
    is_flagged_unsure: isFlaggedUnsure,
    updated_at: now,
  };

  memoryStore.answers.set(key, record);

  const activeDb = getDexieDb();
  if (activeDb) {
    try {
      await activeDb.answers.put(record);
    } catch (error) {
      markStorageFallback(error);
    }
  }

  return record;
}

/**
 * Persists the current question index so page reloads return the student to the same question.
 */
export async function saveCurrentQuestionIndex(attemptId: string, index: number): Promise<void> {
  const memAttempt = memoryStore.attempts.get(attemptId);
  if (memAttempt) {
    memoryStore.attempts.set(attemptId, {
      ...memAttempt,
      current_question_index: index,
      updated_at: Date.now(),
    });
  }

  const db = getDexieDb();
  if (db) {
    try {
      await db.attempts.update(attemptId, {
        current_question_index: index,
        updated_at: Date.now(),
      });
    } catch (error) {
      markStorageFallback(error);
    }
  }
}

/**
 * Enqueues a PAGE_EXIT proctor event locally for guaranteed delivery on next sync.
 */
export async function enqueueProctorEvent(params: {
  attemptId: string;
  durationSeconds: number;
  occurredAt?: string;
}): Promise<StoredProctorEvent> {
  const clientEventId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `evt-${crypto.randomUUID()}`
      : `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const record: StoredProctorEvent = {
    client_event_id: clientEventId,
    attempt_id: params.attemptId,
    event_type: "PAGE_EXIT",
    duration_seconds: Math.max(0, Math.floor(params.durationSeconds)),
    occurred_at: params.occurredAt ?? new Date().toISOString(),
    acked: false,
  };

  memoryStore.proctorEvents.set(record.client_event_id, record);

  const db = getDexieDb();
  if (db) {
    try {
      await db.proctorEvents.put(record);
    } catch (error) {
      markStorageFallback(error);
    }
  }

  return record;
}

/**
 * Updates local attempt metadata (status, strike_count, server_ends_at, offset, submission_result).
 */
export async function updateStoredAttemptMeta(
  attemptId: string,
  patch: Partial<
    Pick<
      StoredExamAttempt,
      | "status"
      | "server_time_utc"
      | "server_offset_ms"
      | "server_ends_at"
      | "grace_window_sec"
      | "strike_count"
      | "total_away_seconds"
      | "submission_result"
    >
  >
): Promise<void> {
  const now = Date.now();
  const memAttempt = memoryStore.attempts.get(attemptId);
  if (memAttempt) {
    memoryStore.attempts.set(attemptId, {
      ...memAttempt,
      ...patch,
      updated_at: now,
    });
  }

  const db = getDexieDb();
  if (db) {
    try {
      await db.attempts.update(attemptId, {
        ...patch,
        updated_at: now,
      });
    } catch (error) {
      markStorageFallback(error);
    }
  }
}

/**
 * Returns pending (dirty) answers and unacked proctor events ready to send to `/sync` or `/submit`.
 */
export async function getPendingSyncBatch(attemptId: string): Promise<{
  answers: SyncQueueAnswerPayload[];
  proctorEvents: SyncQueueProctorEventPayload[];
  pendingAnswerCount: number;
}> {
  let allAnswers: StoredExamAnswer[] = [];
  let allEvents: StoredProctorEvent[] = [];

  const db = getDexieDb();
  if (db) {
    try {
      allAnswers = await db.answers.where("attempt_id").equals(attemptId).toArray();
      allEvents = await db.proctorEvents.where("attempt_id").equals(attemptId).toArray();
    } catch (error) {
      markStorageFallback(error);
    }
  }

  if (allAnswers.length === 0) {
    allAnswers = Array.from(memoryStore.answers.values()).filter((a) => a.attempt_id === attemptId);
  }
  if (allEvents.length === 0) {
    allEvents = Array.from(memoryStore.proctorEvents.values()).filter(
      (e) => e.attempt_id === attemptId
    );
  }

  const dirtyAnswers = allAnswers.filter(
    (ans) => ans.client_seq > ans.acked_seq && ans.answer_payload !== null
  );

  const answersPayload: SyncQueueAnswerPayload[] = dirtyAnswers.map((ans) => ({
    session_question_id: ans.session_question_id,
    client_seq: ans.client_seq,
    answer_payload: ans.answer_payload!,
    is_flagged_unsure: ans.is_flagged_unsure,
  }));

  const unackedEvents = allEvents.filter((evt) => !evt.acked);
  const eventsPayload: SyncQueueProctorEventPayload[] = unackedEvents.map((evt) => ({
    client_event_id: evt.client_event_id,
    event_type: evt.event_type,
    duration_seconds: evt.duration_seconds,
    occurred_at: evt.occurred_at,
  }));

  return {
    answers: answersPayload,
    proctorEvents: eventsPayload,
    pendingAnswerCount: dirtyAnswers.length,
  };
}

/**
 * Marks synced answer sequences and proctor event IDs as acknowledged by the server.
 */
export async function acknowledgeSyncResults(params: {
  attemptId: string;
  ackedSequences: Record<string, number>;
  ackedEventIds: string[];
}): Promise<void> {
  const { attemptId, ackedSequences, ackedEventIds } = params;

  for (const [qid, ackSeq] of Object.entries(ackedSequences)) {
    const key = makeAnswerKey(attemptId, qid);
    const mem = memoryStore.answers.get(key);
    if (mem && ackSeq > mem.acked_seq) {
      memoryStore.answers.set(key, { ...mem, acked_seq: ackSeq });
    }
  }

  for (const evtId of ackedEventIds) {
    const evt = memoryStore.proctorEvents.get(evtId);
    if (evt) {
      memoryStore.proctorEvents.set(evtId, { ...evt, acked: true });
    }
  }

  const db = getDexieDb();
  if (db) {
    try {
      await db.transaction("rw", db.answers, db.proctorEvents, async () => {
        for (const [qid, ackSeq] of Object.entries(ackedSequences)) {
          const key = makeAnswerKey(attemptId, qid);
          const existing = await db.answers.get(key);
          if (existing && ackSeq > existing.acked_seq) {
            await db.answers.update(key, { acked_seq: ackSeq });
          }
        }
        for (const evtId of ackedEventIds) {
          await db.proctorEvents.update(evtId, { acked: true });
        }
      });
    } catch (error) {
      markStorageFallback(error);
    }
  }
}

/**
 * Clears active attempt pointer when student explicitly exits after finishing an exam.
 */
export async function clearActiveExamSession(attemptId: string): Promise<void> {
  memoryStore.attempts.delete(attemptId);
  if (memoryStore.meta.get(ACTIVE_ATTEMPT_META_KEY) === attemptId) {
    memoryStore.meta.delete(ACTIVE_ATTEMPT_META_KEY);
  }
  for (const [key, ans] of memoryStore.answers.entries()) {
    if (ans.attempt_id === attemptId) {
      memoryStore.answers.delete(key);
    }
  }
  for (const [id, evt] of memoryStore.proctorEvents.entries()) {
    if (evt.attempt_id === attemptId) {
      memoryStore.proctorEvents.delete(id);
    }
  }

  const db = getDexieDb();
  if (db) {
    try {
      await db.transaction("rw", db.attempts, db.answers, db.proctorEvents, db.meta, async () => {
        await db.attempts.delete(attemptId);
        await db.answers.where("attempt_id").equals(attemptId).delete();
        await db.proctorEvents.where("attempt_id").equals(attemptId).delete();
        const metaEntry = await db.meta.get(ACTIVE_ATTEMPT_META_KEY);
        if (metaEntry?.value === attemptId) {
          await db.meta.delete(ACTIVE_ATTEMPT_META_KEY);
        }
      });
    } catch (error) {
      markStorageFallback(error);
    }
  }
}
