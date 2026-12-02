import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  authUsers,
  classrooms,
  examAnswers,
  examAttempts,
  examEvents,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
  questionBanks,
  questions,
  students,
  subjects,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
} from "../../db/schema";
import type {
  ExamAttemptStatus,
  ExamEventStatus,
  ExamQuestionSnapshotJson,
  ExamSessionStatus,
} from "../../db/schema/types";
import { getEnv } from "../../lib/env";
import { sanitizePlainText } from "../../lib/sanitize";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  generateExamPrintPdf,
  loadTenantLetterheadLogoBytes,
  type ExamPrintParticipantRow,
  type ExamPrintProctorLogRow,
} from "../document-export";
import {
  parseDateOrDatetimeToUtcDate,
  type CreateExamEventInput,
  type CreateExamSessionInput,
  type ExamPrintDocType,
  type ListExamEventsQueryInput,
  type ListExamSessionsQueryInput,
  type ProctorActionNoteInput,
  type ProctorExtraTimeInput,
  type PublishExamSessionInput,
  type UpdateExamEventInput,
  type UpdateExamSessionInput,
} from "./schemas";
import {
  classifyMonitorParticipantState,
  computeAttemptScores,
  gradeObjectiveQuestion,
  type GradedQuestionResult,
  type MonitorParticipantState,
} from "./state-machine";

const SESSION_CODE_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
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

function generateRandomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(
    bytes,
    (b) => SESSION_CODE_CHARSET[b % SESSION_CODE_CHARSET.length] ?? "A"
  ).join("");
}

function generateSessionCode(): string {
  return generateRandomCode(8);
}

function generateActiveToken(): string {
  return generateRandomCode(6);
}

async function recordAuditLog(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    actorUserId: string | null;
    action: string;
    targetEntity: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(tenantAuditLogs).values({
    id: generateUuidV7(),
    tenant_id: params.tenantId,
    actor_user_id: params.actorUserId,
    action: params.action,
    target_entity: params.targetEntity,
    target_id: params.targetId ?? null,
    metadata: params.metadata ?? {},
  });
}

function assertSessionManageable(
  session: { created_by: string },
  context: VerifiedStaffContext
): void {
  if (context.activeRole === "SCHOOL_ADMIN") {
    return;
  }
  if (context.activeRole === "TEACHER" && session.created_by === context.userId) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki izin untuk mengelola sesi ujian ini.",
    403
  );
}

function assertSessionMonitorable(
  session: { created_by: string; proctor_id: string | null },
  context: VerifiedStaffContext
): void {
  if (context.activeRole === "SCHOOL_ADMIN") {
    return;
  }
  if (context.activeRole === "TEACHER") {
    if (session.created_by === context.userId || session.proctor_id === context.userId) {
      return;
    }
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Anda tidak memiliki akses untuk memantau sesi ujian ini.",
      403
    );
  }
  if (context.activeRole === "PROCTOR") {
    if (session.proctor_id === context.userId) {
      return;
    }
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Pengawas hanya dapat mengakses ruang sesi ujian yang ditugaskan.",
      403
    );
  }
  throw new IdentityTenantError("FORBIDDEN_ROLE", "Peran tidak diizinkan.", 403);
}

function assertQuestionBankReadable(
  bank: { author_id: string; visibility: string },
  context: VerifiedStaffContext
): void {
  if (
    context.activeRole === "SCHOOL_ADMIN" ||
    bank.author_id === context.userId ||
    bank.visibility === "SHARED_LIBRARY"
  ) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki akses ke bank soal pribadi ini.",
    403
  );
}

function serializeExamEventRow(row: typeof examEvents.$inferSelect) {
  return {
    id: row.id,
    academic_year_id: row.academic_year_id,
    title: row.title,
    start_date: row.start_date.toISOString(),
    end_date: row.end_date.toISOString(),
    status: row.status,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

function serializeExamSessionRow(
  row: typeof examSessions.$inferSelect,
  meta?: {
    classroom_name?: string | null;
    subject_name?: string | null;
    proctor_name?: string | null;
    question_count?: number;
  }
) {
  return {
    id: row.id,
    exam_event_id: row.exam_event_id,
    classroom_id: row.classroom_id,
    classroom_name: meta?.classroom_name ?? null,
    subject_id: row.subject_id,
    subject_name: meta?.subject_name ?? null,
    question_bank_id: row.question_bank_id,
    created_by: row.created_by,
    proctor_id: row.proctor_id,
    proctor_name: meta?.proctor_name ?? null,
    title: row.title,
    room_label: row.room_label,
    session_code: row.session_code,
    active_token: row.active_token,
    duration_minutes: row.duration_minutes,
    grace_window_sec: row.grace_window_sec,
    scheduled_start_at: row.scheduled_start_at?.toISOString() ?? null,
    scheduled_end_at: row.scheduled_end_at?.toISOString() ?? null,
    strict_mode: row.strict_mode,
    max_strikes: row.max_strikes,
    shuffle_questions: row.shuffle_questions,
    shuffle_options: row.shuffle_options,
    show_score_to_student: row.show_score_to_student,
    kktp_threshold: Number(row.kktp_threshold),
    status: row.status,
    question_count: meta?.question_count ?? 0,
    published_at: row.published_at?.toISOString() ?? null,
    closed_at: row.closed_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export async function listExamEvents(
  context: VerifiedStaffContext,
  query: ListExamEventsQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const conditions = [eq(examEvents.tenant_id, context.tenantId)];
    if (query.academic_year_id) {
      conditions.push(eq(examEvents.academic_year_id, query.academic_year_id));
    }
    if (query.status) {
      conditions.push(eq(examEvents.status, query.status));
    }

    const rows = await tx
      .select()
      .from(examEvents)
      .where(and(...conditions))
      .orderBy(desc(examEvents.start_date), desc(examEvents.id));

    return {
      exam_events: rows.map(serializeExamEventRow),
    };
  });
}

export async function createExamEvent(context: VerifiedStaffContext, input: CreateExamEventInput) {
  const cleanTitle = sanitizePlainText(input.title);
  if (cleanTitle.length < 3) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Judul acara ujian minimal 3 karakter.",
      400,
      [{ field: "title", issue: "Judul terlalu pendek" }]
    );
  }

  const startDate = parseDateOrDatetimeToUtcDate(input.start_date);
  const endDate = parseDateOrDatetimeToUtcDate(input.end_date);
  if (!startDate || !endDate || endDate.getTime() < startDate.getTime()) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Rentang tanggal acara ujian tidak valid.",
      400
    );
  }

  return withTenantContext(context.tenantId, async (tx) => {
    let targetYearId = input.academic_year_id;
    if (targetYearId) {
      const [year] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(eq(academicYears.id, targetYearId), eq(academicYears.tenant_id, context.tenantId))
        )
        .limit(1);
      if (!year) {
        throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran tidak ditemukan.", 404);
      }
    } else {
      const [currentYear] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true))
        )
        .limit(1);
      if (!currentYear) {
        throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran aktif belum diatur.", 404);
      }
      targetYearId = currentYear.id;
    }

    const [created] = await tx
      .insert(examEvents)
      .values({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        academic_year_id: targetYearId,
        title: cleanTitle,
        start_date: startDate,
        end_date: endDate,
        status: input.status,
      })
      .returning();

    if (!created) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat acara ujian.", 500);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "EXAM_EVENT_CREATED",
      targetEntity: "exam_events",
      targetId: created.id,
    });

    return {
      exam_event: serializeExamEventRow(created),
    };
  });
}

