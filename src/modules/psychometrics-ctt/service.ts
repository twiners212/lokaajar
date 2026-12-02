import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  classrooms,
  examAnswers,
  examAttempts,
  examItemAnalyses,
  examSessionQuestions,
  examSessions,
  students,
  subjects,
  tenantAuditLogs,
} from "../../db/schema";
import type {
  EssayReviewStatus,
  ExamAttemptStatus,
  ExamSubmissionReason,
  McqOptionKey,
} from "../../db/schema/types";
import { getEnv } from "../../lib/env";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { gradeObjectiveQuestion } from "../exam-engine/state-machine";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  classifyReliabilityPredicate,
  computeExamCttAnalysis,
  recalculateAttemptScoresWithEssays,
  SMALL_SAMPLE_WARNING_MESSAGE,
  type CttAnalysisOutput,
  type CttAttemptAnswerInput,
  type CttAttemptInput,
  type CttQuestionInput,
} from "./engine";
import type { GradeAttemptEssaysInput } from "./schemas";

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function assertSessionAnalysisAccess(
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
    "Anda tidak memiliki izin untuk mengakses hasil dan analisis sesi ujian ini.",
    403
  );
}

export type StudentResultKktpStatus = "TUNTAS" | "REMEDIAL" | "PENDING_ESSAY" | "NOT_SUBMITTED";

function resolveKktpStatus(params: {
  status: ExamAttemptStatus;
  finalScore100: number | null;
  kktpThreshold: number;
}): StudentResultKktpStatus {
  if (params.status !== "SUBMITTED") {
    return "NOT_SUBMITTED";
  }
  if (params.finalScore100 === null) {
    return "PENDING_ESSAY";
  }
  return round2(params.finalScore100) >= round2(params.kktpThreshold) ? "TUNTAS" : "REMEDIAL";
}

function extractSelectedMcqKey(payload: unknown): McqOptionKey | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const candidate = (payload as { selected_key?: unknown }).selected_key;
  if (
    candidate === "A" ||
    candidate === "B" ||
    candidate === "C" ||
    candidate === "D" ||
    candidate === "E"
  ) {
    return candidate;
  }
  return null;
}

async function loadSessionWithMeta(tx: LokaAjarDbTransaction, tenantId: string, sessionId: string) {
  const [row] = await tx
    .select({
      session: examSessions,
      classroom_name: classrooms.name,
      subject_name: subjects.name,
    })
    .from(examSessions)
    .innerJoin(classrooms, eq(classrooms.id, examSessions.classroom_id))
    .innerJoin(subjects, eq(subjects.id, examSessions.subject_id))
    .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, tenantId)))
    .limit(1);

  if (!row) {
    throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
  }
  return row;
}

/**
 * `GET /api/v1/exam-sessions/:id/results` (`FR-014`, `API_CONTRACTS.md` §2.7).
 */
