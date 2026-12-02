import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  numeric,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "./group-b-auth";
import { academicYears, classrooms, students, subjects, tenants } from "./group-c-tenants";
import { examSessions } from "./group-e-exam-engine";
import { lokaajarSchema } from "./schema-base";
import type { AttendanceStatus, GradebookCategory } from "./types";

/**
 * Group F — Gradebook assessment columns per Classroom x Subject x AcademicYear x Semester (`FR-015`, FORCE RLS).
 */
export const gradebookColumns = lokaajarSchema.table(
  "gradebook_columns",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    classroom_id: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id, { onDelete: "cascade" }),
    subject_id: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    academic_year_id: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    semester: smallint("semester").$type<1 | 2>().notNull(),
    category: text("category").$type<GradebookCategory>().notNull(),
    title: text("title").notNull(),
    weight: numeric("weight", { precision: 5, scale: 2 }).notNull().default("1.00"),
    source_exam_session_id: uuid("source_exam_session_id").references(() => examSessions.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("gradebook_columns_tenant_scope_idx").on(
      table.tenant_id,
      table.classroom_id,
      table.subject_id,
      table.academic_year_id,
      table.semester
    ),
    index("gradebook_columns_tenant_exam_session_idx").on(
      table.tenant_id,
      table.source_exam_session_id
    ),
    check("gradebook_columns_semester_chk", sql`${table.semester} IN (1, 2)`),
    check(
      "gradebook_columns_category_chk",
      sql`${table.category} IN ('HARIAN', 'TUGAS', 'SUMATIF', 'PAS')`
    ),
    check("gradebook_columns_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check("gradebook_columns_weight_positive_chk", sql`${table.weight} > 0`),
  ]
);

/**
 * Group F — Student scores per gradebook column (`FR-015`, FORCE RLS).
 */
export const gradebookEntries = lokaajarSchema.table(
  "gradebook_entries",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    column_id: uuid("column_id")
      .notNull()
      .references(() => gradebookColumns.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    score: numeric("score", { precision: 5, scale: 2 }),
    notes: text("notes"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("gradebook_entries_column_student_uidx").on(table.column_id, table.student_id),
    index("gradebook_entries_tenant_column_idx").on(table.tenant_id, table.column_id),
    index("gradebook_entries_tenant_student_idx").on(table.tenant_id, table.student_id),
    check(
      "gradebook_entries_score_range_chk",
      sql`${table.score} IS NULL OR (${table.score} >= 0 AND ${table.score} <= 100)`
    ),
  ]
);

/**
 * Group F — Lightweight classroom attendance meeting session (`FR-015`, FORCE RLS).
 */
export const attendanceSessions = lokaajarSchema.table(
  "attendance_sessions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    classroom_id: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id, { onDelete: "cascade" }),
    subject_id: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    teacher_id: uuid("teacher_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    session_date: date("session_date", { mode: "string" }).notNull(),
    topic_note: text("topic_note"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("attendance_sessions_tenant_classroom_date_idx").on(
      table.tenant_id,
      table.classroom_id,
      table.session_date
    ),
    index("attendance_sessions_tenant_subject_date_idx").on(
      table.tenant_id,
      table.subject_id,
      table.session_date
    ),
    index("attendance_sessions_tenant_teacher_date_idx").on(
      table.tenant_id,
      table.teacher_id,
      table.session_date
    ),
  ]
);

/**
 * Group F — Student attendance status per meeting session (`FR-015`, FORCE RLS).
 */
export const attendanceRecords = lokaajarSchema.table(
  "attendance_records",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    attendance_session_id: uuid("attendance_session_id")
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    status: text("status").$type<AttendanceStatus>().notNull(),
    note: text("note"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("attendance_records_session_student_uidx").on(
      table.attendance_session_id,
      table.student_id
    ),
    index("attendance_records_tenant_session_idx").on(table.tenant_id, table.attendance_session_id),
    index("attendance_records_tenant_student_idx").on(table.tenant_id, table.student_id),
    check(
      "attendance_records_status_chk",
      sql`${table.status} IN ('HADIR', 'SAKIT', 'IZIN', 'ALPA')`
    ),
  ]
);
