import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { verifyPassword } from "better-auth/crypto";
import { getDb, withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  aiQuotaLedger,
  attendanceRecords,
  attendanceSessions,
  authAccounts,
  authSessions,
  authUsers,
  classrooms,
  curriculumDocuments,
  examAnswers,
  examAttempts,
  examEvents,
  examItemAnalyses,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
  gameParticipants,
  gameResponses,
  gameSessions,
  gradebookColumns,
  gradebookEntries,
  paymentTransactions,
  questionBanks,
  questions,
  students,
  subjects,
  subscriptionPlans,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "../../db/schema";
import { getDbSchemaName } from "../../db/schema/schema-base";
import type { StaffRole } from "../../db/schema/types";
import { getAuth } from "../../lib/auth";
import { logger } from "../../lib/logger";
import { sanitizePlainText } from "../../lib/sanitize";
import { deleteAllTenantStorageObjects } from "../../lib/storage";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import { buildSchoolDpaMetadata, generateSchoolDpaPdf } from "./dpa-pdf";
import type { CancelTenantDeletionInput, RequestTenantDeletionInput } from "./schemas";

const DELETION_GRACE_WINDOW_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface PendingDeletionTenantRow {
  tenant_id: string;
  roles: StaffRole[];
  deletion_requested_at: Date | string | null;
  deletion_scheduled_for: Date | string | null;
}

interface DueDeletionTenantRow {
  tenant_id: string;
  deletion_scheduled_for: Date | string;
}

function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function verifyUserCredentialPassword(userId: string, password: string): Promise<void> {
  const db = getDb();
  const [account] = await db
    .select({ password_hash: authAccounts.password_hash })
    .from(authAccounts)
    .where(and(eq(authAccounts.user_id, userId), eq(authAccounts.provider_id, "credential")))
    .limit(1);

  if (!account?.password_hash) {
    throw new IdentityTenantError(
      "UNAUTHORIZED",
      "Kredensial kata sandi akun tidak ditemukan.",
      401
    );
  }

  const valid = await verifyPassword({
    hash: account.password_hash,
    password,
  });

  if (!valid) {
    throw new IdentityTenantError("UNAUTHORIZED", "Kata sandi konfirmasi tidak valid.", 401);
  }
}

export async function getSchoolDpaTemplate(staff: VerifiedStaffContext, format: "pdf" | "json") {
  const school = await withTenantContext(staff.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        tenant_id: tenants.id,
        name: tenants.name,
        institution_type: tenants.institution_type,
        npsn: tenants.npsn,
        address: tenants.address,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
      })
      .from(tenants)
      .where(eq(tenants.id, staff.tenantId))
      .limit(1);

    if (!row) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    return row;
  });

  if (format === "json") {
    return {
      format: "json" as const,
      dpa: buildSchoolDpaMetadata(school),
    };
  }

  const buffer = await generateSchoolDpaPdf(school, new Date().toISOString());
  return {
    format: "pdf" as const,
    buffer,
    filename: "School-DPA-LokaAjar-UU-PDP.pdf",
    mimeType: "application/pdf",
  };
}

/**
 * Exports all tenant-owned data inside `withTenantContext` (`SEC-006`).
 * Strictly excludes credential/security hashes (`password_hash`, `pin_hash`, `device_token_hash`, `token_hash`).
 */