export async function getExamSessionResults(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { session, classroom_name, subject_name } = await loadSessionWithMeta(
      tx,
      context.tenantId,
      sessionId
    );
    assertSessionAnalysisAccess(session, context);

    const sessionQuestions = await tx
      .select({
        id: examSessionQuestions.id,
        weight: examSessionQuestions.weight,
      })
      .from(examSessionQuestions)
      .where(
        and(
          eq(examSessionQuestions.exam_session_id, sessionId),
          eq(examSessionQuestions.tenant_id, context.tenantId)
        )
      );

    const totalWeight = round2(sessionQuestions.reduce((acc, q) => acc + Number(q.weight), 0));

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
          eq(students.classroom_id, session.classroom_id),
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

    const attemptByStudentId = new Map(attemptRows.map((r) => [r.attempt.student_id, r]));
    const kktpThreshold = Number(session.kktp_threshold);

    const seenStudentIds = new Set<string>();
    const results: Array<{
      student_id: string;
      full_name: string;
      student_number: string | null;
      attempt_id: string | null;
      status: ExamAttemptStatus;
      submitted_at: string | null;
      submission_reason: ExamSubmissionReason | null;
      auto_score: number | null;
      manual_essay_score: number | null;
      final_score_100: number | null;
      essay_review_status: EssayReviewStatus;
      kktp_status: StudentResultKktpStatus;
      strike_count: number;
      total_away_seconds: number;
    }> = [];

    let submittedCount = 0;
    let absentCount = 0;
    let inProgressCount = 0;
    let lockedCount = 0;
    let notStartedCount = 0;
    let pendingEssayCount = 0;
    let tuntasCount = 0;
    let remedialCount = 0;
    const scoredValues: number[] = [];

    const pushRow = (
      studentId: string,
      fullName: string,
      studentNumber: string | null,
      attempt: typeof examAttempts.$inferSelect | null
    ) => {
      seenStudentIds.add(studentId);
      const status: ExamAttemptStatus = attempt?.status ?? "NOT_STARTED";
      const autoScore =
        attempt?.auto_score !== null && attempt?.auto_score !== undefined
          ? Number(attempt.auto_score)
          : null;
      const manualEssayScore =
        attempt?.manual_essay_score !== null && attempt?.manual_essay_score !== undefined
          ? Number(attempt.manual_essay_score)
          : null;
      const finalScore100 =
        attempt?.final_score_100 !== null && attempt?.final_score_100 !== undefined
          ? Number(attempt.final_score_100)
          : null;
      const essayReviewStatus: EssayReviewStatus = attempt?.essay_review_status ?? "NOT_REQUIRED";
      const kktpStatus = resolveKktpStatus({
        status,
        finalScore100,
        kktpThreshold,
      });

      if (status === "SUBMITTED") {
        submittedCount += 1;
        if (essayReviewStatus === "PENDING") {
          pendingEssayCount += 1;
        }
        if (finalScore100 !== null) {
          scoredValues.push(finalScore100);
          if (kktpStatus === "TUNTAS") tuntasCount += 1;
          else if (kktpStatus === "REMEDIAL") remedialCount += 1;
        }
      } else if (status === "ABSENT") {
        absentCount += 1;
      } else if (status === "IN_PROGRESS") {
        inProgressCount += 1;
      } else if (status === "LOCKED") {
        lockedCount += 1;
      } else {
        notStartedCount += 1;
      }

      results.push({
        student_id: studentId,
        full_name: fullName,
        student_number: studentNumber,
        attempt_id: attempt?.id ?? null,
        status,
        submitted_at: attempt?.submitted_at?.toISOString() ?? null,
        submission_reason: attempt?.submission_reason ?? null,
        auto_score: autoScore,
        manual_essay_score: manualEssayScore,
        final_score_100: finalScore100,
        essay_review_status: essayReviewStatus,
        kktp_status: kktpStatus,
        strike_count: attempt?.strike_count ?? 0,
        total_away_seconds: attempt?.total_away_seconds ?? 0,
      });
    };

    for (const student of rosterStudents) {
      const entry = attemptByStudentId.get(student.id);
      pushRow(student.id, student.full_name, student.student_number, entry?.attempt ?? null);
    }

    for (const entry of attemptRows) {
      if (!seenStudentIds.has(entry.attempt.student_id)) {
        pushRow(entry.attempt.student_id, entry.full_name, entry.student_number, entry.attempt);
      }
    }

    const scoredCount = scoredValues.length;
    const meanScore =
      scoredCount > 0 ? round2(scoredValues.reduce((a, b) => a + b, 0) / scoredCount) : null;
    const highestScore = scoredCount > 0 ? round2(Math.max(...scoredValues)) : null;
    const lowestScore = scoredCount > 0 ? round2(Math.min(...scoredValues)) : null;
    const passRatePct = scoredCount > 0 ? round2((tuntasCount / scoredCount) * 100) : null;

    return {
      exam_session: {
        id: session.id,
        title: session.title,
        room_label: session.room_label,
        classroom_id: session.classroom_id,
        classroom_name,
        subject_id: session.subject_id,
        subject_name,
        kktp_threshold: kktpThreshold,
        status: session.status,
        total_weight: totalWeight,
        question_count: sessionQuestions.length,
      },
      summary: {
        total_students: results.length,
        submitted_count: submittedCount,
        absent_count: absentCount,
        in_progress_count: inProgressCount,
        locked_count: lockedCount,
        not_started_count: notStartedCount,
        pending_essay_count: pendingEssayCount,
        scored_count: scoredCount,
        tuntas_count: tuntasCount,
        remedial_count: remedialCount,
        mean_score: meanScore,
        highest_score: highestScore,
        lowest_score: lowestScore,
        pass_rate_pct: passRatePct,
      },
      results,
    };
  });
}

