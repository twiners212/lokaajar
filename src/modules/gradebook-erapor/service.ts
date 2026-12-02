import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  attendanceRecords,
  attendanceSessions,
  classrooms,
  examAttempts,
  examItemAnalyses,
  examSessions,
  gradebookColumns,
  gradebookEntries,
  students,
  subjects,
  tenantAuditLogs,
  tenants,
} from "../../db/schema";
import type { AttendanceStatus, GradebookCategory } from "../../db/schema/types";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  computeAttendanceSummary,
  computeStudentWeightedGrade,
  generateCompetencyDescription,
  round2,
  type GradebookKktpStatus,
  type StudentAttendanceSummary,
} from "./calculator";
import type {
  GradebookEntryUpsertItemInput,
  GradebookScopeQueryInput,
  ListAttendanceQueryInput,
  PullExamIntoColumnInput,
  PullExamToGradebookInput,
  UpdateAttendanceSessionInput,
  UpdateGradebookColumnInput,
  UpsertAttendanceSessionInput,
  CreateGradebookColumnInput,
} from "./schemas";

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
}

export interface GradebookColumnDto {
  id: string;
  classroom_id: string;
  subject_id: string;
  academic_year_id: string;
  semester: 1 | 2;
  category: GradebookCategory;
  title: string;
  weight: number;
  source_exam_session_id: string | null;
  created_at: string;
  updated_at: string;
}

function serializeColumn(row: typeof gradebookColumns.$inferSelect): GradebookColumnDto {
  return {
    id: row.id,
    classroom_id: row.classroom_id,
    subject_id: row.subject_id,
    academic_year_id: row.academic_year_id,
    semester: row.semester,
    category: row.category,
    title: row.title,
    weight: Number(row.weight),
    source_exam_session_id: row.source_exam_session_id,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

async function resolveGradebookScopeTx(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  scope: {
    classroom_id: string;
    subject_id: string;
    academic_year_id?: string;
    semester?: 1 | 2;
  }
) {
  const [classroom] = await tx
    .select()
    .from(classrooms)
    .where(and(eq(classrooms.id, scope.classroom_id), eq(classrooms.tenant_id, tenantId)))
    .limit(1);

  if (!classroom) {
    throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
  }

  const [subject] = await tx
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, scope.subject_id), eq(subjects.tenant_id, tenantId)))
    .limit(1);

  if (!subject) {
    throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
  }

  let academicYear: typeof academicYears.$inferSelect | undefined;
  if (scope.academic_year_id) {
    const [ay] = await tx
      .select()
      .from(academicYears)
      .where(
        and(eq(academicYears.id, scope.academic_year_id), eq(academicYears.tenant_id, tenantId))
      )
      .limit(1);
    if (!ay) {
      throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran tidak ditemukan.", 404);
    }
    academicYear = ay;
  } else {
    const [currentAy] = await tx
      .select()
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    if (currentAy) {
      academicYear = currentAy;
    } else {
      const [classroomAy] = await tx
        .select()
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, classroom.academic_year_id),
            eq(academicYears.tenant_id, tenantId)
          )
        )
        .limit(1);
      academicYear = classroomAy;
    }
  }

  if (!academicYear) {
    throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran aktif tidak ditemukan.", 404);
  }

  const semester: 1 | 2 = scope.semester ?? academicYear.active_semester;

  return {
    classroom,
    subject,
    academicYear,
    semester,
    kktpThreshold: Number(subject.default_kktp),
  };
}

export interface GradebookGridStudentRow {
  student_id: string;
  full_name: string;
  student_number: string | null;
  gender: "L" | "P" | null;
  entries_by_column_id: Record<
    string,
    { entry_id: string | null; score: number | null; notes: string | null }
  >;
  weighted_average: number | null;
  kktp_status: GradebookKktpStatus;
  competency_description: string;
  attendance_summary: StudentAttendanceSummary;
}

export interface GradebookGridResponse {
  school: {
    id: string;
    name: string;
    npsn: string | null;
    address: string | null;
    principal_name: string | null;
    principal_nip: string | null;
  };
  classroom: {
    id: string;
    name: string;
    grade_level: string;
    phase: string;
    academic_year_id: string;
  };
  subject: {
    id: string;
    code: string;
    name: string;
    default_kktp: number;
  };
  academic_year: {
    id: string;
    label: string;
    active_semester: 1 | 2;
    is_current: boolean;
  };
  semester: 1 | 2;
  kktp_threshold: number;
  columns: Array<GradebookColumnDto & { class_average: number | null }>;
  students: GradebookGridStudentRow[];
  summary: {
    total_students: number;
    tuntas_count: number;
    remedial_count: number;
    incomplete_count: number;
    class_average: number | null;
    pass_rate_pct: number | null;
  };
}

/**
 * `GET /api/v1/gradebook` (`FR-015`).
 * Computes deterministic weighted averages, KKTP statuses, Indonesian e-Rapor competency descriptions,
 * and attendance summaries inside `withTenantContext`.
 */