export async function exportTenantPrivacyArchive(staff: VerifiedStaffContext) {
  const exportedAt = new Date();

  const archive = await withTenantContext(staff.tenantId, async (tx) => {
    const [tenantRow] = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        institution_type: tenants.institution_type,
        levels: tenants.levels,
        npsn: tenants.npsn,
        address: tenants.address,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
        letterhead_logo_path: tenants.letterhead_logo_path,
        join_code_enabled: tenants.join_code_enabled,
        status: tenants.status,
        deletion_requested_at: tenants.deletion_requested_at,
        deletion_scheduled_for: tenants.deletion_scheduled_for,
        created_at: tenants.created_at,
        updated_at: tenants.updated_at,
      })
      .from(tenants)
      .where(eq(tenants.id, staff.tenantId))
      .limit(1);

    if (!tenantRow) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    const membershipRows = await tx
      .select({
        id: tenantMemberships.id,
        user_id: tenantMemberships.user_id,
        name: authUsers.name,
        email: authUsers.email,
        email_verified: authUsers.email_verified,
        roles: tenantMemberships.roles,
        nip_or_id: tenantMemberships.nip_or_id,
        is_active: tenantMemberships.is_active,
        created_at: tenantMemberships.created_at,
      })
      .from(tenantMemberships)
      .innerJoin(authUsers, eq(authUsers.id, tenantMemberships.user_id))
      .where(eq(tenantMemberships.tenant_id, staff.tenantId))
      .orderBy(asc(tenantMemberships.created_at));

    const academicYearRows = await tx
      .select()
      .from(academicYears)
      .where(eq(academicYears.tenant_id, staff.tenantId))
      .orderBy(asc(academicYears.created_at));

    const classroomRows = await tx
      .select()
      .from(classrooms)
      .where(eq(classrooms.tenant_id, staff.tenantId))
      .orderBy(asc(classrooms.created_at));

    const subjectRows = await tx
      .select()
      .from(subjects)
      .where(eq(subjects.tenant_id, staff.tenantId))
      .orderBy(asc(subjects.created_at));

    const studentRows = await tx
      .select()
      .from(students)
      .where(eq(students.tenant_id, staff.tenantId))
      .orderBy(asc(students.created_at));

    const subscriptionRows = await tx
      .select({
        id: tenantSubscriptions.id,
        plan_id: tenantSubscriptions.plan_id,
        plan_code: subscriptionPlans.code,
        plan_name: subscriptionPlans.name,
        billing_cycle: tenantSubscriptions.billing_cycle,
        status: tenantSubscriptions.status,
        current_period_start: tenantSubscriptions.current_period_start,
        current_period_end: tenantSubscriptions.current_period_end,
        ai_units_balance: tenantSubscriptions.ai_units_balance,
        auto_renew: tenantSubscriptions.auto_renew,
        created_at: tenantSubscriptions.created_at,
      })
      .from(tenantSubscriptions)
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
      .where(eq(tenantSubscriptions.tenant_id, staff.tenantId))
      .orderBy(asc(tenantSubscriptions.created_at));

    const paymentTxRows = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.tenant_id, staff.tenantId))
      .orderBy(asc(paymentTransactions.created_at));

    const quotaLedgerRows = await tx
      .select()
      .from(aiQuotaLedger)
      .where(eq(aiQuotaLedger.tenant_id, staff.tenantId))
      .orderBy(asc(aiQuotaLedger.created_at));

    const curriculumRows = await tx
      .select()
      .from(curriculumDocuments)
      .where(eq(curriculumDocuments.tenant_id, staff.tenantId))
      .orderBy(asc(curriculumDocuments.created_at));

    const questionBankRows = await tx
      .select()
      .from(questionBanks)
      .where(eq(questionBanks.tenant_id, staff.tenantId))
      .orderBy(asc(questionBanks.created_at));

    const questionRows = await tx
      .select()
      .from(questions)
      .where(eq(questions.tenant_id, staff.tenantId))
      .orderBy(asc(questions.created_at));

    const examEventRows = await tx
      .select()
      .from(examEvents)
      .where(eq(examEvents.tenant_id, staff.tenantId))
      .orderBy(asc(examEvents.created_at));

    const examSessionRows = await tx
      .select({
        id: examSessions.id,
        exam_event_id: examSessions.exam_event_id,
        classroom_id: examSessions.classroom_id,
        subject_id: examSessions.subject_id,
        question_bank_id: examSessions.question_bank_id,
        created_by: examSessions.created_by,
        proctor_id: examSessions.proctor_id,
        title: examSessions.title,
        room_label: examSessions.room_label,
        session_code: examSessions.session_code,
        duration_minutes: examSessions.duration_minutes,
        grace_window_sec: examSessions.grace_window_sec,
        scheduled_start_at: examSessions.scheduled_start_at,
        scheduled_end_at: examSessions.scheduled_end_at,
        strict_mode: examSessions.strict_mode,
        max_strikes: examSessions.max_strikes,
        kktp_threshold: examSessions.kktp_threshold,
        status: examSessions.status,
        published_at: examSessions.published_at,
        closed_at: examSessions.closed_at,
        created_at: examSessions.created_at,
      })
      .from(examSessions)
      .where(eq(examSessions.tenant_id, staff.tenantId))
      .orderBy(asc(examSessions.created_at));

    const examSessionQuestionRows = await tx
      .select()
      .from(examSessionQuestions)
      .where(eq(examSessionQuestions.tenant_id, staff.tenantId))
      .orderBy(asc(examSessionQuestions.created_at));

    const examAttemptRows = await tx
      .select({
        id: examAttempts.id,
        exam_session_id: examAttempts.exam_session_id,
        student_id: examAttempts.student_id,
        status: examAttempts.status,
        server_started_at: examAttempts.server_started_at,
        server_ends_at: examAttempts.server_ends_at,
        extra_time_seconds: examAttempts.extra_time_seconds,
        submitted_at: examAttempts.submitted_at,
        submission_reason: examAttempts.submission_reason,
        strike_count: examAttempts.strike_count,
        total_away_seconds: examAttempts.total_away_seconds,
        auto_score: examAttempts.auto_score,
        manual_essay_score: examAttempts.manual_essay_score,
        final_score_100: examAttempts.final_score_100,
        essay_review_status: examAttempts.essay_review_status,
        created_at: examAttempts.created_at,
      })
      .from(examAttempts)
      .where(eq(examAttempts.tenant_id, staff.tenantId))
      .orderBy(asc(examAttempts.created_at));

    const examAnswerRows = await tx
      .select()
      .from(examAnswers)
      .where(eq(examAnswers.tenant_id, staff.tenantId))
      .orderBy(asc(examAnswers.created_at));

    const examProctorLogRows = await tx
      .select()
      .from(examProctorLogs)
      .where(eq(examProctorLogs.tenant_id, staff.tenantId))
      .orderBy(asc(examProctorLogs.created_at));

    const examAnalysisRows = await tx
      .select()
      .from(examItemAnalyses)
      .where(eq(examItemAnalyses.tenant_id, staff.tenantId))
      .orderBy(asc(examItemAnalyses.created_at));

    const gradebookColumnRows = await tx
      .select()
      .from(gradebookColumns)
      .where(eq(gradebookColumns.tenant_id, staff.tenantId))
      .orderBy(asc(gradebookColumns.created_at));

    const gradebookEntryRows = await tx
      .select()
      .from(gradebookEntries)
      .where(eq(gradebookEntries.tenant_id, staff.tenantId))
      .orderBy(asc(gradebookEntries.created_at));

    const attendanceSessionRows = await tx
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.tenant_id, staff.tenantId))
      .orderBy(asc(attendanceSessions.created_at));

    const attendanceRecordRows = await tx
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.tenant_id, staff.tenantId))
      .orderBy(asc(attendanceRecords.created_at));

    const gameSessionRows = await tx
      .select()
      .from(gameSessions)
      .where(eq(gameSessions.tenant_id, staff.tenantId))
      .orderBy(asc(gameSessions.created_at));

    const gameParticipantRows = await tx
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.tenant_id, staff.tenantId))
      .orderBy(asc(gameParticipants.joined_at));

    const gameResponseRows = await tx
      .select()
      .from(gameResponses)
      .where(eq(gameResponses.tenant_id, staff.tenantId))
      .orderBy(asc(gameResponses.answered_at));

    const auditLogRows = await tx
      .select()
      .from(tenantAuditLogs)
      .where(eq(tenantAuditLogs.tenant_id, staff.tenantId))
      .orderBy(asc(tenantAuditLogs.created_at));

    const counts = {
      memberships: membershipRows.length,
      academic_years: academicYearRows.length,
      classrooms: classroomRows.length,
      subjects: subjectRows.length,
      students: studentRows.length,
      subscriptions: subscriptionRows.length,
      payment_transactions: paymentTxRows.length,
      ai_quota_ledger: quotaLedgerRows.length,
      curriculum_documents: curriculumRows.length,
      question_banks: questionBankRows.length,
      questions: questionRows.length,
      exam_events: examEventRows.length,
      exam_sessions: examSessionRows.length,
      exam_session_questions: examSessionQuestionRows.length,
      exam_attempts: examAttemptRows.length,
      exam_answers: examAnswerRows.length,
      exam_proctor_logs: examProctorLogRows.length,
      exam_item_analyses: examAnalysisRows.length,
      gradebook_columns: gradebookColumnRows.length,
      gradebook_entries: gradebookEntryRows.length,
      attendance_sessions: attendanceSessionRows.length,
      attendance_records: attendanceRecordRows.length,
      game_sessions: gameSessionRows.length,
      game_participants: gameParticipantRows.length,
      game_responses: gameResponseRows.length,
      tenant_audit_logs: auditLogRows.length,
    };

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: staff.tenantId,
      actor_user_id: staff.userId,
      action: "DATA_EXPORTED",
      target_entity: "tenants",
      target_id: staff.tenantId,
      metadata: {
        exported_at_utc: exportedAt.toISOString(),
        schema_version: "lokaajar-pdp-export-v1",
        counts,
      },
    });

    return {
      schema_version: "lokaajar-pdp-export-v1",
      legal_basis: "UU No. 27 Tahun 2022 (UU PDP) & PP No. 33 Tahun 2026",
      exported_at_utc: exportedAt.toISOString(),
      tenant_id: staff.tenantId,
      counts,
      data: {
        tenant: tenantRow,
        memberships: membershipRows,
        academic_years: academicYearRows,
        classrooms: classroomRows,
        subjects: subjectRows,
        students: studentRows,
        subscriptions: subscriptionRows,
        payment_transactions: paymentTxRows,
        ai_quota_ledger: quotaLedgerRows,
        curriculum_documents: curriculumRows,
        question_banks: questionBankRows,
        questions: questionRows,
        exam_events: examEventRows,
        exam_sessions: examSessionRows,
        exam_session_questions: examSessionQuestionRows,
        exam_attempts: examAttemptRows,
        exam_answers: examAnswerRows,
        exam_proctor_logs: examProctorLogRows,
        exam_item_analyses: examAnalysisRows,
        gradebook_columns: gradebookColumnRows,
        gradebook_entries: gradebookEntryRows,
        attendance_sessions: attendanceSessionRows,
        attendance_records: attendanceRecordRows,
        game_sessions: gameSessionRows,
        game_participants: gameParticipantRows,
        game_responses: gameResponseRows,
        tenant_audit_logs: auditLogRows,
      },
    };
  });

  logger.info({
    module: "privacy",
    event: "tenant_data_exported",
    tenant_id: staff.tenantId,
    metadata: {
      counts: archive.counts,
    },
  });

  return archive;
}