export async function getExamEventById(context: VerifiedStaffContext, eventId: string) {
  assertUuidParam(eventId, "id", "ID acara ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(examEvents)
      .where(and(eq(examEvents.id, eventId), eq(examEvents.tenant_id, context.tenantId)))
      .limit(1);

    if (!row) {
      throw new IdentityTenantError("NOT_FOUND", "Acara ujian tidak ditemukan.", 404);
    }

    return {
      exam_event: serializeExamEventRow(row),
    };
  });
}

export async function updateExamEvent(
  context: VerifiedStaffContext,
  eventId: string,
  input: UpdateExamEventInput
) {
  assertUuidParam(eventId, "id", "ID acara ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(examEvents)
      .where(and(eq(examEvents.id, eventId), eq(examEvents.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Acara ujian tidak ditemukan.", 404);
    }

    const nextStart = input.start_date
      ? parseDateOrDatetimeToUtcDate(input.start_date)
      : existing.start_date;
    const nextEnd = input.end_date
      ? parseDateOrDatetimeToUtcDate(input.end_date)
      : existing.end_date;

    if (!nextStart || !nextEnd || nextEnd.getTime() < nextStart.getTime()) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Tanggal selesai harus sama dengan atau setelah tanggal mulai.",
        400,
        [{ field: "end_date", issue: "Tanggal selesai sebelum tanggal mulai" }]
      );
    }

    const patch: Partial<typeof examEvents.$inferInsert> = {
      updated_at: new Date(),
      start_date: nextStart,
      end_date: nextEnd,
    };

    if (input.title !== undefined) {
      const cleanTitle = sanitizePlainText(input.title);
      if (cleanTitle.length < 3) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Judul acara ujian minimal 3 karakter.",
          400
        );
      }
      patch.title = cleanTitle;
    }
    if (input.status !== undefined) {
      patch.status = input.status as ExamEventStatus;
    }

    const [updated] = await tx
      .update(examEvents)
      .set(patch)
      .where(and(eq(examEvents.id, eventId), eq(examEvents.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Acara ujian tidak ditemukan.", 404);
    }

    return {
      exam_event: serializeExamEventRow(updated),
    };
  });
}

export async function deleteExamEvent(context: VerifiedStaffContext, eventId: string) {
  assertUuidParam(eventId, "id", "ID acara ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(examEvents)
      .where(and(eq(examEvents.id, eventId), eq(examEvents.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Acara ujian tidak ditemukan.", 404);
    }

    await tx
      .delete(examEvents)
      .where(and(eq(examEvents.id, eventId), eq(examEvents.tenant_id, context.tenantId)));

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "EXAM_EVENT_DELETED",
      targetEntity: "exam_events",
      targetId: eventId,
    });

    return { deleted_id: eventId };
  });
}

async function validateExamSessionReferences(
  tx: LokaAjarDbTransaction,
  context: VerifiedStaffContext,
  refs: {
    classroomId?: string;
    subjectId?: string;
    examEventId?: string | null;
    questionBankId?: string | null;
    proctorId?: string | null;
  }
) {
  if (refs.classroomId) {
    const [classroom] = await tx
      .select({ id: classrooms.id, name: classrooms.name })
      .from(classrooms)
      .where(and(eq(classrooms.id, refs.classroomId), eq(classrooms.tenant_id, context.tenantId)))
      .limit(1);
    if (!classroom) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
    }
  }

  if (refs.subjectId) {
    const [subject] = await tx
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.id, refs.subjectId), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);
    if (!subject) {
      throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
    }
  }

  if (refs.examEventId) {
    const [event] = await tx
      .select({ id: examEvents.id })
      .from(examEvents)
      .where(and(eq(examEvents.id, refs.examEventId), eq(examEvents.tenant_id, context.tenantId)))
      .limit(1);
    if (!event) {
      throw new IdentityTenantError("NOT_FOUND", "Acara ujian PTS/PAS tidak ditemukan.", 404);
    }
  }

  if (refs.questionBankId) {
    const [bank] = await tx
      .select({
        id: questionBanks.id,
        author_id: questionBanks.author_id,
        visibility: questionBanks.visibility,
      })
      .from(questionBanks)
      .where(
        and(
          eq(questionBanks.id, refs.questionBankId),
          eq(questionBanks.tenant_id, context.tenantId)
        )
      )
      .limit(1);
    if (!bank) {
      throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
    }
    assertQuestionBankReadable(bank, context);
  }

  if (refs.proctorId) {
    const [proctorMembership] = await tx
      .select({ id: tenantMemberships.id })
      .from(tenantMemberships)
      .where(
        and(
          eq(tenantMemberships.tenant_id, context.tenantId),
          eq(tenantMemberships.user_id, refs.proctorId),
          eq(tenantMemberships.is_active, true)
        )
      )
      .limit(1);
    if (!proctorMembership) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Pengawas yang dipilih bukan staf aktif di sekolah ini.",
        404
      );
    }
  }
}