export async function getGradebookGrid(
  context: VerifiedStaffContext,
  query: GradebookScopeQueryInput
): Promise<GradebookGridResponse> {
  return withTenantContext(context.tenantId, async (tx) => {
    const [tenantRow] = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        npsn: tenants.npsn,
        address: tenants.address,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
      })
      .from(tenants)
      .where(eq(tenants.id, context.tenantId))
      .limit(1);

    const { classroom, subject, academicYear, semester, kktpThreshold } =
      await resolveGradebookScopeTx(tx, context.tenantId, query);

    const columnRows = await tx
      .select()
      .from(gradebookColumns)
      .where(
        and(
          eq(gradebookColumns.tenant_id, context.tenantId),
          eq(gradebookColumns.classroom_id, classroom.id),
          eq(gradebookColumns.subject_id, subject.id),
          eq(gradebookColumns.academic_year_id, academicYear.id),
          eq(gradebookColumns.semester, semester)
        )
      )
      .orderBy(asc(gradebookColumns.created_at), asc(gradebookColumns.id));

    const studentRows = await tx
      .select()
      .from(students)
      .where(
        and(
          eq(students.tenant_id, context.tenantId),
          eq(students.classroom_id, classroom.id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name), asc(students.id));

    const columnIds = columnRows.map((c) => c.id);
    const entryRows =
      columnIds.length > 0
        ? await tx
            .select()
            .from(gradebookEntries)
            .where(
              and(
                eq(gradebookEntries.tenant_id, context.tenantId),
                inArray(gradebookEntries.column_id, columnIds)
              )
            )
        : [];

    // Load linked CTT topic mastery for columns sourced from online exams (if available)
    const linkedSessionIds = Array.from(
      new Set(
        columnRows
          .map((c) => c.source_exam_session_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      )
    );

    const analysesRows =
      linkedSessionIds.length > 0
        ? await tx
            .select({
              exam_session_id: examItemAnalyses.exam_session_id,
              topic_mastery_json: examItemAnalyses.topic_mastery_json,
            })
            .from(examItemAnalyses)
            .where(
              and(
                eq(examItemAnalyses.tenant_id, context.tenantId),
                inArray(examItemAnalyses.exam_session_id, linkedSessionIds)
              )
            )
        : [];

    const masteredTopicsByStudent = new Map<string, Set<string>>();
    const unmasteredTopicsByStudent = new Map<string, Set<string>>();
    for (const analysisRow of analysesRows) {
      const tm = analysisRow.topic_mastery_json;
      for (const rec of [...tm.tuntas_students, ...tm.remedial_students]) {
        if (rec.mastered_topics.length > 0) {
          let set = masteredTopicsByStudent.get(rec.student_id);
          if (!set) {
            set = new Set();
            masteredTopicsByStudent.set(rec.student_id, set);
          }
          for (const t of rec.mastered_topics) set.add(t);
        }
        if (rec.unmastered_topics.length > 0) {
          let set = unmasteredTopicsByStudent.get(rec.student_id);
          if (!set) {
            set = new Set();
            unmasteredTopicsByStudent.set(rec.student_id, set);
          }
          for (const t of rec.unmastered_topics) set.add(t);
        }
      }
    }

    // Load attendance records for this classroom (matching subject OR general homeroom attendance)
    const attSessionRows = await tx
      .select({ id: attendanceSessions.id })
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.tenant_id, context.tenantId),
          eq(attendanceSessions.classroom_id, classroom.id),
          or(eq(attendanceSessions.subject_id, subject.id), isNull(attendanceSessions.subject_id))
        )
      );

    const attSessionIds = attSessionRows.map((s) => s.id);
    const attRecordRows =
      attSessionIds.length > 0
        ? await tx
            .select({
              student_id: attendanceRecords.student_id,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.tenant_id, context.tenantId),
                inArray(attendanceRecords.attendance_session_id, attSessionIds)
              )
            )
        : [];

    const attStatusesByStudent = new Map<string, AttendanceStatus[]>();
    for (const rec of attRecordRows) {
      const list = attStatusesByStudent.get(rec.student_id) ?? [];
      list.push(rec.status);
      attStatusesByStudent.set(rec.student_id, list);
    }

    const entryMap = new Map<string, typeof gradebookEntries.$inferSelect>();
    const columnScoresAccum = new Map<string, number[]>();
    for (const entry of entryRows) {
      entryMap.set(`${entry.student_id}:${entry.column_id}`, entry);
      if (entry.score !== null && entry.score !== undefined) {
        const list = columnScoresAccum.get(entry.column_id) ?? [];
        list.push(Number(entry.score));
        columnScoresAccum.set(entry.column_id, list);
      }
    }

    const columnsWithAvg = columnRows.map((col) => {
      const serialized = serializeColumn(col);
      const scores = columnScoresAccum.get(col.id) ?? [];
      const classAverage =
        scores.length > 0 ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
      return {
        ...serialized,
        class_average: classAverage,
      };
    });

    const weightedColumnInputs = columnsWithAvg.map((c) => ({ id: c.id, weight: c.weight }));

    let tuntasCount = 0;
    let remedialCount = 0;
    let incompleteCount = 0;
    const allWeightedAverages: number[] = [];

    const gridStudents: GradebookGridStudentRow[] = studentRows.map((student) => {
      const entriesByColumnId: GradebookGridStudentRow["entries_by_column_id"] = {};
      const scoresByColumnId = new Map<string, number | null>();

      for (const col of columnsWithAvg) {
        const entry = entryMap.get(`${student.id}:${col.id}`);
        const numericScore =
          entry?.score !== null && entry?.score !== undefined ? Number(entry.score) : null;
        entriesByColumnId[col.id] = {
          entry_id: entry?.id ?? null,
          score: numericScore,
          notes: entry?.notes ?? null,
        };
        scoresByColumnId.set(col.id, numericScore);
      }

      const computed = computeStudentWeightedGrade({
        columns: weightedColumnInputs,
        scoresByColumnId,
        kktpThreshold,
      });

      if (computed.kktp_status === "TUNTAS") tuntasCount += 1;
      else if (computed.kktp_status === "REMEDIAL") remedialCount += 1;
      else incompleteCount += 1;

      if (computed.weighted_average !== null) {
        allWeightedAverages.push(computed.weighted_average);
      }

      const masteredTopics = Array.from(masteredTopicsByStudent.get(student.id) ?? []);
      const unmasteredTopics = Array.from(unmasteredTopicsByStudent.get(student.id) ?? []);

      const competencyDescription = generateCompetencyDescription({
        subjectName: subject.name,
        finalScore: computed.weighted_average,
        kktpThreshold,
        kktpStatus: computed.kktp_status,
        masteredTopics,
        unmasteredTopics,
      });

      const attendanceSummary = computeAttendanceSummary(
        attStatusesByStudent.get(student.id) ?? []
      );

      return {
        student_id: student.id,
        full_name: student.full_name,
        student_number: student.student_number,
        gender: student.gender,
        entries_by_column_id: entriesByColumnId,
        weighted_average: computed.weighted_average,
        kktp_status: computed.kktp_status,
        competency_description: competencyDescription,
        attendance_summary: attendanceSummary,
      };
    });

    const classAverage =
      allWeightedAverages.length > 0
        ? round2(allWeightedAverages.reduce((a, b) => a + b, 0) / allWeightedAverages.length)
        : null;
    const completedCount = tuntasCount + remedialCount;
    const passRatePct = completedCount > 0 ? round2((tuntasCount / completedCount) * 100) : null;

    return {
      school: {
        id: tenantRow?.id ?? context.tenantId,
        name: tenantRow?.name ?? "Satuan Pendidikan",
        npsn: tenantRow?.npsn ?? null,
        address: tenantRow?.address ?? null,
        principal_name: tenantRow?.principal_name ?? null,
        principal_nip: tenantRow?.principal_nip ?? null,
      },
      classroom: {
        id: classroom.id,
        name: classroom.name,
        grade_level: classroom.grade_level,
        phase: classroom.phase,
        academic_year_id: classroom.academic_year_id,
      },
      subject: {
        id: subject.id,
        code: subject.code,
        name: subject.name,
        default_kktp: kktpThreshold,
      },
      academic_year: {
        id: academicYear.id,
        label: academicYear.label,
        active_semester: academicYear.active_semester,
        is_current: academicYear.is_current,
      },
      semester,
      kktp_threshold: kktpThreshold,
      columns: columnsWithAvg,
      students: gridStudents,
      summary: {
        total_students: gridStudents.length,
        tuntas_count: tuntasCount,
        remedial_count: remedialCount,
        incomplete_count: incompleteCount,
        class_average: classAverage,
        pass_rate_pct: passRatePct,
      },
    };
  });
}