export async function requestTenantDeletion(
  staff: VerifiedStaffContext,
  input: RequestTenantDeletionInput
) {
  await verifyUserCredentialPassword(staff.userId, input.password);

  const now = new Date();
  const scheduledFor = new Date(now.getTime() + DELETION_GRACE_WINDOW_DAYS * MS_PER_DAY);
  const cleanReason = input.reason ? sanitizePlainText(input.reason).slice(0, 500) : null;

  const result = await withTenantContext(staff.tenantId, async (tx) => {
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, staff.tenantId))
      .for("update")
      .limit(1);

    if (!tenant) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    if (tenant.status === "DELETION_PENDING") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Permintaan penghapusan sekolah sudah berstatus tertunda (DELETION_PENDING).",
        409
      );
    }

    await tx
      .update(tenants)
      .set({
        status: "DELETION_PENDING",
        deletion_requested_at: now,
        deletion_scheduled_for: scheduledFor,
        deletion_requested_by: staff.userId,
        deletion_reason: cleanReason,
        updated_at: now,
      })
      .where(eq(tenants.id, staff.tenantId));

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: staff.tenantId,
      actor_user_id: staff.userId,
      action: "TENANT_DELETION_REQUESTED",
      target_entity: "tenants",
      target_id: staff.tenantId,
      metadata: {
        deletion_requested_at: now.toISOString(),
        deletion_scheduled_for: scheduledFor.toISOString(),
        grace_window_days: DELETION_GRACE_WINDOW_DAYS,
        reason: cleanReason,
      },
    });

    return {
      tenant_id: staff.tenantId,
      status: "DELETION_PENDING" as const,
      deletion_requested_at: now.toISOString(),
      deletion_scheduled_for: scheduledFor.toISOString(),
      grace_window_days: DELETION_GRACE_WINDOW_DAYS,
      reason: cleanReason,
    };
  });

  logger.info({
    module: "privacy",
    event: "tenant_deletion_requested",
    tenant_id: staff.tenantId,
    metadata: {
      deletion_scheduled_for: result.deletion_scheduled_for,
    },
  });

  return result;
}