export async function listExamSessions(
  context: VerifiedStaffContext,
  query: ListExamSessionsQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const conditions = [eq(examSessions.tenant_id, context.tenantId)];

    if (context.activeRole === "PROCTOR") {
      conditions.push(eq(examSessions.proctor_id, context.userId));
    } else if (context.activeRole === "TEACHER") {
      conditions.push(eq(examSessions.created_by, context.userId));
    }

    if (query.exam_event_id) {
      conditions.push(eq(examSessions.exam_event_id, query.exam_event_id));
    }
    if (query.classroom_id) {
      conditions.push(eq(examSessions.classroom_id, query.classroom_id));
    }
    if (query.subject_id) {
      conditions.push(eq(examSessions.subject_id, query.subject_id));
    }
    if (query.status) {
      conditions.push(eq(examSessions.status, query.status));
    }
    if (query.cursor) {
      conditions.push(lt(examSessions.id, query.cursor));
    }

    const rows = await tx
      .select({
        session: examSessions,
        classroom_name: classrooms.name,
        subject_name: subjects.name,
        proctor_name: authUsers.name,
      })
      .from(examSessions)
      .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
      .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
      .leftJoin(authUsers, eq(authUsers.id, examSessions.proctor_id))
      .where(and(...conditions))
      .orderBy(desc(examSessions.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (sliced[sliced.length - 1]?.session.id ?? null) : null;

    const sessionIds = sliced.map((r) => r.session.id);
    const questionCountMap = new Map<string, number>();
    if (sessionIds.length > 0) {
      const questionRows = await tx
        .select({
          exam_session_id: examSessionQuestions.exam_session_id,
        })
        .from(examSessionQuestions)
        .where(
          and(
            eq(examSessionQuestions.tenant_id, context.tenantId),
            inArray(examSessionQuestions.exam_session_id, sessionIds)
          )
        );
      for (const q of questionRows) {
        questionCountMap.set(q.exam_session_id, (questionCountMap.get(q.exam_session_id) ?? 0) + 1);
      }
    }

    return {
      exam_sessions: sliced.map((row) =>
        serializeExamSessionRow(row.session, {
          classroom_name: row.classroom_name,
          subject_name: row.subject_name,
          proctor_name: row.proctor_name,
          question_count: questionCountMap.get(row.session.id) ?? 0,
        })
      ),
      pagination: {
        next_cursor: nextCursor,
        limit: query.limit,
      },
    };
  });
}

export async function createExamSession(
  context: VerifiedStaffContext,
  input: CreateExamSessionInput
) {
  const cleanTitle = sanitizePlainText(input.title);
  if (cleanTitle.length < 3) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Judul sesi ujian minimal 3 karakter.", 400, [
      { field: "title", issue: "Judul terlalu pendek" },
    ]);
  }
  const cleanRoomLabel = input.room_label ? sanitizePlainText(input.room_label) || null : null;
  const pinHash = await hashPassword(input.pin);

  const scheduledStartAt = input.scheduled_start_at ? new Date(input.scheduled_start_at) : null;
  const scheduledEndAt = input.scheduled_end_at ? new Date(input.scheduled_end_at) : null;

  return withTenantContext(context.tenantId, async (tx) => {
    await validateExamSessionReferences(tx, context, {
      classroomId: input.classroom_id,
      subjectId: input.subject_id,
      examEventId: input.exam_event_id ?? null,
      questionBankId: input.question_bank_id ?? null,
      proctorId: input.proctor_id ?? null,
    });

    let insertedRow: typeof examSessions.$inferSelect | undefined;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidateCode = generateSessionCode();
      try {
        const [created] = await tx
          .insert(examSessions)
          .values({
            id: generateUuidV7(),
            tenant_id: context.tenantId,
            exam_event_id: input.exam_event_id ?? null,
            classroom_id: input.classroom_id,
            subject_id: input.subject_id,
            question_bank_id: input.question_bank_id ?? null,
            created_by: context.userId,
            proctor_id: input.proctor_id ?? null,
            title: cleanTitle,
            room_label: cleanRoomLabel,
            session_code: candidateCode,
            pin_hash: pinHash,
            active_token: null,
            duration_minutes: input.duration_minutes,
            grace_window_sec: input.grace_window_sec,
            scheduled_start_at: scheduledStartAt,
            scheduled_end_at: scheduledEndAt,
            strict_mode: input.strict_mode,
            max_strikes: input.max_strikes,
            shuffle_questions: input.shuffle_questions,
            shuffle_options: input.shuffle_options,
            show_score_to_student: input.show_score_to_student,
            kktp_threshold: input.kktp_threshold.toFixed(2),
            status: "DRAFT",
          })
          .returning();

        insertedRow = created;
        break;
      } catch (error) {
        if (extractPgErrorCode(error) === "23505" && attempt < 4) {
          continue;
        }
        throw error;
      }
    }

    if (!insertedRow) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat kode sesi ujian unik.", 500);
    }

    const [classroom] = await tx
      .select({ name: classrooms.name })
      .from(classrooms)
      .where(
        and(eq(classrooms.id, insertedRow.classroom_id), eq(classrooms.tenant_id, context.tenantId))
      )
      .limit(1);
    const [subject] = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.id, insertedRow.subject_id), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);

    let proctorName: string | null = null;
    if (insertedRow.proctor_id) {
      const [proctorUser] = await tx
        .select({ name: authUsers.name })
        .from(authUsers)
        .where(eq(authUsers.id, insertedRow.proctor_id))
        .limit(1);
      proctorName = proctorUser?.name ?? null;
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "EXAM_SESSION_CREATED",
      targetEntity: "exam_sessions",
      targetId: insertedRow.id,
    });

    return {
      exam_session: serializeExamSessionRow(insertedRow, {
        classroom_name: classroom?.name ?? null,
        subject_name: subject?.name ?? null,
        proctor_name: proctorName,
        question_count: 0,
      }),
    };
  });
}

export async function getExamSessionById(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        session: examSessions,
        classroom_name: classrooms.name,
        subject_name: subjects.name,
        proctor_name: authUsers.name,
      })
      .from(examSessions)
      .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
      .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
      .leftJoin(authUsers, eq(authUsers.id, examSessions.proctor_id))
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .limit(1);

    if (!row) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionMonitorable(row.session, context);

    const questionRows = await tx
      .select({ id: examSessionQuestions.id })
      .from(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, sessionId),
          eq(examSessionQuestions.tenant_id, context.tenantId)
        )
      );

    return {
      exam_session: serializeExamSessionRow(row.session, {
        classroom_name: row.classroom_name,
        subject_name: row.subject_name,
        proctor_name: row.proctor_name,
        question_count: questionRows.length,
      }),
    };
  });
}

