import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "./group-b-auth";
import { academicYears, classrooms, students, subjects, tenants } from "./group-c-tenants";
import { questionBanks, questions } from "./group-d-curriculum-qbank";
import { lokaajarSchema } from "./schema-base";
import type {
  EssayReviewStatus,
  ExamAnswerPayload,
  ExamAttemptStatus,
  ExamEventStatus,
  ExamItemMetricJson,
  ExamProctorActorType,
  ExamProctorEventType,
  ExamQuestionSnapshotJson,
  ExamSessionStatus,
  ExamSubmissionReason,
  ExamTopicMasteryJson,
  ReliabilityMethod,
} from "./types";

/**
 * Group E — School-wide PTS / PAS exam event container (`FR-013`, FORCE RLS on tenant_id).
 */
export const examEvents = lokaajarSchema.table(
  "exam_events",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    academic_year_id: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    start_date: timestamp("start_date", { withTimezone: true }).notNull(),
    end_date: timestamp("end_date", { withTimezone: true }).notNull(),
    status: text("status").$type<ExamEventStatus>().notNull().default("DRAFT"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("exam_events_tenant_year_status_idx").on(
      table.tenant_id,
      table.academic_year_id,
      table.status
    ),
    check("exam_events_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check("exam_events_status_chk", sql`${table.status} IN ('DRAFT', 'ACTIVE', 'COMPLETED')`),
    check("exam_events_dates_chk", sql`${table.end_date} >= ${table.start_date}`),
  ]
);

/**
 * Group E — Classroom quiz or PTS/PAS room exam session (`FR-010`, FORCE RLS on tenant_id).
 */
export const examSessions = lokaajarSchema.table(
  "exam_sessions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    exam_event_id: uuid("exam_event_id").references(() => examEvents.id, { onDelete: "set null" }),
    classroom_id: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id, { onDelete: "cascade" }),
    subject_id: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    question_bank_id: uuid("question_bank_id").references(() => questionBanks.id, {
      onDelete: "set null",
    }),
    created_by: uuid("created_by")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    proctor_id: uuid("proctor_id").references(() => authUsers.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    room_label: text("room_label"),
    session_code: text("session_code").notNull(),
    pin_hash: text("pin_hash").notNull(),
    active_token: text("active_token"),
    duration_minutes: integer("duration_minutes").notNull(),
    grace_window_sec: integer("grace_window_sec").notNull().default(30),
    scheduled_start_at: timestamp("scheduled_start_at", { withTimezone: true }),
    scheduled_end_at: timestamp("scheduled_end_at", { withTimezone: true }),
    strict_mode: boolean("strict_mode").notNull().default(true),
    max_strikes: integer("max_strikes").notNull().default(3),
    shuffle_questions: boolean("shuffle_questions").notNull().default(true),
    shuffle_options: boolean("shuffle_options").notNull().default(true),
    show_score_to_student: boolean("show_score_to_student").notNull().default(false),
    kktp_threshold: numeric("kktp_threshold", { precision: 5, scale: 2 })
      .notNull()
      .default("75.00"),
    status: text("status").$type<ExamSessionStatus>().notNull().default("DRAFT"),
    published_at: timestamp("published_at", { withTimezone: true }),
    closed_at: timestamp("closed_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exam_sessions_session_code_uidx").on(table.session_code),
    index("exam_sessions_tenant_status_start_idx").on(
      table.tenant_id,
      table.status,
      table.scheduled_start_at
    ),
    index("exam_sessions_tenant_classroom_idx").on(table.tenant_id, table.classroom_id),
    index("exam_sessions_tenant_proctor_idx").on(table.tenant_id, table.proctor_id),
    index("exam_sessions_tenant_event_idx").on(table.tenant_id, table.exam_event_id),
    check("exam_sessions_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check("exam_sessions_code_len_chk", sql`length(${table.session_code}) BETWEEN 6 AND 12`),
    check(
      "exam_sessions_active_token_chk",
      sql`${table.active_token} IS NULL OR length(${table.active_token}) = 6`
    ),
    check("exam_sessions_duration_chk", sql`${table.duration_minutes} BETWEEN 5 AND 480`),
    check("exam_sessions_grace_window_chk", sql`${table.grace_window_sec} BETWEEN 30 AND 60`),
    check("exam_sessions_max_strikes_chk", sql`${table.max_strikes} BETWEEN 1 AND 10`),
    check(
      "exam_sessions_kktp_chk",
      sql`${table.kktp_threshold} >= 0 AND ${table.kktp_threshold} <= 100`
    ),
    check(
      "exam_sessions_status_chk",
      sql`${table.status} IN ('DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED')`
    ),
    check(
      "exam_sessions_schedule_chk",
      sql`${table.scheduled_start_at} IS NULL OR ${table.scheduled_end_at} IS NULL OR ${table.scheduled_end_at} > ${table.scheduled_start_at}`
    ),
  ]
);

/**
 * Group E — Immutable question snapshot captured at exam session publish (`FR-010`, `SEC-003`).
 */
export const examSessionQuestions = lokaajarSchema.table(
  "exam_session_questions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    exam_session_id: uuid("exam_session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    source_question_id: uuid("source_question_id").references(() => questions.id, {
      onDelete: "set null",
    }),
    order_index: integer("order_index").notNull(),
    question_snapshot_json: jsonb("question_snapshot_json")
      .$type<ExamQuestionSnapshotJson>()
      .notNull(),
    weight: numeric("weight", { precision: 5, scale: 2 }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exam_session_questions_session_order_uidx").on(
      table.exam_session_id,
      table.order_index
    ),
    index("exam_session_questions_tenant_session_idx").on(table.tenant_id, table.exam_session_id),
    check("exam_session_questions_order_chk", sql`${table.order_index} >= 1`),
    check("exam_session_questions_weight_chk", sql`${table.weight} > 0`),
  ]
);