/**
 * `GET /api/v1/exam-sessions/:id/attempts/:attemptId/essays` (`FR-014`, `API_CONTRACTS.md` §2.7).
 */
export async function getAttemptEssaysForGrading(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { session } = await loadSessionWithMeta(tx, context.tenantId, sessionId);
    assertSessionAnalysisAccess(session, context);

    const [attemptRow] = await tx
      .select({
        attempt: examAttempts,
        student_name: students.full_name,
        student_number: students.student_number,
      })
      .from(examAttempts)
      .innerJoin(students, eq(students.id, examAttempts.student_id))
      .where(
        and(
          eq(examAttempts.id, attemptId),
          eq(examAttempts.exam_session_id, sessionId),
          eq(examAttempts.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (!attemptRow) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Data percobaan ujian peserta tidak ditemukan.",
        404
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

    const essayQuestions = sessionQuestions.filter(
      (q) => q.question_snapshot_json.question_type === "ESSAY"
    );

    const answerRows =
      essayQuestions.length > 0
        ? await tx
            .select()
            .from(examAnswers)
            .where(
              and(
                eq(examAnswers.attempt_id, attemptId),
                eq(examAnswers.tenant_id, context.tenantId),
                inArray(
                  examAnswers.session_question_id,
                  essayQuestions.map((q) => q.id)
                )
              )
            )
        : [];

    const answerByQuestionId = new Map(answerRows.map((a) => [a.session_question_id, a]));
    const { attempt } = attemptRow;

    const essays = essayQuestions.map((q) => {
      const ans = answerByQuestionId.get(q.id);
      const snapshot = q.question_snapshot_json;
      const sampleAnswer =
        snapshot.answer_key_json.type === "ESSAY"
          ? (snapshot.answer_key_json.sample_answer ?? null)
          : null;
      const studentAnswerText = ans && "text" in ans.answer_payload ? ans.answer_payload.text : "";

      return {
        session_question_id: q.id,
        order_index: q.order_index,
        topic_tag: snapshot.topic_tag,
        stem_html: snapshot.stem_html,
        weight: Number(q.weight),
        max_words:
          snapshot.options_json.type === "ESSAY" ? (snapshot.options_json.max_words ?? null) : null,
        rubric_text: snapshot.rubric_text,
        sample_answer: sampleAnswer,
        student_answer_text: studentAnswerText,
        score_awarded:
          ans?.score_awarded !== null && ans?.score_awarded !== undefined
            ? Number(ans.score_awarded)
            : null,
        is_answered: Boolean(ans && studentAnswerText.trim().length > 0),
      };
    });

    return {
      exam_session_id: session.id,
      kktp_threshold: Number(session.kktp_threshold),
      attempt: {
        attempt_id: attempt.id,
        student_id: attempt.student_id,
        student_name: attemptRow.student_name,
        student_number: attemptRow.student_number,
        status: attempt.status,
        submitted_at: attempt.submitted_at?.toISOString() ?? null,
        auto_score: attempt.auto_score !== null ? Number(attempt.auto_score) : null,
        manual_essay_score:
          attempt.manual_essay_score !== null ? Number(attempt.manual_essay_score) : null,
        final_score_100: attempt.final_score_100 !== null ? Number(attempt.final_score_100) : null,
        essay_review_status: attempt.essay_review_status,
      },
      essays,
    };
  });
}

/**
 * Computes and upserts `exam_item_analyses` deterministically inside the caller's transaction.
 */
async function computeAndPersistSessionCttAnalysisTx(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    session: typeof examSessions.$inferSelect;
  }
): Promise<{
  analysisRow: typeof examItemAnalyses.$inferSelect;
  computed: CttAnalysisOutput;
}> {
  const { tenantId, session } = params;

  const sessionQuestions = await tx
    .select()
    .from(examSessionQuestions)
    .where(
      and(
        eq(examSessionQuestions.exam_session_id, session.id),
        eq(examSessionQuestions.tenant_id, tenantId)
      )
    )
    .orderBy(asc(examSessionQuestions.order_index));

  const submittedAttempts = await tx
    .select()
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.exam_session_id, session.id),
        eq(examAttempts.tenant_id, tenantId),
        eq(examAttempts.status, "SUBMITTED")
      )
    )
    .orderBy(asc(examAttempts.id));

  const attemptIds = submittedAttempts.map((a) => a.id);
  const allAnswers =
    attemptIds.length > 0
      ? await tx
          .select()
          .from(examAnswers)
          .where(
            and(eq(examAnswers.tenant_id, tenantId), inArray(examAnswers.attempt_id, attemptIds))
          )
      : [];

  const answersByAttemptId = new Map<string, Map<string, CttAttemptAnswerInput>>();
  for (const ans of allAnswers) {
    let map = answersByAttemptId.get(ans.attempt_id);
    if (!map) {
      map = new Map();
      answersByAttemptId.set(ans.attempt_id, map);
    }
    map.set(ans.session_question_id, {
      session_question_id: ans.session_question_id,
      score_awarded:
        ans.score_awarded !== null && ans.score_awarded !== undefined
          ? Number(ans.score_awarded)
          : null,
      is_correct: ans.is_correct,
      selected_mcq_key: extractSelectedMcqKey(ans.answer_payload),
    });
  }

  const cttQuestions: CttQuestionInput[] = sessionQuestions.map((q) => {
    const snap = q.question_snapshot_json;
    return {
      session_question_id: q.id,
      source_question_id: q.source_question_id,
      order_index: q.order_index,
      question_type: snap.question_type,
      topic_tag: snap.topic_tag,
      weight: Number(q.weight),
      mcq_options:
        snap.question_type === "MCQ" && snap.options_json.type === "MCQ"
          ? snap.options_json.options.map((o) => o.key)
          : undefined,
      mcq_correct_key:
        snap.question_type === "MCQ" && snap.answer_key_json.type === "MCQ"
          ? snap.answer_key_json.correct_key
          : undefined,
    };
  });

  const cttAttempts: CttAttemptInput[] = submittedAttempts.map((a) => ({
    attempt_id: a.id,
    student_id: a.student_id,
    final_score_100:
      a.final_score_100 !== null && a.final_score_100 !== undefined
        ? Number(a.final_score_100)
        : null,
    essay_review_status: a.essay_review_status,
    auto_score: a.auto_score !== null && a.auto_score !== undefined ? Number(a.auto_score) : 0,
    manual_essay_score:
      a.manual_essay_score !== null && a.manual_essay_score !== undefined
        ? Number(a.manual_essay_score)
        : null,
    answers_by_question_id: answersByAttemptId.get(a.id) ?? new Map(),
  }));

  const computed = computeExamCttAnalysis({
    kktp_threshold: Number(session.kktp_threshold),
    questions: cttQuestions,
    submitted_attempts: cttAttempts,
  });

  const clampedDbReliability = Math.max(-9.9999, Math.min(1, computed.reliability_coeff));
  const now = new Date();

  const [upserted] = await tx
    .insert(examItemAnalyses)
    .values({
      id: generateUuidV7(),
      tenant_id: tenantId,
      exam_session_id: session.id,
      sample_size_n: computed.sample_size_n,
      small_sample_warning: computed.small_sample_warning,
      mean_score: computed.mean_score !== null ? computed.mean_score.toFixed(2) : null,
      highest_score: computed.highest_score !== null ? computed.highest_score.toFixed(2) : null,
      lowest_score: computed.lowest_score !== null ? computed.lowest_score.toFixed(2) : null,
      pass_rate_pct: computed.pass_rate_pct !== null ? computed.pass_rate_pct.toFixed(2) : null,
      reliability_coeff: clampedDbReliability.toFixed(4),
      reliability_method: computed.reliability_method,
      items_metrics_json: computed.items_metrics,
      topic_mastery_json: computed.topic_mastery,
      computed_at: now,
      created_at: now,
      updated_at: now,
    })
    .onConflictDoUpdate({
      target: [examItemAnalyses.exam_session_id],
      set: {
        sample_size_n: sql`excluded.sample_size_n`,
        small_sample_warning: sql`excluded.small_sample_warning`,
        mean_score: sql`excluded.mean_score`,
        highest_score: sql`excluded.highest_score`,
        lowest_score: sql`excluded.lowest_score`,
        pass_rate_pct: sql`excluded.pass_rate_pct`,
        reliability_coeff: sql`excluded.reliability_coeff`,
        reliability_method: sql`excluded.reliability_method`,
        items_metrics_json: sql`excluded.items_metrics_json`,
        topic_mastery_json: sql`excluded.topic_mastery_json`,
        computed_at: sql`excluded.computed_at`,
        updated_at: sql`excluded.updated_at`,
      },
    })
    .returning();

  if (!upserted) {
    throw new IdentityTenantError("INTERNAL_ERROR", "Gagal menyimpan hasil analisis CTT.", 500);
  }

  return { analysisRow: upserted, computed };
}