export async function updateExamSession(
  context: VerifiedStaffContext,
  sessionId: string,
  input: UpdateExamSessionInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  const nextPinHash = input.pin ? await hashPassword(input.pin) : undefined;

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .for("update")
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionManageable(existing, context);

    if (existing.status !== "DRAFT") {
      if (
        input.classroom_id !== undefined ||
        input.question_bank_id !== undefined ||
        input.subject_id !== undefined
      ) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Kelas, mapel, dan bank soal tidak dapat diubah setelah sesi ujian diterbitkan.",
          409
        );
      }
      if (input.status === "DRAFT") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Sesi ujian yang sudah dibuka tidak dapat dikembalikan ke DRAFT.",
          409
        );
      }
      if (input.status === "OPEN" && existing.status !== "OPEN") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Gunakan endpoint /publish untuk membuka sesi ujian.",
          409
        );
      }
    } else if (input.status && input.status !== "DRAFT") {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Gunakan endpoint /publish untuk menerbitkan sesi ujian DRAFT.",
        400
      );
    }

    await validateExamSessionReferences(tx, context, {
      classroomId: input.classroom_id,
      subjectId: input.subject_id,
      examEventId: input.exam_event_id,
      questionBankId: input.question_bank_id,
      proctorId: input.proctor_id,
    });

    const nextScheduledStart =
      input.scheduled_start_at !== undefined
        ? input.scheduled_start_at
          ? new Date(input.scheduled_start_at)
          : null
        : existing.scheduled_start_at;
    const nextScheduledEnd =
      input.scheduled_end_at !== undefined
        ? input.scheduled_end_at
          ? new Date(input.scheduled_end_at)
          : null
        : existing.scheduled_end_at;

    if (
      nextScheduledStart &&
      nextScheduledEnd &&
      nextScheduledEnd.getTime() <= nextScheduledStart.getTime()
    ) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Waktu selesai terjadwal harus setelah waktu mulai.",
        400,
        [{ field: "scheduled_end_at", issue: "Harus setelah waktu mulai" }]
      );
    }

    const patch: Partial<typeof examSessions.$inferInsert> = {
      updated_at: new Date(),
    };

    if (input.exam_event_id !== undefined) patch.exam_event_id = input.exam_event_id;
    if (input.classroom_id !== undefined) patch.classroom_id = input.classroom_id;
    if (input.subject_id !== undefined) patch.subject_id = input.subject_id;
    if (input.question_bank_id !== undefined) patch.question_bank_id = input.question_bank_id;
    if (input.proctor_id !== undefined) patch.proctor_id = input.proctor_id;
    if (input.title !== undefined) {
      const cleanTitle = sanitizePlainText(input.title);
      if (cleanTitle.length < 3) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Judul sesi ujian minimal 3 karakter.",
          400
        );
      }
      patch.title = cleanTitle;
    }
    if (input.room_label !== undefined) {
      patch.room_label = input.room_label ? sanitizePlainText(input.room_label) || null : null;
    }
    if (nextPinHash) patch.pin_hash = nextPinHash;
    if (input.duration_minutes !== undefined) patch.duration_minutes = input.duration_minutes;
    if (input.grace_window_sec !== undefined) patch.grace_window_sec = input.grace_window_sec;
    if (input.scheduled_start_at !== undefined) patch.scheduled_start_at = nextScheduledStart;
    if (input.scheduled_end_at !== undefined) patch.scheduled_end_at = nextScheduledEnd;
    if (input.strict_mode !== undefined) patch.strict_mode = input.strict_mode;
    if (input.max_strikes !== undefined) patch.max_strikes = input.max_strikes;
    if (input.shuffle_questions !== undefined) patch.shuffle_questions = input.shuffle_questions;
    if (input.shuffle_options !== undefined) patch.shuffle_options = input.shuffle_options;
    if (input.show_score_to_student !== undefined) {
      patch.show_score_to_student = input.show_score_to_student;
    }
    if (input.kktp_threshold !== undefined) patch.kktp_threshold = input.kktp_threshold.toFixed(2);
    if (input.status !== undefined) {
      patch.status = input.status as ExamSessionStatus;
      if (input.status === "CLOSED" && !existing.closed_at) {
        patch.closed_at = new Date();
      }
    }

    const [updated] = await tx
      .update(examSessions)
      .set(patch)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    const [classroom] = await tx
      .select({ name: classrooms.name })
      .from(classrooms)
      .where(
        and(eq(classrooms.id, updated.classroom_id), eq(classrooms.tenant_id, context.tenantId))
      )
      .limit(1);
    const [subject] = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.id, updated.subject_id), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);
    const questionRows = await tx
      .select({ id: examSessionQuestions.id })
      .from(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, updated.id),
          eq(examSessionQuestions.tenant_id, context.tenantId)
        )
      );

    return {
      exam_session: serializeExamSessionRow(updated, {
        classroom_name: classroom?.name ?? null,
        subject_name: subject?.name ?? null,
        question_count: questionRows.length,
      }),
    };
  });
}

export async function deleteExamSession(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .for("update")
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionManageable(existing, context);

    if (existing.status !== "DRAFT") {
      const attemptRows = await tx
        .select({ id: examAttempts.id })
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.exam_session_id, sessionId),
            eq(examAttempts.tenant_id, context.tenantId)
          )
        )
        .limit(1);
      if (attemptRows.length > 0) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Sesi ujian yang sudah memiliki peserta tidak dapat dihapus.",
          409
        );
      }
    }

    await tx
      .delete(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)));

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "EXAM_SESSION_DELETED",
      targetEntity: "exam_sessions",
      targetId: sessionId,
    });

    return { deleted_id: sessionId };
  });
}