export async function listGradebookColumns(
  context: VerifiedStaffContext,
  query: GradebookScopeQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const { classroom, subject, academicYear, semester } = await resolveGradebookScopeTx(
      tx,
      context.tenantId,
      query
    );

    const rows = await tx
      .select()
      .from(gradebookColumns)
      .where(
        and(
          eq(gradebookColumns.tenant_id, context.tenantId),
          eq(gradebookColumns.classroom_id, classroom.id),
          eq(gradebookColumns.subject_id, subject.id),
          eq(gradebookColumns.academic_year_id, academicYear.id),
          eq(gradebookColumns.semester, semester)
        )
      )
      .orderBy(asc(gradebookColumns.created_at), asc(gradebookColumns.id));

    return {
      classroom_id: classroom.id,
      subject_id: subject.id,
      academic_year_id: academicYear.id,
      semester,
      columns: rows.map(serializeColumn),
    };
  });
}

export async function createGradebookColumn(
  context: VerifiedStaffContext,
  input: CreateGradebookColumnInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const { classroom, subject, academicYear, semester } = await resolveGradebookScopeTx(
      tx,
      context.tenantId,
      input
    );

    const now = new Date();
    const [inserted] = await tx
      .insert(gradebookColumns)
      .values({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        classroom_id: classroom.id,
        subject_id: subject.id,
        academic_year_id: academicYear.id,
        semester,
        category: input.category,
        title: input.title,
        weight: input.weight.toFixed(2),
        source_exam_session_id: null,
        created_at: now,
        updated_at: now,
      })
      .returning();

    if (!inserted) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat kolom buku nilai.", 500);
    }

    return { column: serializeColumn(inserted) };
  });
}

