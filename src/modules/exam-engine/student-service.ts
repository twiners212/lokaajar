import crypto from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { verifyPassword } from "better-auth/crypto";
import { getDb, withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  classrooms,
  examAnswers,
  examAttempts,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
  students,
  subjects,
  subscriptionPlans,
  tenantSubscriptions,
} from "../../db/schema";
import { getDbSchemaName } from "../../db/schema/schema-base";
import type { ExamAnswerPayload, ExamQuestionSnapshotJson } from "../../db/schema/types";
import { getEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import { createTenantSignedUrl, MAX_SIGNED_URL_TTL_SECONDS } from "../../lib/storage";
import { generateUuidV7 } from "../../lib/uuid";
import { IdentityTenantError } from "../identity-tenant/session-guard";
import {
  buildExamSessionSetCookieHeader,
  computeExamJwtExpiryEpochSec,
  generateDeviceTokenPair,
  readExamSessionCookie,
  signExamSessionJwt,
  verifyDeviceTokenHashMatch,
  verifyExamSessionJwt,
  type ExamSessionJwtClaims,
} from "./jwt";
import type {
  StudentExamJoinInput,
  StudentExamLookupInput,
  StudentExamSubmitInput,
  StudentExamSyncInput,
} from "./schemas";
import { serializeStudentExamPayload } from "./serializer";
import {
  applyProctorStrikes,
  computeAttemptScores,
  evaluateGraceWindowCutoff,
  gradeObjectiveQuestion,
  selectHighestSeqAnswers,
  type GradedQuestionResult,
  type IncomingSyncAnswerItem,
} from "./state-machine";

interface ResolvedExamSessionCodeRow {
  exam_session_id: string;
  tenant_id: string;
  status: string;
}

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === "string") {
      return nested;
    }
  }
  return undefined;
}