export async function publishExamSession(
  context: VerifiedStaffContext,
  sessionId: string,
  input: PublishExamSessionInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .for("update")
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionManageable(session, context);

    if (session.status !== "DRAFT") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Sesi ujian sudah diterbitkan atau ditutup.",
        409
      );
    }

    const resolvedBankId =
      input.question_bank_id !== undefined ? input.question_bank_id : session.question_bank_id;

    let selectedQuestions: Array<typeof questions.$inferSelect> = [];

    if (input.question_ids && input.question_ids.length > 0) {
      const uniqueIds = Array.from(new Set(input.question_ids));
      if (uniqueIds.length !== input.question_ids.length) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Daftar question_ids tidak boleh mengandung duplikat.",
          400
        );
      }

      const fetched = await tx
        .select()
        .from(questions)
        .where(and(eq(questions.tenant_id, context.tenantId), inArray(questions.id, uniqueIds)));

      const byId = new Map(fetched.map((q) => [q.id, q]));
      if (byId.size !== uniqueIds.length) {
        throw new IdentityTenantError(
          "NOT_FOUND",
          "Sebagian butir soal tidak ditemukan di sekolah ini.",
          404
        );
      }

      const bankIds = Array.from(new Set(fetched.map((q) => q.bank_id)));
      const banks = await tx
        .select({
          id: questionBanks.id,
          author_id: questionBanks.author_id,
          visibility: questionBanks.visibility,
        })
        .from(questionBanks)
        .where(
          and(eq(questionBanks.tenant_id, context.tenantId), inArray(questionBanks.id, bankIds))
        );
      for (const bank of banks) {
        assertQuestionBankReadable(bank, context);
      }

      selectedQuestions = uniqueIds.map((id) => byId.get(id)!);
    } else if (resolvedBankId) {
      const [bank] = await tx
        .select({
          id: questionBanks.id,
          author_id: questionBanks.author_id,
          visibility: questionBanks.visibility,
        })
        .from(questionBanks)
        .where(
          and(eq(questionBanks.id, resolvedBankId), eq(questionBanks.tenant_id, context.tenantId))
        )
        .limit(1);

      if (!bank) {
        throw new IdentityTenantError("NOT_FOUND", "Bank soal tidak ditemukan.", 404);
      }
      assertQuestionBankReadable(bank, context);

      selectedQuestions = await tx
        .select()
        .from(questions)
        .where(
          and(eq(questions.tenant_id, context.tenantId), eq(questions.bank_id, resolvedBankId))
        )
        .orderBy(asc(questions.created_at), asc(questions.id));
    } else {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Pilih Bank Soal atau daftar butir soal sebelum menerbitkan ujian.",
        400,
        [{ field: "question_bank_id", issue: "Sumber soal wajib dipilih" }]
      );
    }

    if (selectedQuestions.length === 0) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Bank soal yang dipilih belum memiliki butir soal.",
        400
      );
    }

    if (selectedQuestions.length > 200) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Maksimal 200 butir soal per sesi ujian.",
        400
      );
    }

    // Clear any leftover snapshots on DRAFT just in case, then insert immutable snapshot rows
    await tx
      .delete(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, session.id),
          eq(examSessionQuestions.tenant_id, context.tenantId)
        )
      );

    const snapshotValues = selectedQuestions.map((q, index) => {
      const snapshotJson: ExamQuestionSnapshotJson = {
        source_question_id: q.id,
        question_type: q.question_type,
        topic_tag: q.topic_tag,
        difficulty_label: q.difficulty_label,
        stem_html: q.stem_html,
        media_path: q.media_path,
        options_json: q.options_json,
        answer_key_json: q.answer_key_json,
        rubric_text: q.rubric_text,
      };
      return {
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        exam_session_id: session.id,
        source_question_id: q.id,
        order_index: index + 1,
        question_snapshot_json: snapshotJson,
        weight: q.weight,
      };
    });

    await tx.insert(examSessionQuestions).values(snapshotValues);

    const now = new Date();
    const nextActiveToken =
      session.exam_event_id !== null
        ? (session.active_token ?? generateActiveToken())
        : session.active_token;

    const [updated] = await tx
      .update(examSessions)
      .set({
        question_bank_id: resolvedBankId ?? null,
        active_token: nextActiveToken,
        status: "OPEN",
        published_at: now,
        updated_at: now,
      })
      .where(and(eq(examSessions.id, session.id), eq(examSessions.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal menerbitkan sesi ujian.", 500);
    }

    const [classroom] = await tx
      .select({ name: classrooms.name })
      .from(classrooms)
      .where(
        and(eq(classrooms.id, updated.classroom_id), eq(classrooms.tenant_id, context.tenantId))
      )
      .limit(1);
    const [subject] = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.id, updated.subject_id), eq(subjects.tenant_id, context.tenantId)))
      .limit(1);

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "EXAM_SESSION_PUBLISHED",
      targetEntity: "exam_sessions",
      targetId: updated.id,
      metadata: {
        question_count: snapshotValues.length,
        has_active_token: nextActiveToken !== null,
      },
    });

    return {
      exam_session: serializeExamSessionRow(updated, {
        classroom_name: classroom?.name ?? null,
        subject_name: subject?.name ?? null,
        question_count: snapshotValues.length,
      }),
    };
  });
}

export async function rotateExamSessionToken(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .for("update")
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionMonitorable(session, context);

    if (session.status !== "OPEN") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Token sesi hanya dapat diputar saat ujian berstatus OPEN.",
        409
      );
    }

    const nextToken = generateActiveToken();
    const now = new Date();

    const [updated] = await tx
      .update(examSessions)
      .set({
        active_token: nextToken,
        updated_at: now,
      })
      .where(and(eq(examSessions.id, session.id), eq(examSessions.tenant_id, context.tenantId)))
      .returning({
        id: examSessions.id,
        active_token: examSessions.active_token,
        updated_at: examSessions.updated_at,
      });

    return {
      exam_session_id: updated?.id ?? session.id,
      active_token: updated?.active_token ?? nextToken,
      rotated_at: (updated?.updated_at ?? now).toISOString(),
    };
  });
}