/**
 * Group E — Student exam attempt with 1-device binding, server-authoritative timer & 3-strike lock.
 */
export const examAttempts = lokaajarSchema.table(
  "exam_attempts",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    exam_session_id: uuid("exam_session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    status: text("status").$type<ExamAttemptStatus>().notNull().default("NOT_STARTED"),
    device_token_hash: text("device_token_hash"),
    question_order_seed: integer("question_order_seed").notNull(),
    server_started_at: timestamp("server_started_at", { withTimezone: true }),
    server_ends_at: timestamp("server_ends_at", { withTimezone: true }),
    extra_time_seconds: integer("extra_time_seconds").notNull().default(0),
    submitted_at: timestamp("submitted_at", { withTimezone: true }),
    submission_reason: text("submission_reason").$type<ExamSubmissionReason | null>(),
    strike_count: integer("strike_count").notNull().default(0),
    total_away_seconds: integer("total_away_seconds").notNull().default(0),
    is_away: boolean("is_away").notNull().default(false),
    last_heartbeat_at: timestamp("last_heartbeat_at", { withTimezone: true }),
    auto_score: numeric("auto_score", { precision: 6, scale: 2 }),
    manual_essay_score: numeric("manual_essay_score", { precision: 6, scale: 2 }),
    final_score_100: numeric("final_score_100", { precision: 5, scale: 2 }),
    essay_review_status: text("essay_review_status")
      .$type<EssayReviewStatus>()
      .notNull()
      .default("NOT_REQUIRED"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exam_attempts_session_student_uidx").on(table.exam_session_id, table.student_id),
    index("exam_attempts_tenant_session_status_idx").on(
      table.tenant_id,
      table.exam_session_id,
      table.status
    ),
    index("exam_attempts_session_heartbeat_idx").on(table.exam_session_id, table.last_heartbeat_at),
    check(
      "exam_attempts_status_chk",
      sql`${table.status} IN ('NOT_STARTED', 'IN_PROGRESS', 'LOCKED', 'SUBMITTED', 'ABSENT')`
    ),
    check(
      "exam_attempts_submission_reason_chk",
      sql`${table.submission_reason} IS NULL OR ${table.submission_reason} IN ('STUDENT', 'TIMEOUT', 'PROCTOR_FORCE')`
    ),
    check(
      "exam_attempts_essay_review_chk",
      sql`${table.essay_review_status} IN ('NOT_REQUIRED', 'PENDING', 'COMPLETED')`
    ),
    check(
      "exam_attempts_non_negative_chk",
      sql`${table.extra_time_seconds} >= 0 AND ${table.strike_count} >= 0 AND ${table.total_away_seconds} >= 0 AND ${table.question_order_seed} >= 1`
    ),
  ]
);

/**
 * Group E — Idempotent student answer upsert keyed by `(attempt_id, session_question_id)` & monotonic `client_seq`.
 */
export const examAnswers = lokaajarSchema.table(
  "exam_answers",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    session_question_id: uuid("session_question_id")
      .notNull()
      .references(() => examSessionQuestions.id, { onDelete: "cascade" }),
    client_seq: bigint("client_seq", { mode: "number" }).notNull(),
    answer_payload: jsonb("answer_payload").$type<ExamAnswerPayload>().notNull(),
    is_flagged_unsure: boolean("is_flagged_unsure").notNull().default(false),
    is_correct: boolean("is_correct"),
    score_awarded: numeric("score_awarded", { precision: 5, scale: 2 }),
    synced_at: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exam_answers_attempt_question_uidx").on(
      table.attempt_id,
      table.session_question_id
    ),
    index("exam_answers_tenant_attempt_idx").on(table.tenant_id, table.attempt_id),
    check("exam_answers_client_seq_nonneg_chk", sql`${table.client_seq} >= 0`),
  ]
);