export async function updateGradebookColumn(
  context: VerifiedStaffContext,
  colId: string,
  input: UpdateGradebookColumnInput
) {
  assertUuidParam(colId, "colId", "ID kolom penilaian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(gradebookColumns)
      .where(and(eq(gradebookColumns.id, colId), eq(gradebookColumns.tenant_id, context.tenantId)))
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Kolom penilaian tidak ditemukan.", 404);
    }

    const [updated] = await tx
      .update(gradebookColumns)
      .set({
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.weight !== undefined ? { weight: input.weight.toFixed(2) } : {}),
        updated_at: new Date(),
      })
      .where(and(eq(gradebookColumns.id, colId), eq(gradebookColumns.tenant_id, context.tenantId)))
      .returning();

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Kolom penilaian tidak ditemukan.", 404);
    }

    return { column: serializeColumn(updated) };
  });
}

export async function deleteGradebookColumn(context: VerifiedStaffContext, colId: string) {
  assertUuidParam(colId, "colId", "ID kolom penilaian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [deleted] = await tx
      .delete(gradebookColumns)
      .where(and(eq(gradebookColumns.id, colId), eq(gradebookColumns.tenant_id, context.tenantId)))
      .returning({ id: gradebookColumns.id });

    if (!deleted) {
      throw new IdentityTenantError("NOT_FOUND", "Kolom penilaian tidak ditemukan.", 404);
    }

    return { deleted_column_id: deleted.id };
  });
}

export async function listGradebookEntries(context: VerifiedStaffContext, columnId: string) {
  assertUuidParam(columnId, "column_id", "ID kolom penilaian");

  return withTenantContext(context.tenantId, async (tx) => {
    const [column] = await tx
      .select()
      .from(gradebookColumns)
      .where(
        and(eq(gradebookColumns.id, columnId), eq(gradebookColumns.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!column) {
      throw new IdentityTenantError("NOT_FOUND", "Kolom penilaian tidak ditemukan.", 404);
    }

    const studentRows = await tx
      .select({
        id: students.id,
        full_name: students.full_name,
        student_number: students.student_number,
      })
      .from(students)
      .where(
        and(
          eq(students.tenant_id, context.tenantId),
          eq(students.classroom_id, column.classroom_id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name));

    const entryRows = await tx
      .select()
      .from(gradebookEntries)
      .where(
        and(
          eq(gradebookEntries.tenant_id, context.tenantId),
          eq(gradebookEntries.column_id, columnId)
        )
      );

    const entryByStudent = new Map(entryRows.map((e) => [e.student_id, e]));

    return {
      column: serializeColumn(column),
      entries: studentRows.map((s) => {
        const entry = entryByStudent.get(s.id);
        return {
          entry_id: entry?.id ?? null,
          column_id: column.id,
          student_id: s.id,
          full_name: s.full_name,
          student_number: s.student_number,
          score: entry?.score !== null && entry?.score !== undefined ? Number(entry.score) : null,
          notes: entry?.notes ?? null,
          updated_at: entry?.updated_at?.toISOString() ?? null,
        };
      }),
    };
  });
}

export async function upsertGradebookEntries(
  context: VerifiedStaffContext,
  entriesInput: readonly GradebookEntryUpsertItemInput[]
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const uniqueColumnIds = Array.from(new Set(entriesInput.map((e) => e.column_id)));
    const uniqueStudentIds = Array.from(new Set(entriesInput.map((e) => e.student_id)));

    const columnRows = await tx
      .select()
      .from(gradebookColumns)
      .where(
        and(
          eq(gradebookColumns.tenant_id, context.tenantId),
          inArray(gradebookColumns.id, uniqueColumnIds)
        )
      );

    if (columnRows.length !== uniqueColumnIds.length) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Satu atau lebih kolom penilaian tidak ditemukan.",
        404
      );
    }
    const columnById = new Map(columnRows.map((c) => [c.id, c]));

    const studentRows = await tx
      .select({
        id: students.id,
        classroom_id: students.classroom_id,
      })
      .from(students)
      .where(and(eq(students.tenant_id, context.tenantId), inArray(students.id, uniqueStudentIds)));

    if (studentRows.length !== uniqueStudentIds.length) {
      throw new IdentityTenantError("NOT_FOUND", "Satu atau lebih siswa tidak ditemukan.", 404);
    }
    const studentById = new Map(studentRows.map((s) => [s.id, s]));

    for (let idx = 0; idx < entriesInput.length; idx += 1) {
      const item = entriesInput[idx]!;
      const col = columnById.get(item.column_id)!;
      const stu = studentById.get(item.student_id)!;
      if (stu.classroom_id !== col.classroom_id) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Siswa tidak terdaftar pada kelas kolom penilaian terkait.",
          400,
          [{ field: `entries.${idx}.student_id`, issue: "Kelas siswa tidak cocok dengan kolom" }]
        );
      }
    }

    const now = new Date();
    const savedEntries: Array<{
      id: string;
      column_id: string;
      student_id: string;
      score: number | null;
      notes: string | null;
      updated_at: string;
    }> = [];

    for (const item of entriesInput) {
      const formattedScore = item.score !== null ? round2(item.score).toFixed(2) : null;
      const [upserted] = await tx
        .insert(gradebookEntries)
        .values({
          id: generateUuidV7(),
          tenant_id: context.tenantId,
          column_id: item.column_id,
          student_id: item.student_id,
          score: formattedScore,
          notes: item.notes ?? null,
          created_at: now,
          updated_at: now,
        })
        .onConflictDoUpdate({
          target: [gradebookEntries.column_id, gradebookEntries.student_id],
          set: {
            score: sql`excluded.score`,
            notes: sql`excluded.notes`,
            updated_at: sql`excluded.updated_at`,
          },
        })
        .returning();

      if (upserted) {
        savedEntries.push({
          id: upserted.id,
          column_id: upserted.column_id,
          student_id: upserted.student_id,
          score:
            upserted.score !== null && upserted.score !== undefined ? Number(upserted.score) : null,
          notes: upserted.notes,
          updated_at: upserted.updated_at.toISOString(),
        });
      }
    }

    return {
      updated_count: savedEntries.length,
      entries: savedEntries,
    };
  });
}