export async function getExamSessionMonitor(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [sessionRow] = await tx
      .select({
        session: examSessions,
        classroom_name: classrooms.name,
        subject_name: subjects.name,
        proctor_name: authUsers.name,
      })
      .from(examSessions)
      .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
      .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
      .leftJoin(authUsers, eq(authUsers.id, examSessions.proctor_id))
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .limit(1);

    if (!sessionRow) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionMonitorable(sessionRow.session, context);

    const rosterStudents = await tx
      .select({
        id: students.id,
        full_name: students.full_name,
      })
      .from(students)
      .where(
        and(
          eq(students.tenant_id, context.tenantId),
          eq(students.classroom_id, sessionRow.session.classroom_id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name));

    const attemptRows = await tx
      .select({
        attempt: examAttempts,
        student_name: students.full_name,
      })
      .from(examAttempts)
      .innerJoin(students, eq(students.id, examAttempts.student_id))
      .where(
        and(
          eq(examAttempts.tenant_id, context.tenantId),
          eq(examAttempts.exam_session_id, sessionId)
        )
      );

    const attemptByStudentId = new Map(attemptRows.map((row) => [row.attempt.student_id, row]));
    const now = new Date();
    const nowMs = now.getTime();

    const metrics: Record<MonitorParticipantState, number> & { total_students: number } = {
      working: 0,
      away: 0,
      locked: 0,
      poor_signal: 0,
      submitted: 0,
      not_started: 0,
      absent: 0,
      total_students: 0,
    };

    const seenStudentIds = new Set<string>();
    const participants: Array<{
      student_id: string;
      full_name: string;
      attempt_id: string | null;
      attempt_status: ExamAttemptStatus;
      monitor_state: MonitorParticipantState;
      strike_count: number;
      total_away_seconds: number;
      is_away: boolean;
      last_heartbeat_at: string | null;
      server_started_at: string | null;
      server_ends_at: string | null;
      extra_time_seconds: number;
      submitted_at: string | null;
      needs_action: boolean;
    }> = [];

    const pushParticipant = (
      studentId: string,
      fullName: string,
      attempt: typeof examAttempts.$inferSelect | null
    ) => {
      seenStudentIds.add(studentId);
      const status: ExamAttemptStatus = attempt?.status ?? "NOT_STARTED";
      const monitorState = classifyMonitorParticipantState({
        status,
        isAway: attempt?.is_away ?? false,
        lastHeartbeatAt: attempt?.last_heartbeat_at ?? null,
        nowMs,
      });
      metrics[monitorState] += 1;
      metrics.total_students += 1;

      participants.push({
        student_id: studentId,
        full_name: fullName,
        attempt_id: attempt?.id ?? null,
        attempt_status: status,
        monitor_state: monitorState,
        strike_count: attempt?.strike_count ?? 0,
        total_away_seconds: attempt?.total_away_seconds ?? 0,
        is_away: attempt?.is_away ?? false,
        last_heartbeat_at: attempt?.last_heartbeat_at?.toISOString() ?? null,
        server_started_at: attempt?.server_started_at?.toISOString() ?? null,
        server_ends_at: attempt?.server_ends_at?.toISOString() ?? null,
        extra_time_seconds: attempt?.extra_time_seconds ?? 0,
        submitted_at: attempt?.submitted_at?.toISOString() ?? null,
        needs_action: monitorState === "locked",
      });
    };

    for (const student of rosterStudents) {
      const attemptEntry = attemptByStudentId.get(student.id);
      pushParticipant(student.id, student.full_name, attemptEntry?.attempt ?? null);
    }

    // Include any historical attempt if student was later marked inactive in roster
    for (const attemptEntry of attemptRows) {
      if (!seenStudentIds.has(attemptEntry.attempt.student_id)) {
        pushParticipant(
          attemptEntry.attempt.student_id,
          attemptEntry.student_name,
          attemptEntry.attempt
        );
      }
    }

    const recentLogs = await tx
      .select({
        id: examProctorLogs.id,
        attempt_id: examProctorLogs.attempt_id,
        student_id: examAttempts.student_id,
        student_name: students.full_name,
        actor_type: examProctorLogs.actor_type,
        event_type: examProctorLogs.event_type,
        duration_seconds: examProctorLogs.duration_seconds,
        note: examProctorLogs.note,
        created_at: examProctorLogs.created_at,
      })
      .from(examProctorLogs)
      .innerJoin(examAttempts, eq(examAttempts.id, examProctorLogs.attempt_id))
      .innerJoin(students, eq(students.id, examAttempts.student_id))
      .where(
        and(
          eq(examProctorLogs.tenant_id, context.tenantId),
          eq(examProctorLogs.exam_session_id, sessionId)
        )
      )
      .orderBy(desc(examProctorLogs.created_at), desc(examProctorLogs.id))
      .limit(50);

    return {
      server_time_utc: now.toISOString(),
      exam_session: {
        id: sessionRow.session.id,
        title: sessionRow.session.title,
        room_label: sessionRow.session.room_label,
        classroom_name: sessionRow.classroom_name,
        subject_name: sessionRow.subject_name,
        proctor_name: sessionRow.proctor_name,
        session_code: sessionRow.session.session_code,
        active_token: sessionRow.session.active_token,
        status: sessionRow.session.status,
        strict_mode: sessionRow.session.strict_mode,
        max_strikes: sessionRow.session.max_strikes,
        duration_minutes: sessionRow.session.duration_minutes,
        grace_window_sec: sessionRow.session.grace_window_sec,
      },
      metrics,
      participants,
      recent_logs: recentLogs.map((log) => ({
        id: log.id,
        attempt_id: log.attempt_id,
        student_id: log.student_id,
        student_name: log.student_name,
        actor_type: log.actor_type,
        event_type: log.event_type,
        duration_seconds: log.duration_seconds,
        note: log.note,
        created_at: log.created_at.toISOString(),
      })),
    };
  });
}

async function loadAuthorizedSessionAndAttemptForProctor(
  tx: LokaAjarDbTransaction,
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string
) {
  const [session] = await tx
    .select()
    .from(examSessions)
    .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
    .limit(1);

  if (!session) {
    throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
  }

  assertSessionMonitorable(session, context);

  const [attempt] = await tx
    .select()
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.id, attemptId),
        eq(examAttempts.exam_session_id, sessionId),
        eq(examAttempts.tenant_id, context.tenantId)
      )
    )
    .for("update")
    .limit(1);

  if (!attempt) {
    throw new IdentityTenantError("NOT_FOUND", "Data peserta ujian tidak ditemukan.", 404);
  }

  return { session, attempt };
}

export async function unlockExamAttempt(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string,
  input: ProctorActionNoteInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { attempt } = await loadAuthorizedSessionAndAttemptForProctor(
      tx,
      context,
      sessionId,
      attemptId
    );

    if (attempt.status !== "LOCKED") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Peserta tidak sedang berada dalam status terkunci.",
        409
      );
    }

    const now = new Date();
    const [updated] = await tx
      .update(examAttempts)
      .set({
        status: "IN_PROGRESS",
        is_away: false,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, context.tenantId)))
      .returning();

    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      exam_session_id: sessionId,
      attempt_id: attempt.id,
      actor_type: "PROCTOR",
      actor_user_id: context.userId,
      event_type: "UNLOCKED",
      note: input.note ? sanitizePlainText(input.note) || null : null,
    });

    return {
      attempt_id: updated?.id ?? attempt.id,
      status: updated?.status ?? "IN_PROGRESS",
      strike_count: updated?.strike_count ?? attempt.strike_count,
      unlocked_at: now.toISOString(),
    };
  });
}