async function queryUserPendingDeletionTenants(
  userId: string
): Promise<PendingDeletionTenantRow[]> {
  const db = getDb();
  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."get_user_pending_deletion_tenants"`);
  const result = await db.execute(
    sql`SELECT tenant_id, roles, deletion_requested_at, deletion_scheduled_for FROM ${fnIdentifier}(${userId}::uuid)`
  );
  return Array.isArray(result) ? (result as unknown as PendingDeletionTenantRow[]) : [];
}

async function requireAuthenticatedSessionUser(request: Request): Promise<{
  userId: string;
  sessionId: string;
  activeTenantId: string | null;
}> {
  const sessionResult = await getAuth().api.getSession({
    headers: request.headers,
  });

  if (!sessionResult?.session || !sessionResult?.user) {
    throw new IdentityTenantError("UNAUTHORIZED", "Sesi tidak valid atau telah berakhir.", 401);
  }

  const rawSession = sessionResult.session as {
    id: string;
    activeTenantId?: string | null;
  };
  const rawUser = sessionResult.user as { id: string };

  return {
    userId: rawUser.id,
    sessionId: rawSession.id,
    activeTenantId:
      typeof rawSession.activeTenantId === "string" && isValidUuid(rawSession.activeTenantId)
        ? rawSession.activeTenantId.trim()
        : null,
  };
}

export async function getPendingTenantDeletionStatus(request: Request) {
  const session = await requireAuthenticatedSessionUser(request);
  const pendingRows = await queryUserPendingDeletionTenants(session.userId);

  if (pendingRows.length === 0) {
    if (session.activeTenantId) {
      const membership = await withTenantContext(session.activeTenantId, async (tx) => {
        const [row] = await tx
          .select({
            roles: tenantMemberships.roles,
            is_active: tenantMemberships.is_active,
          })
          .from(tenantMemberships)
          .where(
            and(
              eq(tenantMemberships.tenant_id, session.activeTenantId!),
              eq(tenantMemberships.user_id, session.userId)
            )
          )
          .limit(1);
        return row ?? null;
      });

      if (!membership) {
        throw new IdentityTenantError(
          "FORBIDDEN_ROLE",
          "Keanggotaan pada sekolah ini tidak ditemukan.",
          403
        );
      }
      if (!membership.is_active) {
        throw new IdentityTenantError(
          "MEMBERSHIP_DEACTIVATED",
          "Keanggotaan Anda telah dinonaktifkan oleh Admin Sekolah.",
          403
        );
      }
      if (!membership.roles.includes("SCHOOL_ADMIN")) {
        throw new IdentityTenantError(
          "FORBIDDEN_ROLE",
          "Hanya Admin Sekolah yang dapat mengakses status penghapusan data.",
          403
        );
      }

      return {
        has_pending_deletion: false,
        pending_deletions: [],
      };
    }

    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Tidak ada permintaan penghapusan sekolah aktif untuk akun Anda.",
      403
    );
  }

  return {
    has_pending_deletion: true,
    pending_deletions: pendingRows.map((row) => ({
      tenant_id: row.tenant_id,
      status: "DELETION_PENDING" as const,
      deletion_requested_at: toIsoStringOrNull(row.deletion_requested_at),
      deletion_scheduled_for: toIsoStringOrNull(row.deletion_scheduled_for),
    })),
  };
}

export async function cancelTenantDeletion(
  request: Request,
  input: CancelTenantDeletionInput = {}
) {
  const session = await requireAuthenticatedSessionUser(request);
  const pendingRows = await queryUserPendingDeletionTenants(session.userId);

  let targetRow: PendingDeletionTenantRow | undefined;
  if (input.tenant_id) {
    targetRow = pendingRows.find((r) => r.tenant_id === input.tenant_id);
  } else if (session.activeTenantId) {
    targetRow = pendingRows.find((r) => r.tenant_id === session.activeTenantId) ?? pendingRows[0];
  } else {
    targetRow = pendingRows[0];
  }

  if (!targetRow) {
    throw new IdentityTenantError(
      "NOT_FOUND",
      "Tidak ditemukan permintaan penghapusan sekolah yang tertunda.",
      404
    );
  }

  if (input.password) {
    await verifyUserCredentialPassword(session.userId, input.password);
  }

  const now = new Date();

  const cancelled = await withTenantContext(targetRow.tenant_id, async (tx) => {
    const [membership] = await tx
      .select({
        roles: tenantMemberships.roles,
        is_active: tenantMemberships.is_active,
      })
      .from(tenantMemberships)
      .where(
        and(
          eq(tenantMemberships.tenant_id, targetRow.tenant_id),
          eq(tenantMemberships.user_id, session.userId)
        )
      )
      .limit(1);

    if (!membership || !membership.is_active || !membership.roles.includes("SCHOOL_ADMIN")) {
      throw new IdentityTenantError(
        "FORBIDDEN_ROLE",
        "Hanya Admin Sekolah aktif yang dapat membatalkan penghapusan tenant.",
        403
      );
    }

    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, targetRow.tenant_id))
      .for("update")
      .limit(1);

    if (!tenant || tenant.status !== "DELETION_PENDING") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Status sekolah tidak berada pada masa tunggu penghapusan.",
        409
      );
    }

    if (tenant.deletion_scheduled_for && now.getTime() >= tenant.deletion_scheduled_for.getTime()) {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Jendela pembatalan 7 hari telah berakhir; penghapusan permanen sedang diproses.",
        409
      );
    }

    await tx
      .update(tenants)
      .set({
        status: "ACTIVE",
        deletion_requested_at: null,
        deletion_scheduled_for: null,
        deletion_requested_by: null,
        deletion_reason: null,
        updated_at: now,
      })
      .where(eq(tenants.id, targetRow.tenant_id));

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: targetRow.tenant_id,
      actor_user_id: session.userId,
      action: "TENANT_DELETION_CANCELLED",
      target_entity: "tenants",
      target_id: targetRow.tenant_id,
      metadata: {
        cancelled_at: now.toISOString(),
      },
    });

    return {
      tenant_id: targetRow.tenant_id,
      status: "ACTIVE" as const,
      cancelled_at: now.toISOString(),
    };
  });

  if (!session.activeTenantId) {
    const db = getDb();
    await db
      .update(authSessions)
      .set({
        active_tenant_id: targetRow.tenant_id,
        active_role: "SCHOOL_ADMIN",
        updated_at: now,
      })
      .where(and(eq(authSessions.id, session.sessionId), eq(authSessions.user_id, session.userId)));
  }

  logger.info({
    module: "privacy",
    event: "tenant_deletion_cancelled",
    tenant_id: cancelled.tenant_id,
  });

  return cancelled;
}

async function purgeUnaffiliatedAuthUsers(
  tx: LokaAjarDbTransaction,
  candidateUserIds: readonly string[]
): Promise<number> {
  const validIds = Array.from(new Set(candidateUserIds.filter((id) => isValidUuid(id))));
  if (validIds.length === 0) {
    return 0;
  }

  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."purge_unaffiliated_auth_users"`);
  const uuidArrayExpr = sql`ARRAY[${sql.join(
    validIds.map((id) => sql`${id}::uuid`),
    sql`, `
  )}]`;

  const result = await tx.execute(sql`SELECT ${fnIdentifier}(${uuidArrayExpr}) AS purged_count`);
  const rows = result as unknown as Array<{ purged_count?: number }>;
  return Number(rows[0]?.purged_count ?? 0);
}