async function pullExamTx(
  tx: LokaAjarDbTransaction,
  context: VerifiedStaffContext,
  params: {
    exam_session_id: string;
    column_id?: string;
    create_column?: { title: string; category: GradebookCategory; weight: number };
    academic_year_id?: string;
    semester?: 1 | 2;
    overwrite: boolean;
  }
) {
  const [session] = await tx
    .select()
    .from(examSessions)
    .where(
      and(eq(examSessions.id, params.exam_session_id), eq(examSessions.tenant_id, context.tenantId))
    )
    .limit(1);

  if (!session) {
    throw new IdentityTenantError("NOT_FOUND", "Sesi ujian tidak ditemukan.", 404);
  }

  let targetColumn: typeof gradebookColumns.$inferSelect;
  const now = new Date();

  if (params.column_id) {
    const [existingCol] = await tx
      .select()
      .from(gradebookColumns)
      .where(
        and(
          eq(gradebookColumns.id, params.column_id),
          eq(gradebookColumns.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (!existingCol) {
      throw new IdentityTenantError("NOT_FOUND", "Kolom buku nilai tidak ditemukan.", 404);
    }

    if (
      existingCol.classroom_id !== session.classroom_id ||
      existingCol.subject_id !== session.subject_id
    ) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Kelas atau mata pelajaran kolom buku nilai tidak cocok dengan sesi ujian.",
        400,
        [{ field: "column_id", issue: "Scope kelas/mapel tidak sesuai dengan sesi ujian" }]
      );
    }

    targetColumn = existingCol;
  } else {
    const { academicYear, semester } = await resolveGradebookScopeTx(tx, context.tenantId, {
      classroom_id: session.classroom_id,
      subject_id: session.subject_id,
      academic_year_id: params.academic_year_id,
      semester: params.semester,
    });

    const colSpec = params.create_column ?? {
      title: session.title,
      category: (session.exam_event_id ? "PAS" : "SUMATIF") as GradebookCategory,
      weight: 1,
    };

    const [createdCol] = await tx
      .insert(gradebookColumns)
      .values({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        classroom_id: session.classroom_id,
        subject_id: session.subject_id,
        academic_year_id: academicYear.id,
        semester,
        category: colSpec.category,
        title: colSpec.title,
        weight: colSpec.weight.toFixed(2),
        source_exam_session_id: session.id,
        created_at: now,
        updated_at: now,
      })
      .returning();

    if (!createdCol) {
      throw new IdentityTenantError("INTERNAL_ERROR", "Gagal membuat kolom buku nilai.", 500);
    }
    targetColumn = createdCol;
  }

  const submittedAttempts = await tx
    .select({
      student_id: examAttempts.student_id,
      final_score_100: examAttempts.final_score_100,
      full_name: students.full_name,
    })
    .from(examAttempts)
    .innerJoin(students, eq(students.id, examAttempts.student_id))
    .where(
      and(
        eq(examAttempts.tenant_id, context.tenantId),
        eq(examAttempts.exam_session_id, session.id),
        eq(examAttempts.status, "SUBMITTED")
      )
    )
    .orderBy(asc(students.full_name));

  const eligibleAttempts = submittedAttempts.filter(
    (a) => a.final_score_100 !== null && a.final_score_100 !== undefined
  );

  const existingEntries = await tx
    .select()
    .from(gradebookEntries)
    .where(
      and(
        eq(gradebookEntries.tenant_id, context.tenantId),
        eq(gradebookEntries.column_id, targetColumn.id)
      )
    );
  const existingByStudentId = new Map(existingEntries.map((e) => [e.student_id, e]));

  let updatedCount = 0;
  let skippedExistingCount = 0;
  const skippedStudentNames: string[] = [];

  for (const att of eligibleAttempts) {
    const existing = existingByStudentId.get(att.student_id);
    const hasManualNonNullScore =
      existing !== undefined && existing.score !== null && existing.score !== undefined;

    if (hasManualNonNullScore && !params.overwrite) {
      skippedExistingCount += 1;
      skippedStudentNames.push(att.full_name);
      continue;
    }

    const scoreNum = round2(Number(att.final_score_100));
    await tx
      .insert(gradebookEntries)
      .values({
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        column_id: targetColumn.id,
        student_id: att.student_id,
        score: scoreNum.toFixed(2),
        notes: existing?.notes ?? null,
        created_at: now,
        updated_at: now,
      })
      .onConflictDoUpdate({
        target: [gradebookEntries.column_id, gradebookEntries.student_id],
        set: {
          score: sql`excluded.score`,
          updated_at: sql`excluded.updated_at`,
        },
      });

    updatedCount += 1;
  }

  const [updatedCol] = await tx
    .update(gradebookColumns)
    .set({
      source_exam_session_id: session.id,
      updated_at: now,
    })
    .where(
      and(
        eq(gradebookColumns.id, targetColumn.id),
        eq(gradebookColumns.tenant_id, context.tenantId)
      )
    )
    .returning();

  await tx.insert(tenantAuditLogs).values({
    id: generateUuidV7(),
    tenant_id: context.tenantId,
    actor_user_id: context.userId,
    action: "GRADEBOOK_EXAM_PULLED",
    target_entity: "gradebook_columns",
    target_id: targetColumn.id,
    metadata: {
      exam_session_id: session.id,
      overwrite: params.overwrite,
      updated_count: updatedCount,
      skipped_existing_count: skippedExistingCount,
    },
  });

  return {
    column: serializeColumn(updatedCol ?? targetColumn),
    exam_session_id: session.id,
    overwrite: params.overwrite,
    updated_count: updatedCount,
    skipped_existing_count: skippedExistingCount,
    skipped_student_names: skippedStudentNames,
    total_eligible_attempts: eligibleAttempts.length,
  };
}

/**
 * `POST /api/v1/gradebook/pull-exam` (`FR-015`).
 */
export async function pullExamToGradebook(
  context: VerifiedStaffContext,
  input: PullExamToGradebookInput
) {
  return withTenantContext(context.tenantId, async (tx) =>
    pullExamTx(tx, context, {
      exam_session_id: input.exam_session_id,
      column_id: input.column_id,
      create_column: input.create_column,
      academic_year_id: input.academic_year_id,
      semester: input.semester,
      overwrite: input.overwrite,
    })
  );
}

/**
 * `POST /api/v1/gradebook/columns/:colId/pull-exam` (`FR-015`).
 */
export async function pullExamIntoColumn(
  context: VerifiedStaffContext,
  colId: string,
  input: PullExamIntoColumnInput
) {
  assertUuidParam(colId, "colId", "ID kolom penilaian");
  return withTenantContext(context.tenantId, async (tx) =>
    pullExamTx(tx, context, {
      exam_session_id: input.exam_session_id,
      column_id: colId,
      overwrite: input.overwrite,
    })
  );
}

// ---------------------------------------------------------------------------
// Attendance Services
// ---------------------------------------------------------------------------

async function hydrateAttendanceSessionTx(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  session: typeof attendanceSessions.$inferSelect
) {
  const recordRows = await tx
    .select({
      record: attendanceRecords,
      full_name: students.full_name,
      student_number: students.student_number,
    })
    .from(attendanceRecords)
    .innerJoin(students, eq(students.id, attendanceRecords.student_id))
    .where(
      and(
        eq(attendanceRecords.tenant_id, tenantId),
        eq(attendanceRecords.attendance_session_id, session.id)
      )
    )
    .orderBy(asc(students.full_name));

  let hadirCount = 0;
  let sakitCount = 0;
  let izinCount = 0;
  let alpaCount = 0;

  const records = recordRows.map((row) => {
    const status = row.record.status;
    if (status === "HADIR") hadirCount += 1;
    else if (status === "SAKIT") sakitCount += 1;
    else if (status === "IZIN") izinCount += 1;
    else if (status === "ALPA") alpaCount += 1;

    return {
      id: row.record.id,
      student_id: row.record.student_id,
      full_name: row.full_name,
      student_number: row.student_number,
      status,
      note: row.record.note,
    };
  });

  return {
    id: session.id,
    classroom_id: session.classroom_id,
    subject_id: session.subject_id,
    teacher_id: session.teacher_id,
    session_date: session.session_date,
    topic_note: session.topic_note,
    counts: {
      hadir: hadirCount,
      sakit: sakitCount,
      izin: izinCount,
      alpa: alpaCount,
      total: records.length,
    },
    records,
    created_at: session.created_at.toISOString(),
    updated_at: session.updated_at.toISOString(),
  };
}

export async function listAttendance(
  context: VerifiedStaffContext,
  query: ListAttendanceQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const [classroom] = await tx
      .select()
      .from(classrooms)
      .where(and(eq(classrooms.id, query.classroom_id), eq(classrooms.tenant_id, context.tenantId)))
      .limit(1);

    if (!classroom) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
    }

    let subjectRow: typeof subjects.$inferSelect | null = null;
    if (query.subject_id) {
      const [sub] = await tx
        .select()
        .from(subjects)
        .where(and(eq(subjects.id, query.subject_id), eq(subjects.tenant_id, context.tenantId)))
        .limit(1);
      if (!sub) {
        throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
      }
      subjectRow = sub;
    }

    const conditions = [
      eq(attendanceSessions.tenant_id, context.tenantId),
      eq(attendanceSessions.classroom_id, classroom.id),
    ];
    if (query.subject_id) {
      conditions.push(eq(attendanceSessions.subject_id, query.subject_id));
    }
    if (query.date_from) {
      conditions.push(gte(attendanceSessions.session_date, query.date_from));
    }
    if (query.date_to) {
      conditions.push(lte(attendanceSessions.session_date, query.date_to));
    }

    const sessionRows = await tx
      .select()
      .from(attendanceSessions)
      .where(and(...conditions))
      .orderBy(desc(attendanceSessions.session_date), desc(attendanceSessions.created_at));

    const studentRows = await tx
      .select()
      .from(students)
      .where(
        and(
          eq(students.tenant_id, context.tenantId),
          eq(students.classroom_id, classroom.id),
          eq(students.is_active, true)
        )
      )
      .orderBy(asc(students.full_name));

    const hydratedSessions = [];
    const statusesByStudent = new Map<string, AttendanceStatus[]>();

    for (const s of sessionRows) {
      const hydrated = await hydrateAttendanceSessionTx(tx, context.tenantId, s);
      hydratedSessions.push(hydrated);
      for (const rec of hydrated.records) {
        const list = statusesByStudent.get(rec.student_id) ?? [];
        list.push(rec.status);
        statusesByStudent.set(rec.student_id, list);
      }
    }

    const studentSummaries = studentRows.map((stu) => ({
      student_id: stu.id,
      full_name: stu.full_name,
      student_number: stu.student_number,
      ...computeAttendanceSummary(statusesByStudent.get(stu.id) ?? []),
    }));

    return {
      classroom: {
        id: classroom.id,
        name: classroom.name,
        grade_level: classroom.grade_level,
        phase: classroom.phase,
      },
      subject: subjectRow
        ? {
            id: subjectRow.id,
            code: subjectRow.code,
            name: subjectRow.name,
          }
        : null,
      sessions: hydratedSessions,
      student_summaries: studentSummaries,
    };
  });
}