export async function forceSubmitExamAttempt(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string,
  input: ProctorActionNoteInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  const responseKeySecret = getEnv().EXAM_JWT_SECRET;

  return withTenantContext(context.tenantId, async (tx) => {
    const { attempt } = await loadAuthorizedSessionAndAttemptForProctor(
      tx,
      context,
      sessionId,
      attemptId
    );

    if (attempt.status === "SUBMITTED" || attempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Peserta sudah mengumpulkan ujian atau berstatus tidak hadir.",
        409
      );
    }

    const sessionQuestions = await tx
      .select()
      .from(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, sessionId),
          eq(examSessionQuestions.tenant_id, context.tenantId)
        )
      )
      .orderBy(asc(examSessionQuestions.order_index));

    const existingAnswers = await tx
      .select()
      .from(examAnswers)
      .where(
        and(eq(examAnswers.attempt_id, attempt.id), eq(examAnswers.tenant_id, context.tenantId))
      );

    const answerByQuestionId = new Map(existingAnswers.map((a) => [a.session_question_id, a]));
    const gradedByQuestionId = new Map<string, GradedQuestionResult>();

    for (const q of sessionQuestions) {
      const existingAns = answerByQuestionId.get(q.id);
      const graded = gradeObjectiveQuestion({
        snapshot: q.question_snapshot_json,
        weight: Number(q.weight),
        answerPayload: existingAns?.answer_payload ?? null,
        questionOrderSeed: attempt.question_order_seed,
        sessionQuestionId: q.id,
        responseKeySecret,
      });
      gradedByQuestionId.set(q.id, graded);

      if (existingAns) {
        await tx
          .update(examAnswers)
          .set({
            is_correct: graded.isCorrect,
            score_awarded: graded.scoreAwarded !== null ? graded.scoreAwarded.toFixed(2) : null,
            updated_at: new Date(),
          })
          .where(
            and(eq(examAnswers.id, existingAns.id), eq(examAnswers.tenant_id, context.tenantId))
          );
      }
    }

    const scoreSummary = computeAttemptScores({
      questions: sessionQuestions.map((q) => ({
        id: q.id,
        question_type: q.question_snapshot_json.question_type,
        weight: Number(q.weight),
      })),
      gradedByQuestionId,
    });

    const now = new Date();
    const [updated] = await tx
      .update(examAttempts)
      .set({
        status: "SUBMITTED",
        is_away: false,
        submitted_at: now,
        submission_reason: "PROCTOR_FORCE",
        auto_score: scoreSummary.autoScore.toFixed(2),
        manual_essay_score: null,
        final_score_100:
          scoreSummary.finalScore100 !== null ? scoreSummary.finalScore100.toFixed(2) : null,
        essay_review_status: scoreSummary.essayReviewStatus,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, context.tenantId)))
      .returning();

    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      exam_session_id: sessionId,
      attempt_id: attempt.id,
      actor_type: "PROCTOR",
      actor_user_id: context.userId,
      event_type: "FORCE_SUBMIT",
      note: input.note ? sanitizePlainText(input.note) || null : null,
    });

    return {
      attempt_id: updated?.id ?? attempt.id,
      status: "SUBMITTED" as const,
      submission_reason: "PROCTOR_FORCE" as const,
      submitted_at: now.toISOString(),
      auto_score: scoreSummary.autoScore,
      final_score_100: scoreSummary.finalScore100,
      essay_review_status: scoreSummary.essayReviewStatus,
    };
  });
}

export async function resetExamAttemptDevice(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string,
  input: ProctorActionNoteInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { attempt } = await loadAuthorizedSessionAndAttemptForProctor(
      tx,
      context,
      sessionId,
      attemptId
    );

    if (attempt.status === "SUBMITTED" || attempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Perangkat tidak dapat direset setelah ujian dikumpulkan atau ditandai absen.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(examAttempts)
      .set({
        device_token_hash: null,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, context.tenantId)));

    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      exam_session_id: sessionId,
      attempt_id: attempt.id,
      actor_type: "PROCTOR",
      actor_user_id: context.userId,
      event_type: "DEVICE_RESET",
      note: input.note ? sanitizePlainText(input.note) || null : null,
    });

    return {
      attempt_id: attempt.id,
      device_reset: true,
      reset_at: now.toISOString(),
    };
  });
}

export async function grantExamAttemptExtraTime(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string,
  input: ProctorExtraTimeInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  const cleanNote = sanitizePlainText(input.note);
  if (cleanNote.length < 3) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Alasan penambahan waktu darurat wajib diisi (minimal 3 karakter).",
      400,
      [{ field: "note", issue: "Catatan terlalu pendek" }]
    );
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const { session, attempt } = await loadAuthorizedSessionAndAttemptForProctor(
      tx,
      context,
      sessionId,
      attemptId
    );

    if (attempt.status === "SUBMITTED" || attempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Tambahan waktu tidak dapat diberikan untuk peserta yang sudah selesai atau absen.",
        409
      );
    }

    const now = new Date();
    const baseEndMs = (
      attempt.server_ends_at ?? new Date(now.getTime() + session.duration_minutes * 60_000)
    ).getTime();
    const nextServerEndsAt = new Date(baseEndMs + input.extra_time_seconds * 1000);
    const nextExtraTimeSeconds = attempt.extra_time_seconds + input.extra_time_seconds;

    await tx
      .update(examAttempts)
      .set({
        server_ends_at: nextServerEndsAt,
        extra_time_seconds: nextExtraTimeSeconds,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, context.tenantId)));

    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      exam_session_id: sessionId,
      attempt_id: attempt.id,
      actor_type: "PROCTOR",
      actor_user_id: context.userId,
      event_type: "EXTRA_TIME",
      duration_seconds: input.extra_time_seconds,
      note: cleanNote,
    });

    return {
      attempt_id: attempt.id,
      added_seconds: input.extra_time_seconds,
      extra_time_seconds: nextExtraTimeSeconds,
      server_ends_at: nextServerEndsAt.toISOString(),
    };
  });
}

export async function markExamStudentAbsent(
  context: VerifiedStaffContext,
  sessionId: string,
  studentId: string,
  input: ProctorActionNoteInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(studentId, "studentId", "ID siswa");

  return withTenantContext(context.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(examSessions)
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionMonitorable(session, context);

    const [student] = await tx
      .select({ id: students.id, full_name: students.full_name })
      .from(students)
      .where(
        and(
          eq(students.id, studentId),
          eq(students.classroom_id, session.classroom_id),
          eq(students.tenant_id, context.tenantId),
          eq(students.is_active, true)
        )
      )
      .limit(1);

    if (!student) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Siswa tidak ditemukan dalam daftar kelas sesi ujian ini.",
        404
      );
    }

    const [existingAttempt] = await tx
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.exam_session_id, sessionId),
          eq(examAttempts.student_id, studentId),
          eq(examAttempts.tenant_id, context.tenantId)
        )
      )
      .for("update")
      .limit(1);

    const now = new Date();
    let targetAttemptId: string;

    if (!existingAttempt) {
      targetAttemptId = generateUuidV7();
      await tx.insert(examAttempts).values({
        id: targetAttemptId,
        tenant_id: context.tenantId,
        exam_session_id: sessionId,
        student_id: studentId,
        status: "ABSENT",
        question_order_seed: 1,
      });
    } else if (existingAttempt.status === "NOT_STARTED") {
      targetAttemptId = existingAttempt.id;
      await tx
        .update(examAttempts)
        .set({
          status: "ABSENT",
          updated_at: now,
        })
        .where(
          and(eq(examAttempts.id, existingAttempt.id), eq(examAttempts.tenant_id, context.tenantId))
        );
    } else if (existingAttempt.status === "ABSENT") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Siswa sudah ditandai tidak hadir pada sesi ini.",
        409
      );
    } else {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Siswa sudah memulai atau mengumpulkan ujian sehingga tidak dapat ditandai absen.",
        409
      );
    }

    await tx.insert(examProctorLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      exam_session_id: sessionId,
      attempt_id: targetAttemptId,
      actor_type: "PROCTOR",
      actor_user_id: context.userId,
      event_type: "MARKED_ABSENT",
      note: input.note ? sanitizePlainText(input.note) || null : null,
    });

    return {
      attempt_id: targetAttemptId,
      student_id: student.id,
      status: "ABSENT" as const,
      marked_at: now.toISOString(),
    };
  });
}