async function formatHydratedAnalysisResponse(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    session: typeof examSessions.$inferSelect;
    classroomName: string;
    subjectName: string;
    analysisRow: typeof examItemAnalyses.$inferSelect;
  }
) {
  const { tenantId, session, classroomName, subjectName, analysisRow } = params;
  const topicMastery = analysisRow.topic_mastery_json;

  const allStudentIds = Array.from(
    new Set([
      ...topicMastery.tuntas_students.map((s) => s.student_id),
      ...topicMastery.remedial_students.map((s) => s.student_id),
      ...topicMastery.pending_essay_students.map((s) => s.student_id),
    ])
  );

  const studentRows =
    allStudentIds.length > 0
      ? await tx
          .select({
            id: students.id,
            full_name: students.full_name,
            student_number: students.student_number,
          })
          .from(students)
          .where(and(eq(students.tenant_id, tenantId), inArray(students.id, allStudentIds)))
      : [];

  const studentById = new Map(studentRows.map((s) => [s.id, s]));
  const hydrateStudent = (studentId: string) => {
    const info = studentById.get(studentId);
    return {
      full_name: info?.full_name ?? "Siswa",
      student_number: info?.student_number ?? null,
    };
  };

  const reliabilityCoeff =
    analysisRow.reliability_coeff !== null ? Number(analysisRow.reliability_coeff) : 0;

  return {
    exam_session: {
      id: session.id,
      title: session.title,
      room_label: session.room_label,
      classroom_id: session.classroom_id,
      classroom_name: classroomName,
      subject_id: session.subject_id,
      subject_name: subjectName,
      kktp_threshold: Number(session.kktp_threshold),
    },
    analysis: {
      id: analysisRow.id,
      exam_session_id: analysisRow.exam_session_id,
      sample_size_n: analysisRow.sample_size_n,
      small_sample_warning: analysisRow.small_sample_warning,
      small_sample_warning_message: analysisRow.small_sample_warning
        ? SMALL_SAMPLE_WARNING_MESSAGE
        : null,
      mean_score: analysisRow.mean_score !== null ? Number(analysisRow.mean_score) : null,
      highest_score: analysisRow.highest_score !== null ? Number(analysisRow.highest_score) : null,
      lowest_score: analysisRow.lowest_score !== null ? Number(analysisRow.lowest_score) : null,
      pass_rate_pct: analysisRow.pass_rate_pct !== null ? Number(analysisRow.pass_rate_pct) : null,
      reliability_coeff: reliabilityCoeff,
      reliability_method: analysisRow.reliability_method,
      reliability_predicate: classifyReliabilityPredicate(reliabilityCoeff),
      items_metrics: analysisRow.items_metrics_json,
      topic_mastery: {
        kktp_threshold: topicMastery.kktp_threshold,
        topics: topicMastery.topics,
        tuntas_students: topicMastery.tuntas_students.map((item) => ({
          ...item,
          ...hydrateStudent(item.student_id),
        })),
        remedial_students: topicMastery.remedial_students.map((item) => ({
          ...item,
          ...hydrateStudent(item.student_id),
        })),
        pending_essay_students: topicMastery.pending_essay_students.map((item) => ({
          ...item,
          ...hydrateStudent(item.student_id),
        })),
      },
      computed_at: analysisRow.computed_at.toISOString(),
    },
  };
}