async function assertAttendanceStudentsBelongToClassroomTx(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  classroomId: string,
  studentIds: readonly string[]
): Promise<void> {
  if (studentIds.length === 0) {
    return;
  }
  const rows = await tx
    .select({ id: students.id, classroom_id: students.classroom_id })
    .from(students)
    .where(and(eq(students.tenant_id, tenantId), inArray(students.id, [...studentIds])));

  if (rows.length !== studentIds.length) {
    throw new IdentityTenantError("NOT_FOUND", "Satu atau lebih siswa tidak ditemukan.", 404);
  }

  for (const row of rows) {
    if (row.classroom_id !== classroomId) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        "Siswa tidak terdaftar pada kelas sesi presensi ini.",
        400,
        [{ field: "records", issue: "Kelas siswa tidak cocok dengan sesi presensi" }]
      );
    }
  }
}

export async function upsertAttendanceSession(
  context: VerifiedStaffContext,
  input: UpsertAttendanceSessionInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const [classroom] = await tx
      .select()
      .from(classrooms)
      .where(and(eq(classrooms.id, input.classroom_id), eq(classrooms.tenant_id, context.tenantId)))
      .limit(1);

    if (!classroom) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
    }

    if (input.subject_id) {
      const [sub] = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.id, input.subject_id), eq(subjects.tenant_id, context.tenantId)))
        .limit(1);
      if (!sub) {
        throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
      }
    }

    await assertAttendanceStudentsBelongToClassroomTx(
      tx,
      context.tenantId,
      classroom.id,
      input.records.map((r) => r.student_id)
    );

    const existingConditions = [
      eq(attendanceSessions.tenant_id, context.tenantId),
      eq(attendanceSessions.classroom_id, classroom.id),
      eq(attendanceSessions.session_date, input.session_date),
      input.subject_id
        ? eq(attendanceSessions.subject_id, input.subject_id)
        : isNull(attendanceSessions.subject_id),
    ];

    const [existingSession] = await tx
      .select()
      .from(attendanceSessions)
      .where(and(...existingConditions))
      .limit(1);

    const now = new Date();
    let targetSession: typeof attendanceSessions.$inferSelect;
    let created = false;

    if (existingSession) {
      const [updated] = await tx
        .update(attendanceSessions)
        .set({
          teacher_id: context.userId,
          topic_note: input.topic_note ?? existingSession.topic_note,
          updated_at: now,
        })
        .where(
          and(
            eq(attendanceSessions.id, existingSession.id),
            eq(attendanceSessions.tenant_id, context.tenantId)
          )
        )
        .returning();
      targetSession = updated ?? existingSession;
    } else {
      const [inserted] = await tx
        .insert(attendanceSessions)
        .values({
          id: generateUuidV7(),
          tenant_id: context.tenantId,
          classroom_id: classroom.id,
          subject_id: input.subject_id ?? null,
          teacher_id: context.userId,
          session_date: input.session_date,
          topic_note: input.topic_note ?? null,
          created_at: now,
          updated_at: now,
        })
        .returning();
      if (!inserted) {
        throw new IdentityTenantError("INTERNAL_ERROR", "Gagal menyimpan sesi presensi.", 500);
      }
      targetSession = inserted;
      created = true;
    }

    for (const rec of input.records) {
      await tx
        .insert(attendanceRecords)
        .values({
          id: generateUuidV7(),
          tenant_id: context.tenantId,
          attendance_session_id: targetSession.id,
          student_id: rec.student_id,
          status: rec.status,
          note: rec.note ?? null,
          created_at: now,
          updated_at: now,
        })
        .onConflictDoUpdate({
          target: [attendanceRecords.attendance_session_id, attendanceRecords.student_id],
          set: {
            status: sql`excluded.status`,
            note: sql`excluded.note`,
            updated_at: sql`excluded.updated_at`,
          },
        });
    }

    const hydrated = await hydrateAttendanceSessionTx(tx, context.tenantId, targetSession);
    return {
      created,
      session: hydrated,
    };
  });
}