/**
 * Controlled Right to Erasure execution (`SEC-006`):
 * Removes ONLY the target `tenant_id` across `DB_SCHEMA` via FK cascade and removes
 * ONLY objects strictly inside `lokaajar-files/tenants/{tenant_id}/`.
 * Never touches any other tenant, `public`, or `auth`.
 */
export async function executeTenantDeletion(
  tenantId: string,
  options: {
    now?: Date;
    forceImmediateForAuthorizedTest?: boolean;
  } = {}
) {
  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tenant tidak valid.", 400, [
      { field: "tenant_id", issue: "Format UUID tidak valid" },
    ]);
  }

  const now = options.now ?? new Date();
  const allowBypassGraceWindow =
    Boolean(options.forceImmediateForAuthorizedTest) && process.env.NODE_ENV !== "production";

  const executionResult = await withTenantContext(tenantId, async (tx) => {
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .for("update")
      .limit(1);

    if (!tenant) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    if (tenant.status !== "DELETION_PENDING") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Penghapusan permanen hanya diizinkan pada tenant berstatus DELETION_PENDING.",
        409
      );
    }

    if (!allowBypassGraceWindow) {
      if (
        !tenant.deletion_scheduled_for ||
        now.getTime() < tenant.deletion_scheduled_for.getTime()
      ) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Jendela pembatalan 7 hari untuk tenant ini belum berakhir.",
          409
        );
      }
    }

    const membershipRows = await tx
      .select({ user_id: tenantMemberships.user_id })
      .from(tenantMemberships)
      .where(eq(tenantMemberships.tenant_id, tenantId));

    const questionMediaRows = await tx
      .select({ media_path: questions.media_path })
      .from(questions)
      .where(and(eq(questions.tenant_id, tenantId), isNotNull(questions.media_path)));

    const knownStoragePaths: string[] = [];
    if (tenant.letterhead_logo_path) {
      knownStoragePaths.push(tenant.letterhead_logo_path);
    }
    for (const row of questionMediaRows) {
      if (row.media_path) {
        knownStoragePaths.push(row.media_path);
      }
    }

    const { removedPaths } = await deleteAllTenantStorageObjects(tenantId, knownStoragePaths);

    await tx
      .update(authSessions)
      .set({
        active_tenant_id: null,
        active_role: null,
        updated_at: now,
      })
      .where(eq(authSessions.active_tenant_id, tenantId));

    const deletedTenants = await tx
      .delete(tenants)
      .where(eq(tenants.id, tenantId))
      .returning({ id: tenants.id });

    if (deletedTenants.length === 0) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah gagal dihapus.", 404);
    }

    const candidateUserIds = [
      ...membershipRows.map((m) => m.user_id),
      ...(tenant.deletion_requested_by ? [tenant.deletion_requested_by] : []),
    ];
    const purgedAuthUsersCount = await purgeUnaffiliatedAuthUsers(tx, candidateUserIds);

    return {
      deleted_tenant_id: tenantId,
      removed_storage_paths: removedPaths,
      purged_auth_users_count: purgedAuthUsersCount,
      executed_at_utc: now.toISOString(),
    };
  });

  logger.info({
    module: "privacy",
    event: "tenant_deletion_executed",
    tenant_id: tenantId,
    metadata: {
      removed_storage_count: executionResult.removed_storage_paths.length,
      purged_auth_users_count: executionResult.purged_auth_users_count,
    },
  });

  return executionResult;
}

export async function executeDueTenantDeletions(now = new Date()) {
  const db = getDb();
  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."list_due_deletion_tenants"`);
  const result = await db.execute(
    sql`SELECT tenant_id, deletion_scheduled_for FROM ${fnIdentifier}(${now.toISOString()}::timestamptz)`
  );
  const dueRows = Array.isArray(result) ? (result as unknown as DueDeletionTenantRow[]) : [];

  const executed: Array<Awaited<ReturnType<typeof executeTenantDeletion>>> = [];
  for (const row of dueRows) {
    const res = await executeTenantDeletion(row.tenant_id, { now });
    executed.push(res);
  }

  return {
    due_count: dueRows.length,
    executed,
  };
}