/**
 * Group E — Append-only proctoring & violation audit log (INSERT + SELECT only).
 */
export const examProctorLogs = lokaajarSchema.table(
  "exam_proctor_logs",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    exam_session_id: uuid("exam_session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    actor_type: text("actor_type").$type<ExamProctorActorType>().notNull(),
    actor_user_id: uuid("actor_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    event_type: text("event_type").$type<ExamProctorEventType>().notNull(),
    client_event_id: text("client_event_id"),
    duration_seconds: integer("duration_seconds"),
    note: text("note"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("exam_proctor_logs_tenant_session_created_idx").on(
      table.tenant_id,
      table.exam_session_id,
      table.created_at
    ),
    index("exam_proctor_logs_attempt_created_idx").on(table.attempt_id, table.created_at),
    uniqueIndex("exam_proctor_logs_attempt_client_event_uidx")
      .on(table.attempt_id, table.client_event_id)
      .where(sql`${table.client_event_id} IS NOT NULL`),
    check(
      "exam_proctor_logs_actor_type_chk",
      sql`${table.actor_type} IN ('STUDENT_CLIENT', 'PROCTOR', 'SYSTEM')`
    ),
    check(
      "exam_proctor_logs_event_type_chk",
      sql`${table.event_type} IN ('PAGE_EXIT', 'LOCKED', 'UNLOCKED', 'DEVICE_RESET', 'EXTRA_TIME', 'FORCE_SUBMIT', 'MARKED_ABSENT', 'LATE_CUTOFF')`
    ),
    check(
      "exam_proctor_logs_duration_nonneg_chk",
      sql`${table.duration_seconds} IS NULL OR ${table.duration_seconds} >= 0`
    ),
  ]
);

/**
 * Group E — Deterministic CTT psychometrics & KKTP mastery analysis per exam session (`FR-014`, FORCE RLS on tenant_id).
 */
export const examItemAnalyses = lokaajarSchema.table(
  "exam_item_analyses",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    exam_session_id: uuid("exam_session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    sample_size_n: integer("sample_size_n").notNull(),
    small_sample_warning: boolean("small_sample_warning").notNull(),
    mean_score: numeric("mean_score", { precision: 5, scale: 2 }),
    highest_score: numeric("highest_score", { precision: 5, scale: 2 }),
    lowest_score: numeric("lowest_score", { precision: 5, scale: 2 }),
    pass_rate_pct: numeric("pass_rate_pct", { precision: 5, scale: 2 }),
    reliability_coeff: numeric("reliability_coeff", { precision: 5, scale: 4 }),
    reliability_method: text("reliability_method").$type<ReliabilityMethod>().notNull(),
    items_metrics_json: jsonb("items_metrics_json").$type<ExamItemMetricJson[]>().notNull(),
    topic_mastery_json: jsonb("topic_mastery_json").$type<ExamTopicMasteryJson>().notNull(),
    computed_at: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("exam_item_analyses_session_uidx").on(table.exam_session_id),
    index("exam_item_analyses_tenant_session_idx").on(table.tenant_id, table.exam_session_id),
    check("exam_item_analyses_sample_size_chk", sql`${table.sample_size_n} >= 0`),
    check(
      "exam_item_analyses_reliability_method_chk",
      sql`${table.reliability_method} IN ('KR20', 'CRONBACH_ALPHA')`
    ),
    check(
      "exam_item_analyses_pass_rate_chk",
      sql`${table.pass_rate_pct} IS NULL OR (${table.pass_rate_pct} >= 0 AND ${table.pass_rate_pct} <= 100)`
    ),
  ]
);