export async function getAttendanceSessionById(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi presensi");

  return withTenantContext(context.tenantId, async (tx) => {
    const [session] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.id, sessionId),
          eq(attendanceSessions.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (!session) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi presensi tidak ditemukan.", 404);
    }

    const hydrated = await hydrateAttendanceSessionTx(tx, context.tenantId, session);
    return { session: hydrated };
  });
}

export async function updateAttendanceSession(
  context: VerifiedStaffContext,
  sessionId: string,
  input: UpdateAttendanceSessionInput
) {
  assertUuidParam(sessionId, "id", "ID sesi presensi");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.id, sessionId),
          eq(attendanceSessions.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi presensi tidak ditemukan.", 404);
    }

    if (input.subject_id) {
      const [sub] = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.id, input.subject_id), eq(subjects.tenant_id, context.tenantId)))
        .limit(1);
      if (!sub) {
        throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
      }
    }

    if (input.records) {
      await assertAttendanceStudentsBelongToClassroomTx(
        tx,
        context.tenantId,
        existing.classroom_id,
        input.records.map((r) => r.student_id)
      );
    }

    const now = new Date();
    const [updated] = await tx
      .update(attendanceSessions)
      .set({
        ...(input.subject_id !== undefined ? { subject_id: input.subject_id } : {}),
        ...(input.session_date !== undefined ? { session_date: input.session_date } : {}),
        ...(input.topic_note !== undefined ? { topic_note: input.topic_note } : {}),
        updated_at: now,
      })
      .where(
        and(
          eq(attendanceSessions.id, sessionId),
          eq(attendanceSessions.tenant_id, context.tenantId)
        )
      )
      .returning();

    if (input.records) {
      for (const rec of input.records) {
        await tx
          .insert(attendanceRecords)
          .values({
            id: generateUuidV7(),
            tenant_id: context.tenantId,
            attendance_session_id: sessionId,
            student_id: rec.student_id,
            status: rec.status,
            note: rec.note ?? null,
            created_at: now,
            updated_at: now,
          })
          .onConflictDoUpdate({
            target: [attendanceRecords.attendance_session_id, attendanceRecords.student_id],
            set: {
              status: sql`excluded.status`,
              note: sql`excluded.note`,
              updated_at: sql`excluded.updated_at`,
            },
          });
      }
    }

    const hydrated = await hydrateAttendanceSessionTx(tx, context.tenantId, updated ?? existing);
    return { session: hydrated };
  });
}

export async function deleteAttendanceSession(context: VerifiedStaffContext, sessionId: string) {
  assertUuidParam(sessionId, "id", "ID sesi presensi");

  return withTenantContext(context.tenantId, async (tx) => {
    const [deleted] = await tx
      .delete(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.id, sessionId),
          eq(attendanceSessions.tenant_id, context.tenantId)
        )
      )
      .returning({ id: attendanceSessions.id });

    if (!deleted) {
      throw new IdentityTenantError("NOT_FOUND", "Sesi presensi tidak ditemukan.", 404);
    }

    return { deleted_session_id: deleted.id };
  });
}