/**
 * `GET /api/v1/exam-sessions/:id/print?doc=participant_cards|attendance_sheet|minutes_berita_acara`
 * Enforces strict PTS/PAS proctor room isolation (`FR-013`, `SEC-001`):
 * a `PROCTOR` assigned to Room A can print ONLY Room A and receives `403 FORBIDDEN_ROLE` on Room B.
 */
export async function printExamSessionDocument(
  context: VerifiedStaffContext,
  sessionId: string,
  docType: ExamPrintDocType
): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType: "application/pdf";
}> {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  const data = await withTenantContext(context.tenantId, async (tx) => {
    const [sessionRow] = await tx
      .select({
        session: examSessions,
        classroom_name: classrooms.name,
        subject_name: subjects.name,
        event_title: examEvents.title,
        proctor_name: authUsers.name,
        tenant_name: tenants.name,
        tenant_address: tenants.address,
        tenant_npsn: tenants.npsn,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
        letterhead_logo_path: tenants.letterhead_logo_path,
      })
      .from(examSessions)
      .innerJoin(tenants, eq(tenants.id, examSessions.tenant_id))
      .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
      .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
      .leftJoin(examEvents, eq(examEvents.id, examSessions.exam_event_id))
      .leftJoin(authUsers, eq(authUsers.id, examSessions.proctor_id))
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, context.tenantId)))
      .limit(1);

    if (!sessionRow) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
    }

    assertSessionMonitorable(sessionRow.session, context);

    let proctorNip: string | null = null;
    if (sessionRow.session.proctor_id) {
      const [proctorMembership] = await tx
        .select({ nip_or_id: tenantMemberships.nip_or_id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenant_id, context.tenantId),
            eq(tenantMemberships.user_id, sessionRow.session.proctor_id)
          )
        )
        .limit(1);
      proctorNip = proctorMembership?.nip_or_id ?? null;
    }

    const rosterStudents = await tx
      .select({
        id: students.id,
        full_name: students.full_name,
        student_number: students.student_number,
      })
      .from(students)
      .where(
        and(
          eq(students.tenant_id, context.tenantId),
          eq(students.classroom_id, sessionRow.session.classroom_id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name));

    const attemptRows = await tx
      .select({
        attempt: examAttempts,
        full_name: students.full_name,
        student_number: students.student_number,
      })
      .from(examAttempts)
      .innerJoin(students, eq(students.id, examAttempts.student_id))
      .where(
        and(
          eq(examAttempts.tenant_id, context.tenantId),
          eq(examAttempts.exam_session_id, sessionId)
        )
      );

    const attemptByStudentId = new Map(attemptRows.map((row) => [row.attempt.student_id, row]));
    const seenStudentIds = new Set<string>();
    const participants: ExamPrintParticipantRow[] = [];

    for (const s of rosterStudents) {
      seenStudentIds.add(s.id);
      const att = attemptByStudentId.get(s.id)?.attempt;
      participants.push({
        student_id: s.id,
        full_name: s.full_name,
        student_number: s.student_number,
        attempt_status: att?.status ?? "NOT_STARTED",
        strike_count: att?.strike_count ?? 0,
        total_away_seconds: att?.total_away_seconds ?? 0,
        submitted_at: att?.submitted_at?.toISOString() ?? null,
      });
    }

    for (const row of attemptRows) {
      if (!seenStudentIds.has(row.attempt.student_id)) {
        participants.push({
          student_id: row.attempt.student_id,
          full_name: row.full_name,
          student_number: row.student_number,
          attempt_status: row.attempt.status,
          strike_count: row.attempt.strike_count,
          total_away_seconds: row.attempt.total_away_seconds,
          submitted_at: row.attempt.submitted_at?.toISOString() ?? null,
        });
      }
    }

    const logRows = await tx
      .select({
        student_name: students.full_name,
        actor_type: examProctorLogs.actor_type,
        event_type: examProctorLogs.event_type,
        duration_seconds: examProctorLogs.duration_seconds,
        note: examProctorLogs.note,
        created_at: examProctorLogs.created_at,
      })
      .from(examProctorLogs)
      .innerJoin(examAttempts, eq(examAttempts.id, examProctorLogs.attempt_id))
      .innerJoin(students, eq(students.id, examAttempts.student_id))
      .where(
        and(
          eq(examProctorLogs.tenant_id, context.tenantId),
          eq(examProctorLogs.exam_session_id, sessionId)
        )
      )
      .orderBy(asc(examProctorLogs.created_at), asc(examProctorLogs.id));

    const proctorLogs: ExamPrintProctorLogRow[] = logRows.map((log) => ({
      student_name: log.student_name,
      actor_type: log.actor_type,
      event_type: log.event_type,
      duration_seconds: log.duration_seconds,
      note: log.note,
      created_at: log.created_at.toISOString(),
    }));

    return {
      sessionRow,
      proctorNip,
      participants,
      proctorLogs,
    };
  });

  const logoBytes = await loadTenantLetterheadLogoBytes(
    context.tenantId,
    data.sessionRow.letterhead_logo_path
  );

  const nowIso = new Date().toISOString();
  const buffer = await generateExamPrintPdf({
    docType,
    school: {
      name: data.sessionRow.tenant_name,
      address: data.sessionRow.tenant_address,
      npsn: data.sessionRow.tenant_npsn,
      principal_name: data.sessionRow.principal_name,
      principal_nip: data.sessionRow.principal_nip,
      logoBytes,
    },
    session: {
      id: data.sessionRow.session.id,
      title: data.sessionRow.session.title,
      event_title: data.sessionRow.event_title,
      room_label: data.sessionRow.session.room_label,
      session_code: data.sessionRow.session.session_code,
      active_token: data.sessionRow.session.active_token,
      classroom_name: data.sessionRow.classroom_name,
      subject_name: data.sessionRow.subject_name,
      proctor_name: data.sessionRow.proctor_name,
      proctor_nip: data.proctorNip,
      duration_minutes: data.sessionRow.session.duration_minutes,
      scheduled_start_at: data.sessionRow.session.scheduled_start_at?.toISOString() ?? null,
    },
    participants: data.participants,
    proctorLogs: data.proctorLogs,
    generatedAtIso: nowIso,
  });

  const safeCode = data.sessionRow.session.session_code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const safeDoc = docType.replace(/_/g, "-");

  return {
    buffer,
    filename: `${safeDoc}-${safeCode}.pdf`,
    mimeType: "application/pdf",
  };
}