async function resolveExamSessionByCode(sessionCode: string): Promise<ResolvedExamSessionCodeRow> {
  const db = getDb();
  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."resolve_exam_session_by_code"`);
  const result = await db.execute(
    sql`SELECT exam_session_id, tenant_id, status FROM ${fnIdentifier}(${sessionCode})`
  );
  const rows = result as unknown as ResolvedExamSessionCodeRow[];
  const resolved = rows[0];
  if (!resolved) {
    throw new IdentityTenantError(
      "NOT_FOUND",
      "Kode sesi ujian tidak ditemukan atau sekolah tidak aktif.",
      404
    );
  }
  return resolved;
}

async function loadAndVerifySessionCredentials(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    examSessionId: string;
    pin: string;
    activeToken?: string;
    now: Date;
  }
) {
  const [row] = await tx
    .select({
      session: examSessions,
      classroom_name: classrooms.name,
      subject_name: subjects.name,
    })
    .from(examSessions)
    .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
    .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
    .where(
      and(eq(examSessions.id, params.examSessionId), eq(examSessions.tenant_id, params.tenantId))
    )
    .limit(1);

  if (!row) {
    throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
  }

  const { session } = row;
  const pinValid = await verifyPassword({
    hash: session.pin_hash,
    password: params.pin,
  });
  if (!pinValid) {
    throw new IdentityTenantError("UNAUTHORIZED", "Kode sesi atau PIN ujian tidak valid.", 401);
  }

  if (session.status === "DRAFT") {
    throw new IdentityTenantError("DUPLICATE_CONFLICT", "Sesi ujian belum dibuka oleh guru.", 409);
  }

  if (session.status === "CLOSED" || session.status === "ARCHIVED") {
    throw new IdentityTenantError("DUPLICATE_CONFLICT", "Sesi ujian sudah ditutup.", 409);
  }

  if (session.active_token !== null) {
    const providedToken = params.activeToken?.trim().toUpperCase() ?? "";
    if (
      providedToken.length !== session.active_token.length ||
      !crypto.timingSafeEqual(
        Buffer.from(providedToken, "utf8"),
        Buffer.from(session.active_token.toUpperCase(), "utf8")
      )
    ) {
      throw new IdentityTenantError(
        "UNAUTHORIZED",
        "Token sesi ujian tidak valid atau sudah diperbarui oleh pengawas.",
        401
      );
    }
  }

  if (session.scheduled_start_at && params.now.getTime() < session.scheduled_start_at.getTime()) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Sesi ujian belum memasuki waktu mulai terjadwal.",
      403
    );
  }

  if (
    session.scheduled_end_at &&
    params.now.getTime() > session.scheduled_end_at.getTime() + session.grace_window_sec * 1000
  ) {
    throw new IdentityTenantError(
      "LATE_CUTOFF",
      "Jadwal pelaksanaan sesi ujian telah berakhir.",
      422
    );
  }

  return row;
}

async function assertConcurrentExamQuotaAvailable(
  tx: LokaAjarDbTransaction,
  tenantId: string
): Promise<void> {
  const [subRow] = await tx
    .select({
      maxConcurrentExam: subscriptionPlans.max_concurrent_exam,
      currentPeriodEnd: tenantSubscriptions.current_period_end,
    })
    .from(tenantSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
    .where(
      and(eq(tenantSubscriptions.tenant_id, tenantId), eq(tenantSubscriptions.status, "ACTIVE"))
    )
    .limit(1);

  if (!subRow) {
    return;
  }

  if (subRow.currentPeriodEnd.getTime() <= Date.now()) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      "Paket langganan sekolah telah berakhir.",
      422
    );
  }

  const activeRows = await tx
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.tenant_id, tenantId),
        inArray(examAttempts.status, ["IN_PROGRESS", "LOCKED"])
      )
    );

  const activeCount = activeRows[0]?.total ?? 0;
  if (activeCount >= subRow.maxConcurrentExam) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      `Batas peserta ujian serentak (${subRow.maxConcurrentExam}) pada paket aktif telah tercapai.`,
      422
    );
  }
}

async function resolveQuestionMediaSignedUrl(
  tenantId: string,
  mediaPath: string | null
): Promise<string | null> {
  if (!mediaPath) {
    return null;
  }
  try {
    const { signedUrl } = await createTenantSignedUrl(
      tenantId,
      mediaPath,
      MAX_SIGNED_URL_TTL_SECONDS
    );
    return signedUrl;
  } catch (error) {
    logger.warn({
      module: "exam-engine",
      event: "student_question_media_signed_url_failed",
      tenant_id: tenantId,
      error,
    });
    return null;
  }
}

function assertAnswerPayloadMatchesQuestion(
  snapshot: ExamQuestionSnapshotJson,
  payload: ExamAnswerPayload,
  sessionQuestionId: string
): void {
  switch (snapshot.question_type) {
    case "MCQ": {
      if (!("selected_key" in payload) || snapshot.options_json.type !== "MCQ") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Format jawaban Pilihan Ganda tidak valid.",
          400,
          [{ field: `answers.${sessionQuestionId}`, issue: "Harus memilih selected_key" }]
        );
      }
      const validKeys = new Set(snapshot.options_json.options.map((opt) => opt.key));
      if (!validKeys.has(payload.selected_key)) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Opsi jawaban tidak tersedia pada butir soal ini.",
          400,
          [{ field: `answers.${sessionQuestionId}`, issue: "Opsi tidak valid" }]
        );
      }
      return;
    }

    case "SHORT_ANSWER":
    case "ESSAY": {
      if (!("text" in payload)) {
        throw new IdentityTenantError("VALIDATION_ERROR", "Format jawaban teks tidak valid.", 400, [
          { field: `answers.${sessionQuestionId}`, issue: "Harus menyertakan field text" },
        ]);
      }
      return;
    }

    case "MATCHING": {
      if (!("pairs" in payload) || snapshot.options_json.type !== "MATCHING") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Format jawaban Menjodohkan tidak valid.",
          400,
          [{ field: `answers.${sessionQuestionId}`, issue: "Harus menyertakan field pairs" }]
        );
      }
      const validPairIds = new Set(snapshot.options_json.pairs.map((p) => p.pair_id));
      for (const pair of payload.pairs) {
        if (!validPairIds.has(pair.pair_id)) {
          throw new IdentityTenantError(
            "VALIDATION_ERROR",
            "ID premis pasangan tidak valid.",
            400,
            [
              {
                field: `answers.${sessionQuestionId}`,
                issue: `pair_id ${pair.pair_id} tidak dikenal`,
              },
            ]
          );
        }
      }
      return;
    }
  }
}

async function upsertAnswersIdempotently(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    attemptId: string;
    sessionId: string;
    incomingAnswers: readonly IncomingSyncAnswerItem[];
    now: Date;
  }
): Promise<Record<string, number>> {
  const deduped = selectHighestSeqAnswers(params.incomingAnswers);
  if (deduped.length === 0) {
    return {};
  }

  const questionRows = await tx
    .select({
      id: examSessionQuestions.id,
      question_snapshot_json: examSessionQuestions.question_snapshot_json,
    })
    .from(examSessionQuestions)
    .where(
      and(
        eq(examSessionQuestions.exam_session_id, params.sessionId),
        eq(examSessionQuestions.tenant_id, params.tenantId)
      )
    );
  const questionById = new Map(questionRows.map((q) => [q.id, q.question_snapshot_json]));

  for (const item of deduped) {
    const snapshot = questionById.get(item.session_question_id);
    if (!snapshot) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Butir soal tidak terdaftar pada sesi ujian ini.",
        400,
        [{ field: "answers.session_question_id", issue: "Soal bukan bagian dari sesi ujian" }]
      );
    }
    assertAnswerPayloadMatchesQuestion(snapshot, item.answer_payload, item.session_question_id);
  }

  const answerRows = deduped.map((item) => ({
    id: generateUuidV7(),
    tenant_id: params.tenantId,
    attempt_id: params.attemptId,
    session_question_id: item.session_question_id,
    client_seq: item.client_seq,
    answer_payload: item.answer_payload,
    is_flagged_unsure: item.is_flagged_unsure,
    synced_at: params.now,
    created_at: params.now,
    updated_at: params.now,
  }));

  await tx
    .insert(examAnswers)
    .values(answerRows)
    .onConflictDoUpdate({
      target: [examAnswers.attempt_id, examAnswers.session_question_id],
      set: {
        client_seq: sql`excluded.client_seq`,
        answer_payload: sql`excluded.answer_payload`,
        is_flagged_unsure: sql`excluded.is_flagged_unsure`,
        synced_at: sql`excluded.synced_at`,
        updated_at: sql`excluded.updated_at`,
      },
      setWhere: sql`excluded.client_seq > ${examAnswers.client_seq}`,
    });

  const targetIds = deduped.map((item) => item.session_question_id);
  const persistedRows = await tx
    .select({
      session_question_id: examAnswers.session_question_id,
      client_seq: examAnswers.client_seq,
    })
    .from(examAnswers)
    .where(
      and(
        eq(examAnswers.tenant_id, params.tenantId),
        eq(examAnswers.attempt_id, params.attemptId),
        inArray(examAnswers.session_question_id, targetIds)
      )
    );

  const ackedSequences: Record<string, number> = {};
  for (const row of persistedRows) {
    ackedSequences[row.session_question_id] = row.client_seq;
  }
  return ackedSequences;
}

async function insertProctorEventsIdempotently(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    examSessionId: string;
    attemptId: string;
    events: ReadonlyArray<{
      client_event_id: string;
      event_type: "PAGE_EXIT";
      duration_seconds: number;
    }>;
  }
): Promise<{
  newlyInsertedEvents: Array<{
    client_event_id: string;
    event_type: "PAGE_EXIT";
    duration_seconds: number;
  }>;
  ackedEventIds: string[];
}> {
  if (params.events.length === 0) {
    return { newlyInsertedEvents: [], ackedEventIds: [] };
  }

  // Deduplicate within the incoming request array while preserving first occurrence
  const uniqueEventsMap = new Map<
    string,
    { client_event_id: string; event_type: "PAGE_EXIT"; duration_seconds: number }
  >();
  for (const evt of params.events) {
    if (!uniqueEventsMap.has(evt.client_event_id)) {
      uniqueEventsMap.set(evt.client_event_id, evt);
    }
  }
  const uniqueEvents = Array.from(uniqueEventsMap.values());
  const eventIds = uniqueEvents.map((e) => e.client_event_id);

  const existingLogs = await tx
    .select({ client_event_id: examProctorLogs.client_event_id })
    .from(examProctorLogs)
    .where(
      and(
        eq(examProctorLogs.tenant_id, params.tenantId),
        eq(examProctorLogs.attempt_id, params.attemptId),
        inArray(examProctorLogs.client_event_id, eventIds)
      )
    );

  const alreadyRecorded = new Set(
    existingLogs.map((l) => l.client_event_id).filter((id): id is string => typeof id === "string")
  );

  const newlyInsertedEvents: Array<{
    client_event_id: string;
    event_type: "PAGE_EXIT";
    duration_seconds: number;
  }> = [];

  for (const evt of uniqueEvents) {
    if (alreadyRecorded.has(evt.client_event_id)) {
      continue;
    }
    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: params.tenantId,
      exam_session_id: params.examSessionId,
      attempt_id: params.attemptId,
      actor_type: "STUDENT_CLIENT",
      actor_user_id: null,
      event_type: "PAGE_EXIT",
      client_event_id: evt.client_event_id,
      duration_seconds: Math.max(0, Math.floor(evt.duration_seconds)),
    });
    newlyInsertedEvents.push(evt);
  }

  return {
    newlyInsertedEvents,
    ackedEventIds: eventIds,
  };
}

/**
 * `POST /api/v1/student/exam/lookup` (`FR-010`).
 * Returns ONLY session metadata + `{ id, full_name }` student roster (zero NIS/PII).
 */
export async function lookupExamSessionForStudent(input: StudentExamLookupInput) {
  const resolved = await resolveExamSessionByCode(input.session_code);
  const now = new Date();

  return withTenantContext(resolved.tenant_id, async (tx) => {
    const { session, classroom_name, subject_name } = await loadAndVerifySessionCredentials(tx, {
      tenantId: resolved.tenant_id,
      examSessionId: resolved.exam_session_id,
      pin: input.pin,
      activeToken: input.active_token,
      now,
    });

    const classStudents = await tx
      .select({
        id: students.id,
        full_name: students.full_name,
      })
      .from(students)
      .where(
        and(
          eq(students.tenant_id, resolved.tenant_id),
          eq(students.classroom_id, session.classroom_id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name));

    return {
      exam_session: {
        id: session.id,
        title: session.title,
        room_label: session.room_label,
        classroom_name,
        subject_name,
        duration_minutes: session.duration_minutes,
        grace_window_sec: session.grace_window_sec,
        strict_mode: session.strict_mode,
        max_strikes: session.max_strikes,
        requires_active_token: session.active_token !== null,
        scheduled_start_at: session.scheduled_start_at?.toISOString() ?? null,
        scheduled_end_at: session.scheduled_end_at?.toISOString() ?? null,
      },
      students: classStudents.map((s) => ({
        id: s.id,
        full_name: s.full_name,
      })),
    };
  });
}

/**
 * `POST /api/v1/student/exam/join` (`FR-010`, `SEC-001`, `SEC-003`).
 * Enforces 1-device session binding (`409 DEVICE_MISMATCH`), issues `HttpOnly`
 * Exam Session JWT cookie, and returns allowlisted questions without answer keys.
 */
export async function joinExamSessionForStudent(input: StudentExamJoinInput, request: Request) {
  const resolved = await resolveExamSessionByCode(input.session_code);
  const now = new Date();
  const existingCookieToken = readExamSessionCookie(request);
  const existingClaims = existingCookieToken ? verifyExamSessionJwt(existingCookieToken) : null;
  const responseKeySecret = getEnv().EXAM_JWT_SECRET;

  const result = await withTenantContext(resolved.tenant_id, async (tx) => {
    const { session, classroom_name, subject_name } = await loadAndVerifySessionCredentials(tx, {
      tenantId: resolved.tenant_id,
      examSessionId: resolved.exam_session_id,
      pin: input.pin,
      activeToken: input.active_token,
      now,
    });

    const [student] = await tx
      .select({
        id: students.id,
        full_name: students.full_name,
      })
      .from(students)
      .where(
        and(
          eq(students.id, input.student_id),
          eq(students.classroom_id, session.classroom_id),
          eq(students.tenant_id, resolved.tenant_id),
          eq(students.is_active, true)
        )
      )
      .limit(1);

    if (!student) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Nama siswa tidak terdaftar pada kelas sesi ujian ini.",
        404
      );
    }

    const [existingAttempt] = await tx
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.exam_session_id, session.id),
          eq(examAttempts.student_id, student.id),
          eq(examAttempts.tenant_id, resolved.tenant_id)
        )
      )
      .for("update")
      .limit(1);

    let boundAttempt: typeof examAttempts.$inferSelect;
    let boundDeviceTokenHash: string;

    if (existingAttempt) {
      if (existingAttempt.status === "SUBMITTED") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Anda sudah mengumpulkan ujian ini.",
          409
        );
      }

      if (existingAttempt.status === "ABSENT") {
        throw new IdentityTenantError(
          "FORBIDDEN_ROLE",
          "Anda telah ditandai tidak hadir oleh pengawas.",
          403
        );
      }

      if (existingAttempt.device_token_hash !== null) {
        const isSameBoundDevice =
          existingClaims !== null &&
          existingClaims.attempt_id === existingAttempt.id &&
          existingClaims.exam_session_id === session.id &&
          existingClaims.tenant_id === resolved.tenant_id &&
          verifyDeviceTokenHashMatch(
            existingAttempt.device_token_hash,
            existingClaims.device_token_hash
          );

        if (!isSameBoundDevice) {
          throw new IdentityTenantError(
            "DEVICE_MISMATCH",
            "Sesi ujian ini sudah terikat pada perangkat lain. Minta Pengawas menekan Reset Perangkat jika ingin berganti perangkat.",
            409
          );
        }

        boundDeviceTokenHash = existingAttempt.device_token_hash;
        const [touched] = await tx
          .update(examAttempts)
          .set({
            last_heartbeat_at: now,
            is_away: false,
            updated_at: now,
          })
          .where(
            and(
              eq(examAttempts.id, existingAttempt.id),
              eq(examAttempts.tenant_id, resolved.tenant_id)
            )
          )
          .returning();
        boundAttempt = touched ?? existingAttempt;
      } else {
        // Proctor executed Reset Perangkat (device_token_hash is null) or attempt was NOT_STARTED
        if (existingAttempt.status === "NOT_STARTED") {
          if (session.scheduled_end_at && now.getTime() >= session.scheduled_end_at.getTime()) {
            throw new IdentityTenantError(
              "LATE_CUTOFF",
              "Jadwal pelaksanaan sesi ujian telah berakhir.",
              422
            );
          }
          await assertConcurrentExamQuotaAvailable(tx, resolved.tenant_id);
        }

        const pair = generateDeviceTokenPair();
        boundDeviceTokenHash = pair.deviceTokenHash;

        const durationEndMs = now.getTime() + session.duration_minutes * 60_000;
        const cappedEndMs = session.scheduled_end_at
          ? Math.min(durationEndMs, session.scheduled_end_at.getTime())
          : durationEndMs;
        const serverStartedAt = existingAttempt.server_started_at ?? now;
        const serverEndsAt = existingAttempt.server_ends_at ?? new Date(cappedEndMs);
        const nextStatus =
          existingAttempt.status === "NOT_STARTED" ? "IN_PROGRESS" : existingAttempt.status;

        const [updated] = await tx
          .update(examAttempts)
          .set({
            status: nextStatus,
            device_token_hash: boundDeviceTokenHash,
            server_started_at: serverStartedAt,
            server_ends_at: serverEndsAt,
            last_heartbeat_at: now,
            is_away: false,
            updated_at: now,
          })
          .where(
            and(
              eq(examAttempts.id, existingAttempt.id),
              eq(examAttempts.tenant_id, resolved.tenant_id)
            )
          )
          .returning();
        boundAttempt = updated ?? existingAttempt;
      }
    } else {
      if (session.scheduled_end_at && now.getTime() >= session.scheduled_end_at.getTime()) {
        throw new IdentityTenantError(
          "LATE_CUTOFF",
          "Jadwal pelaksanaan sesi ujian telah berakhir.",
          422
        );
      }

      await assertConcurrentExamQuotaAvailable(tx, resolved.tenant_id);

      const pair = generateDeviceTokenPair();
      boundDeviceTokenHash = pair.deviceTokenHash;

      const questionOrderSeed = crypto.randomInt(1, 2_147_483_647);
      const durationEndMs = now.getTime() + session.duration_minutes * 60_000;
      const cappedEndMs = session.scheduled_end_at
        ? Math.min(durationEndMs, session.scheduled_end_at.getTime())
        : durationEndMs;
      const serverEndsAt = new Date(cappedEndMs);

      try {
        const [inserted] = await tx
          .insert(examAttempts)
          .values({
            id: generateUuidV7(),
            tenant_id: resolved.tenant_id,
            exam_session_id: session.id,
            student_id: student.id,
            status: "IN_PROGRESS",
            device_token_hash: boundDeviceTokenHash,
            question_order_seed: questionOrderSeed,
            server_started_at: now,
            server_ends_at: serverEndsAt,
            last_heartbeat_at: now,
            is_away: false,
          })
          .returning();

        if (!inserted) {
          throw new IdentityTenantError("INTERNAL_ERROR", "Gagal memulai sesi ujian.", 500);
        }
        boundAttempt = inserted;
      } catch (error) {
        if (extractPgErrorCode(error) === "23505") {
          throw new IdentityTenantError(
            "DEVICE_MISMATCH",
            "Sesi ujian ini sudah dimulai di perangkat lain.",
            409
          );
        }
        throw error;
      }
    }

    const snapshotRows = await tx
      .select({
        id: examSessionQuestions.id,
        order_index: examSessionQuestions.order_index,
        weight: examSessionQuestions.weight,
        question_snapshot_json: examSessionQuestions.question_snapshot_json,
      })
      .from(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, session.id),
          eq(examSessionQuestions.tenant_id, resolved.tenant_id)
        )
      )
      .orderBy(asc(examSessionQuestions.order_index));

    const restoredAnswerRows = await tx
      .select({
        session_question_id: examAnswers.session_question_id,
        client_seq: examAnswers.client_seq,
        answer_payload: examAnswers.answer_payload,
        is_flagged_unsure: examAnswers.is_flagged_unsure,
        synced_at: examAnswers.synced_at,
      })
      .from(examAnswers)
      .where(
        and(
          eq(examAnswers.attempt_id, boundAttempt.id),
          eq(examAnswers.tenant_id, resolved.tenant_id)
        )
      );

    return {
      session,
      classroom_name,
      subject_name,
      attempt: boundAttempt,
      deviceTokenHash: boundDeviceTokenHash,
      snapshotRows,
      restoredAnswerRows,
    };
  });

  const questionsWithSignedUrls = await Promise.all(
    result.snapshotRows.map(async (q) => ({
      ...q,
      media_signed_url: await resolveQuestionMediaSignedUrl(
        resolved.tenant_id,
        q.question_snapshot_json.media_path
      ),
    }))
  );

  const serverStartedAt = result.attempt.server_started_at ?? now;
  const serverEndsAt =
    result.attempt.server_ends_at ??
    new Date(serverStartedAt.getTime() + result.session.duration_minutes * 60_000);

  const payload = serializeStudentExamPayload({
    attempt: {
      id: result.attempt.id,
      exam_session_id: result.attempt.exam_session_id,
      status: result.attempt.status,
      question_order_seed: result.attempt.question_order_seed,
      server_started_at: serverStartedAt,
      server_ends_at: serverEndsAt,
      strike_count: result.attempt.strike_count,
      total_away_seconds: result.attempt.total_away_seconds,
    },
    session: {
      title: result.session.title,
      room_label: result.session.room_label,
      classroom_name: result.classroom_name,
      subject_name: result.subject_name,
      grace_window_sec: result.session.grace_window_sec,
      strict_mode: result.session.strict_mode,
      max_strikes: result.session.max_strikes,
      shuffle_questions: result.session.shuffle_questions,
      shuffle_options: result.session.shuffle_options,
    },
    questions: questionsWithSignedUrls,
    restoredAnswers: result.restoredAnswerRows,
    serverTimeUtc: now,
    responseKeySecret,
  });

  const expEpochSec = computeExamJwtExpiryEpochSec(serverEndsAt, result.session.grace_window_sec);
  const jwtToken = signExamSessionJwt({
    attempt_id: result.attempt.id,
    exam_session_id: result.attempt.exam_session_id,
    tenant_id: resolved.tenant_id,
    device_token_hash: result.deviceTokenHash,
    exp: expEpochSec,
  });

  const setCookieHeader = buildExamSessionSetCookieHeader(jwtToken, expEpochSec, { request });

  return {
    payload,
    setCookieHeader,
  };
}

/**
 * `POST /api/v1/student/exam/sync` (`FR-011`, `FR-012`, `SEC-003`).
 * Enforces 1-device binding, UTC server timer + grace window (`LATE_CUTOFF`),
 * monotonic `client_seq` idempotent answer upsert, and 3-strike lock state machine (`422 EXAM_LOCKED`).
 */
export async function syncStudentExamAttempt(
  claims: ExamSessionJwtClaims,
  input: StudentExamSyncInput,
  request: Request
) {
  const now = new Date();

  const txResult = await withTenantContext(claims.tenant_id, async (tx) => {
    const [attempt] = await tx
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.id, claims.attempt_id),
          eq(examAttempts.exam_session_id, claims.exam_session_id),
          eq(examAttempts.tenant_id, claims.tenant_id)
        )
      )
      .for("update")
      .limit(1);

    if (!attempt) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi pengerjaan ujian tidak ditemukan.", 404);
    }

    const [session] = await tx
      .select()
      .from(examSessions)
      .where(
        and(
          eq(examSessions.id, claims.exam_session_id),
          eq(examSessions.tenant_id, claims.tenant_id)
        )
      )
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    if (session.status !== "OPEN") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Sesi ujian sudah ditutup oleh guru atau pengawas.",
        409
      );
    }

    if (!verifyDeviceTokenHashMatch(attempt.device_token_hash, claims.device_token_hash)) {
      throw new IdentityTenantError(
        "DEVICE_MISMATCH",
        "Perangkat tidak cocok atau akses perangkat telah direset oleh pengawas.",
        409
      );
    }

    if (attempt.status === "SUBMITTED") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Ujian sudah dikumpulkan sehingga jawaban tidak dapat diubah lagi.",
        409
      );
    }

    if (attempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "FORBIDDEN_ROLE",
        "Peserta ditandai tidak hadir oleh pengawas.",
        403
      );
    }

    const serverEndsAt =
      attempt.server_ends_at ??
      new Date((attempt.server_started_at ?? now).getTime() + session.duration_minutes * 60_000);

    const graceEval = evaluateGraceWindowCutoff({
      serverNowMs: now.getTime(),
      serverEndsAtMs: serverEndsAt.getTime(),
      graceWindowSec: session.grace_window_sec,
    });

    if (graceEval.isLateCutoff) {
      await tx.insert(examProctorLogs).values({
        id: generateUuidV7(),
        tenant_id: claims.tenant_id,
        exam_session_id: session.id,
        attempt_id: attempt.id,
        actor_type: "SYSTEM",
        actor_user_id: null,
        event_type: "LATE_CUTOFF",
        note: "Sinkronisasi ditolak karena melewati batas akhir waktu + grace window.",
      });

      return {
        outcome: "LATE_CUTOFF" as const,
      };
    }

    if (attempt.status === "LOCKED") {
      await tx
        .update(examAttempts)
        .set({
          last_heartbeat_at: now,
          updated_at: now,
        })
        .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, claims.tenant_id)));

      return {
        outcome: "EXAM_LOCKED" as const,
      };
    }

    const { newlyInsertedEvents, ackedEventIds } = await insertProctorEventsIdempotently(tx, {
      tenantId: claims.tenant_id,
      examSessionId: session.id,
      attemptId: attempt.id,
      events: input.proctor_events,
    });

    const strikeTransition = applyProctorStrikes({
      currentStatus: attempt.status,
      currentStrikeCount: attempt.strike_count,
      currentTotalAwaySeconds: attempt.total_away_seconds,
      strictMode: session.strict_mode,
      maxStrikes: session.max_strikes,
      newlyInsertedEvents,
    });

    if (strikeTransition.newlyLocked) {
      await tx.insert(examProctorLogs).values({
        id: generateUuidV7(),
        tenant_id: claims.tenant_id,
        exam_session_id: session.id,
        attempt_id: attempt.id,
        actor_type: "SYSTEM",
        actor_user_id: null,
        event_type: "LOCKED",
        note: `Terkunci otomatis setelah mencapai ${strikeTransition.nextStrikeCount} pelanggaran.`,
      });
    }

    const ackedSequences = await upsertAnswersIdempotently(tx, {
      tenantId: claims.tenant_id,
      attemptId: attempt.id,
      sessionId: session.id,
      incomingAnswers: input.answers,
      now,
    });

    const nextIsAway = strikeTransition.nextStatus === "LOCKED" ? false : (input.is_away ?? false);

    await tx
      .update(examAttempts)
      .set({
        status: strikeTransition.nextStatus,
        strike_count: strikeTransition.nextStrikeCount,
        total_away_seconds: strikeTransition.nextTotalAwaySeconds,
        is_away: nextIsAway,
        last_heartbeat_at: now,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, claims.tenant_id)));

    return {
      outcome: "OK" as const,
      serverEndsAt,
      graceWindowSec: session.grace_window_sec,
      attemptStatus: strikeTransition.nextStatus,
      strikeCount: strikeTransition.nextStrikeCount,
      totalAwaySeconds: strikeTransition.nextTotalAwaySeconds,
      ackedSequences,
      ackedEventIds,
    };
  });

  if (txResult.outcome === "LATE_CUTOFF") {
    throw new IdentityTenantError(
      "LATE_CUTOFF",
      "Waktu ujian beserta tenggang waktu (grace window) telah berakhir. Jawaban terlambat tidak dapat disimpan.",
      422
    );
  }

  if (txResult.outcome === "EXAM_LOCKED") {
    throw new IdentityTenantError(
      "EXAM_LOCKED",
      "Sesi ujian terkunci karena melebihi batas pelanggaran. Hubungi pengawas untuk membuka kunci.",
      422,
      [{ field: "attempt_status", issue: "LOCKED" }]
    );
  }

  // If proctor granted extra_time, transparently refresh Exam JWT cookie expiry
  let refreshedSetCookieHeader: string | null = null;
  const targetExpEpochSec = computeExamJwtExpiryEpochSec(
    txResult.serverEndsAt,
    txResult.graceWindowSec
  );
  if (targetExpEpochSec > claims.exp) {
    const refreshedToken = signExamSessionJwt({
      attempt_id: claims.attempt_id,
      exam_session_id: claims.exam_session_id,
      tenant_id: claims.tenant_id,
      device_token_hash: claims.device_token_hash,
      exp: targetExpEpochSec,
    });
    refreshedSetCookieHeader = buildExamSessionSetCookieHeader(refreshedToken, targetExpEpochSec, {
      request,
    });
  }

  return {
    data: {
      server_time_utc: now.toISOString(),
      server_ends_at: txResult.serverEndsAt.toISOString(),
      grace_window_sec: txResult.graceWindowSec,
      attempt_status: txResult.attemptStatus,
      strike_count: txResult.strikeCount,
      total_away_seconds: txResult.totalAwaySeconds,
      acked_sequences: txResult.ackedSequences,
      acked_event_ids: txResult.ackedEventIds,
    },
    setCookieHeader: refreshedSetCookieHeader,
  };
}

export interface GradedExamAnswerRow {
  id: string;
  isCorrect: boolean | null;
  scoreAwarded: number | null;
}

/**
 * Persists deterministic grading results for all saved answers in a single bulk SQL `UPDATE`.
 */
export async function persistGradedExamAnswers(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    rows: readonly GradedExamAnswerRow[];
    now: Date;
  }
): Promise<void> {
  if (params.rows.length === 0) {
    return;
  }

  const valueTuples = params.rows.map((row) => {
    const isCorrectSql =
      row.isCorrect === null ? sql`NULL::boolean` : sql`${row.isCorrect}::boolean`;
    const scoreAwardedSql =
      row.scoreAwarded === null
        ? sql`NULL::numeric(5,2)`
        : sql`${row.scoreAwarded.toFixed(2)}::numeric(5,2)`;
    return sql`(${row.id}::uuid, ${isCorrectSql}, ${scoreAwardedSql})`;
  });

  await tx.execute(sql`
    UPDATE ${examAnswers} AS ea
    SET
      is_correct = v.is_correct,
      score_awarded = v.score_awarded,
      updated_at = ${params.now.toISOString()}::timestamptz
    FROM (VALUES ${sql.join(valueTuples, sql`, `)}) AS v(id, is_correct, score_awarded)
    WHERE ea.id = v.id
      AND ea.tenant_id = ${params.tenantId}::uuid
  `);
}

/**
 * Loads session questions and saved answers for an attempt, runs deterministic objective
 * grading, persists answer grades in bulk, and computes the attempt score summary.
 */
export async function gradeAndPersistAttemptAnswers(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    examSessionId: string;
    attemptId: string;
    questionOrderSeed: number;
    responseKeySecret: string;
    now: Date;
  }
) {
  const sessionQuestions = await tx
    .select()
    .from(examSessionQuestions)
    .where(
      and(
        eq(examSessionQuestions.exam_session_id, params.examSessionId),
        eq(examSessionQuestions.tenant_id, params.tenantId)
      )
    )
    .orderBy(asc(examSessionQuestions.order_index));

  const savedAnswers = await tx
    .select()
    .from(examAnswers)
    .where(
      and(eq(examAnswers.attempt_id, params.attemptId), eq(examAnswers.tenant_id, params.tenantId))
    );

  const answerByQuestionId = new Map(savedAnswers.map((a) => [a.session_question_id, a]));
  const gradedByQuestionId = new Map<string, GradedQuestionResult>();
  const gradedAnswerRows: GradedExamAnswerRow[] = [];

  for (const q of sessionQuestions) {
    const savedAns = answerByQuestionId.get(q.id);
    const graded = gradeObjectiveQuestion({
      snapshot: q.question_snapshot_json,
      weight: Number(q.weight),
      answerPayload: savedAns?.answer_payload ?? null,
      questionOrderSeed: params.questionOrderSeed,
      sessionQuestionId: q.id,
      responseKeySecret: params.responseKeySecret,
    });
    gradedByQuestionId.set(q.id, graded);

    if (savedAns) {
      gradedAnswerRows.push({
        id: savedAns.id,
        isCorrect: graded.isCorrect,
        scoreAwarded: graded.scoreAwarded,
      });
    }
  }

  await persistGradedExamAnswers(tx, {
    tenantId: params.tenantId,
    rows: gradedAnswerRows,
    now: params.now,
  });

  return computeAttemptScores({
    questions: sessionQuestions.map((q) => ({
      id: q.id,
      question_type: q.question_snapshot_json.question_type,
      weight: Number(q.weight),
    })),
    gradedByQuestionId,
  });
}

/**
 * `POST /api/v1/student/exam/submit` (`FR-010`, `FR-011`, `FR-014`).
 * Validates device binding & grace window, runs deterministic backend objective grading,
 * and exposes scores ONLY when `show_score_to_student = true`.
 */
export async function submitStudentExamAttempt(
  claims: ExamSessionJwtClaims,
  input: StudentExamSubmitInput
) {
  const now = new Date();
  const responseKeySecret = getEnv().EXAM_JWT_SECRET;

  const txResult = await withTenantContext(claims.tenant_id, async (tx) => {
    const [attempt] = await tx
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.id, claims.attempt_id),
          eq(examAttempts.exam_session_id, claims.exam_session_id),
          eq(examAttempts.tenant_id, claims.tenant_id)
        )
      )
      .for("update")
      .limit(1);

    if (!attempt) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi pengerjaan ujian tidak ditemukan.", 404);
    }

    const [session] = await tx
      .select()
      .from(examSessions)
      .where(
        and(
          eq(examSessions.id, claims.exam_session_id),
          eq(examSessions.tenant_id, claims.tenant_id)
        )
      )
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    if (session.status !== "OPEN") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Sesi ujian sudah ditutup oleh guru atau pengawas.",
        409
      );
    }

    if (!verifyDeviceTokenHashMatch(attempt.device_token_hash, claims.device_token_hash)) {
      throw new IdentityTenantError(
        "DEVICE_MISMATCH",
        "Perangkat tidak cocok atau akses perangkat telah direset oleh pengawas.",
        409
      );
    }

    if (attempt.status === "SUBMITTED") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Ujian sudah dikumpulkan sebelumnya.",
        409
      );
    }

    if (attempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "FORBIDDEN_ROLE",
        "Peserta ditandai tidak hadir oleh pengawas.",
        403
      );
    }

    if (attempt.status === "LOCKED") {
      throw new IdentityTenantError(
        "EXAM_LOCKED",
        "Ujian sedang terkunci. Minta pengawas membuka kunci atau mengumpulkan paksa.",
        422,
        [{ field: "attempt_status", issue: "LOCKED" }]
      );
    }

    const serverEndsAt =
      attempt.server_ends_at ??
      new Date((attempt.server_started_at ?? now).getTime() + session.duration_minutes * 60_000);

    const graceEval = evaluateGraceWindowCutoff({
      serverNowMs: now.getTime(),
      serverEndsAtMs: serverEndsAt.getTime(),
      graceWindowSec: session.grace_window_sec,
    });

    if (graceEval.isLateCutoff && input.answers.length > 0) {
      await tx.insert(examProctorLogs).values({
        id: generateUuidV7(),
        tenant_id: claims.tenant_id,
        exam_session_id: session.id,
        attempt_id: attempt.id,
        actor_type: "SYSTEM",
        actor_user_id: null,
        event_type: "LATE_CUTOFF",
        note: "Pengumpulan jawaban akhir ditolak karena melewati batas grace window.",
      });

      return {
        outcome: "LATE_CUTOFF" as const,
      };
    }

    let nextStrikeCount = attempt.strike_count;
    let nextTotalAwaySeconds = attempt.total_away_seconds;

    if (!graceEval.isLateCutoff) {
      const { newlyInsertedEvents } = await insertProctorEventsIdempotently(tx, {
        tenantId: claims.tenant_id,
        examSessionId: session.id,
        attemptId: attempt.id,
        events: input.proctor_events,
      });

      const strikeTransition = applyProctorStrikes({
        currentStatus: attempt.status,
        currentStrikeCount: attempt.strike_count,
        currentTotalAwaySeconds: attempt.total_away_seconds,
        strictMode: session.strict_mode,
        maxStrikes: session.max_strikes,
        newlyInsertedEvents,
      });

      nextStrikeCount = strikeTransition.nextStrikeCount;
      nextTotalAwaySeconds = strikeTransition.nextTotalAwaySeconds;

      if (strikeTransition.newlyLocked) {
        await tx.insert(examProctorLogs).values({
          id: generateUuidV7(),
          tenant_id: claims.tenant_id,
          exam_session_id: session.id,
          attempt_id: attempt.id,
          actor_type: "SYSTEM",
          actor_user_id: null,
          event_type: "LOCKED",
          note: `Terkunci otomatis setelah mencapai ${strikeTransition.nextStrikeCount} pelanggaran.`,
        });

        await tx
          .update(examAttempts)
          .set({
            status: "LOCKED",
            strike_count: nextStrikeCount,
            total_away_seconds: nextTotalAwaySeconds,
            is_away: false,
            last_heartbeat_at: now,
            updated_at: now,
          })
          .where(
            and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, claims.tenant_id))
          );

        return {
          outcome: "EXAM_LOCKED" as const,
        };
      }

      if (input.answers.length > 0) {
        await upsertAnswersIdempotently(tx, {
          tenantId: claims.tenant_id,
          attemptId: attempt.id,
          sessionId: session.id,
          incomingAnswers: input.answers,
          now,
        });
      }
    }

    const scoreSummary = await gradeAndPersistAttemptAnswers(tx, {
      tenantId: claims.tenant_id,
      examSessionId: session.id,
      attemptId: attempt.id,
      questionOrderSeed: attempt.question_order_seed,
      responseKeySecret,
      now,
    });

    const submissionReason = graceEval.withinExamTime ? "STUDENT" : "TIMEOUT";

    await tx
      .update(examAttempts)
      .set({
        status: "SUBMITTED",
        strike_count: nextStrikeCount,
        total_away_seconds: nextTotalAwaySeconds,
        is_away: false,
        submitted_at: now,
        submission_reason: submissionReason,
        auto_score: scoreSummary.autoScore.toFixed(2),
        manual_essay_score: null,
        final_score_100:
          scoreSummary.finalScore100 !== null ? scoreSummary.finalScore100.toFixed(2) : null,
        essay_review_status: scoreSummary.essayReviewStatus,
        last_heartbeat_at: now,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, claims.tenant_id)));

    return {
      outcome: "SUBMITTED" as const,
      attemptId: attempt.id,
      submissionReason,
      submittedAt: now,
      showScoreToStudent: session.show_score_to_student,
      autoScore: scoreSummary.autoScore,
      finalScore100: scoreSummary.finalScore100,
      essayReviewStatus: scoreSummary.essayReviewStatus,
    };
  });

  if (txResult.outcome === "LATE_CUTOFF") {
    throw new IdentityTenantError(
      "LATE_CUTOFF",
      "Waktu ujian beserta tenggang waktu (grace window) telah berakhir. Jawaban terlambat tidak dapat dikirim.",
      422
    );
  }

  if (txResult.outcome === "EXAM_LOCKED") {
    throw new IdentityTenantError(
      "EXAM_LOCKED",
      "Ujian terkunci karena melebihi batas pelanggaran. Hubungi pengawas untuk membuka kunci.",
      422,
      [{ field: "attempt_status", issue: "LOCKED" }]
    );
  }

  return {
    attempt_id: txResult.attemptId,
    status: "SUBMITTED" as const,
    submission_reason: txResult.submissionReason,
    submitted_at: txResult.submittedAt.toISOString(),
    essay_review_status: txResult.essayReviewStatus,
    show_score_to_student: txResult.showScoreToStudent,
    auto_score: txResult.showScoreToStudent ? txResult.autoScore : null,
    final_score_100: txResult.showScoreToStudent ? txResult.finalScore100 : null,
  };
}