/**
 * `PATCH /api/v1/exam-sessions/:id/attempts/:attemptId/essays` (`FR-014`).
 * Deterministically updates manual essay scores, recalculates `final_score_100` & KKTP status,
 * and triggers deterministic CTT analysis recalculation (`0` AI calls).
 */
export async function gradeAttemptEssays(
  context: VerifiedStaffContext,
  sessionId: string,
  attemptId: string,
  input: GradeAttemptEssaysInput
) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");
  assertUuidParam(attemptId, "attemptId", "ID percobaan ujian");

  const responseKeySecret = getEnv().EXAM_JWT_SECRET;

  return withTenantContext(context.tenantId, async (tx) => {
    const { session, classroom_name, subject_name } = await loadSessionWithMeta(
      tx,
      context.tenantId,
      sessionId
    );
    assertSessionAnalysisAccess(session, context);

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
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Data percobaan ujian peserta tidak ditemukan.",
        404
      );
    }

    if (attempt.status !== "SUBMITTED") {
      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Jawaban esai hanya dapat dinilai setelah peserta mengumpulkan ujian.",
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

    const questionById = new Map(sessionQuestions.map((q) => [q.id, q]));

    for (let idx = 0; idx < input.scores.length; idx += 1) {
      const item = input.scores[idx]!;
      const question = questionById.get(item.session_question_id);
      if (!question) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Butir soal tidak terdaftar pada sesi ujian ini.",
          400,
          [{ field: `scores.${idx}.session_question_id`, issue: "Butir soal tidak ditemukan" }]
        );
      }
      if (question.question_snapshot_json.question_type !== "ESSAY") {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Penilaian manual hanya berlaku untuk soal bertipe Esai.",
          400,
          [{ field: `scores.${idx}.session_question_id`, issue: "Bukan soal tipe ESSAY" }]
        );
      }
      const maxWeight = Number(question.weight);
      if (item.score_awarded > maxWeight) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          `Skor esai tidak boleh melebihi bobot soal (${maxWeight}).`,
          400,
          [{ field: `scores.${idx}.score_awarded`, issue: `Maksimal ${maxWeight}` }]
        );
      }
    }

    const existingAnswers = await tx
      .select()
      .from(examAnswers)
      .where(
        and(eq(examAnswers.attempt_id, attempt.id), eq(examAnswers.tenant_id, context.tenantId))
      );
    const answerByQuestionId = new Map(existingAnswers.map((a) => [a.session_question_id, a]));
    const now = new Date();

    // Upsert essay scores
    for (const item of input.scores) {
      const roundedScore = round2(item.score_awarded);
      const existingAns = answerByQuestionId.get(item.session_question_id);

      if (existingAns) {
        const [updatedAns] = await tx
          .update(examAnswers)
          .set({
            is_correct: null,
            score_awarded: roundedScore.toFixed(2),
            updated_at: now,
          })
          .where(
            and(eq(examAnswers.id, existingAns.id), eq(examAnswers.tenant_id, context.tenantId))
          )
          .returning();
        if (updatedAns) {
          answerByQuestionId.set(item.session_question_id, updatedAns);
        }
      } else {
        const [insertedAns] = await tx
          .insert(examAnswers)
          .values({
            id: generateUuidV7(),
            tenant_id: context.tenantId,
            attempt_id: attempt.id,
            session_question_id: item.session_question_id,
            client_seq: 0,
            answer_payload: { text: "" },
            is_flagged_unsure: false,
            is_correct: null,
            score_awarded: roundedScore.toFixed(2),
            synced_at: now,
            created_at: now,
            updated_at: now,
          })
          .returning();
        if (insertedAns) {
          answerByQuestionId.set(item.session_question_id, insertedAns);
        }
      }
    }

    // Re-verify objective auto_score deterministically + collect all essay scores
    let autoScore = 0;
    const essayScoresByQuestionId = new Map<string, number | null>();

    for (const q of sessionQuestions) {
      const qType = q.question_snapshot_json.question_type;
      const weight = Number(q.weight);
      const ans = answerByQuestionId.get(q.id);

      if (qType === "ESSAY") {
        const scoreVal =
          ans?.score_awarded !== null && ans?.score_awarded !== undefined
            ? Number(ans.score_awarded)
            : null;
        essayScoresByQuestionId.set(q.id, scoreVal);
      } else {
        if (ans && ans.score_awarded !== null && ans.score_awarded !== undefined) {
          autoScore += Number(ans.score_awarded);
        } else {
          const graded = gradeObjectiveQuestion({
            snapshot: q.question_snapshot_json,
            weight,
            answerPayload: ans?.answer_payload ?? null,
            questionOrderSeed: attempt.question_order_seed,
            sessionQuestionId: q.id,
            responseKeySecret,
          });
          autoScore += graded.scoreAwarded ?? 0;
          if (ans) {
            await tx
              .update(examAnswers)
              .set({
                is_correct: graded.isCorrect,
                score_awarded: graded.scoreAwarded !== null ? graded.scoreAwarded.toFixed(2) : null,
                updated_at: now,
              })
              .where(and(eq(examAnswers.id, ans.id), eq(examAnswers.tenant_id, context.tenantId)));
          }
        }
      }
    }

    const recalculated = recalculateAttemptScoresWithEssays({
      questions: sessionQuestions.map((q) => ({
        id: q.id,
        question_type: q.question_snapshot_json.question_type,
        weight: Number(q.weight),
      })),
      autoScore,
      essayScoresByQuestionId,
    });

    const [updatedAttempt] = await tx
      .update(examAttempts)
      .set({
        auto_score: recalculated.autoScore.toFixed(2),
        manual_essay_score: recalculated.manualEssayScore.toFixed(2),
        final_score_100:
          recalculated.finalScore100 !== null ? recalculated.finalScore100.toFixed(2) : null,
        essay_review_status: recalculated.essayReviewStatus,
        updated_at: now,
      })
      .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.tenant_id, context.tenantId)))
      .returning();

    const { analysisRow } = await computeAndPersistSessionCttAnalysisTx(tx, {
      tenantId: context.tenantId,
      session,
    });

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      actor_user_id: context.userId,
      action: "ESSAY_GRADED",
      target_entity: "exam_attempts",
      target_id: attempt.id,
      metadata: {
        exam_session_id: session.id,
        graded_items_count: input.scores.length,
        essay_review_status: recalculated.essayReviewStatus,
        final_score_100: recalculated.finalScore100,
      },
    });

    const kktpThreshold = Number(session.kktp_threshold);
    const kktpStatus = resolveKktpStatus({
      status: updatedAttempt?.status ?? attempt.status,
      finalScore100: recalculated.finalScore100,
      kktpThreshold,
    });

    const hydratedAnalysis = await formatHydratedAnalysisResponse(tx, {
      tenantId: context.tenantId,
      session,
      classroomName: classroom_name,
      subjectName: subject_name,
      analysisRow,
    });

    return {
      attempt: {
        attempt_id: attempt.id,
        student_id: attempt.student_id,
        auto_score: recalculated.autoScore,
        manual_essay_score: recalculated.manualEssayScore,
        final_score_100: recalculated.finalScore100,
        essay_review_status: recalculated.essayReviewStatus,
        scored_essay_count: recalculated.scoredEssayCount,
        total_essay_count: recalculated.totalEssayCount,
        kktp_status: kktpStatus,
      },
      analysis: hydratedAnalysis.analysis,
    };
  });
}

/**
 * `GET /api/v1/exam-sessions/:id/analysis` (`FR-014`, `API_CONTRACTS.md` §2.7).
 * Returns persisted CTT & KKTP analysis, computing or refreshing deterministically if missing or stale.
 */
export async function getExamSessionAnalysis(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { session, classroom_name, subject_name } = await loadSessionWithMeta(
      tx,
      context.tenantId,
      sessionId
    );
    assertSessionAnalysisAccess(session, context);

    const [existing] = await tx
      .select()
      .from(examItemAnalyses)
      .where(
        and(
          eq(examItemAnalyses.exam_session_id, sessionId),
          eq(examItemAnalyses.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    const [submittedMeta] = await tx
      .select({
        count: sql<number>`count(*)::int`,
        latest_updated_at: max(examAttempts.updated_at),
      })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.exam_session_id, sessionId),
          eq(examAttempts.tenant_id, context.tenantId),
          eq(examAttempts.status, "SUBMITTED")
        )
      );

    const submittedCount = submittedMeta?.count ?? 0;
    const latestSubmittedAt = submittedMeta?.latest_updated_at
      ? new Date(submittedMeta.latest_updated_at)
      : null;

    const needsRecompute =
      !existing ||
      existing.sample_size_n !== submittedCount ||
      (latestSubmittedAt !== null &&
        latestSubmittedAt.getTime() > existing.computed_at.getTime()) ||
      session.updated_at.getTime() > existing.computed_at.getTime();

    let targetRow = existing;
    if (needsRecompute) {
      const result = await computeAndPersistSessionCttAnalysisTx(tx, {
        tenantId: context.tenantId,
        session,
      });
      targetRow = result.analysisRow;
    }

    return formatHydratedAnalysisResponse(tx, {
      tenantId: context.tenantId,
      session,
      classroomName: classroom_name,
      subjectName: subject_name,
      analysisRow: targetRow!,
    });
  });
}

/**
 * `POST /api/v1/exam-sessions/:id/analysis` (`FR-014`).
 * Forces deterministic recomputation & persistence of `exam_item_analyses`.
 */
export async function computeExamSessionAnalysis(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi ujian");

  return withTenantContext(context.tenantId, async (tx) => {
    const { session, classroom_name, subject_name } = await loadSessionWithMeta(
      tx,
      context.tenantId,
      sessionId
    );
    assertSessionAnalysisAccess(session, context);

    const { analysisRow } = await computeAndPersistSessionCttAnalysisTx(tx, {
      tenantId: context.tenantId,
      session,
    });

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      actor_user_id: context.userId,
      action: "EXAM_ANALYSIS_COMPUTED",
      target_entity: "exam_item_analyses",
      target_id: analysisRow.id,
      metadata: {
        exam_session_id: session.id,
        sample_size_n: analysisRow.sample_size_n,
        reliability_method: analysisRow.reliability_method,
      },
    });

    return formatHydratedAnalysisResponse(tx, {
      tenantId: context.tenantId,
      session,
      classroomName: classroom_name,
      subjectName: subject_name,
      analysisRow,
    });
  });
}
