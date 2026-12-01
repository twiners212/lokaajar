import { sql } from "drizzle-orm";
import {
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
import { subjects, tenants } from "./group-c-tenants";
import { lokaajarSchema } from "./schema-base";
import type {
  AiQuotaReason,
  CurriculumPhase,
  DifficultyLabel,
  QuestionAnswerKeyJson,
  QuestionOptionsJson,
  QuestionSource,
  QuestionType,
  VisibilityScope,
} from "./types";

/**
 * Group D — Question banks per teacher/subject/phase (FORCE RLS on tenant_id).
 */
export const questionBanks = lokaajarSchema.table(
  "question_banks",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    author_id: uuid("author_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    subject_id: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    grade_phase: text("grade_phase").$type<CurriculumPhase>().notNull(),
    visibility: text("visibility").$type<VisibilityScope>().notNull().default("PRIVATE"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("question_banks_tenant_vis_subject_idx").on(
      table.tenant_id,
      table.visibility,
      table.subject_id
    ),
    index("question_banks_tenant_author_idx").on(table.tenant_id, table.author_id),
    check("question_banks_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check(
      "question_banks_grade_phase_chk",
      sql`${table.grade_phase} IN ('A', 'B', 'C', 'D', 'E', 'F')`
    ),
    check(
      "question_banks_visibility_chk",
      sql`${table.visibility} IN ('PRIVATE', 'SHARED_LIBRARY')`
    ),
  ]
);

/**
 * Group D — Question items supporting 4 MVP types: MCQ, SHORT_ANSWER, MATCHING, ESSAY.
 */
export const questions = lokaajarSchema.table(
  "questions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    bank_id: uuid("bank_id")
      .notNull()
      .references(() => questionBanks.id, { onDelete: "cascade" }),
    question_type: text("question_type").$type<QuestionType>().notNull(),
    topic_tag: text("topic_tag").notNull(),
    difficulty_label: text("difficulty_label").$type<DifficultyLabel>().notNull().default("MEDIUM"),
    weight: numeric("weight", { precision: 5, scale: 2 }).notNull().default("1.00"),
    stem_html: text("stem_html").notNull(),
    media_path: text("media_path"),
    options_json: jsonb("options_json").$type<QuestionOptionsJson>().notNull(),
    answer_key_json: jsonb("answer_key_json").$type<QuestionAnswerKeyJson>().notNull(),
    rubric_text: text("rubric_text"),
    source: text("source").$type<QuestionSource>().notNull().default("MANUAL"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("questions_tenant_bank_type_idx").on(table.tenant_id, table.bank_id, table.question_type),
    index("questions_tenant_topic_idx").on(table.tenant_id, table.topic_tag),
    index("questions_tenant_bank_difficulty_idx").on(
      table.tenant_id,
      table.bank_id,
      table.difficulty_label
    ),
    check(
      "questions_type_chk",
      sql`${table.question_type} IN ('MCQ', 'SHORT_ANSWER', 'MATCHING', 'ESSAY')`
    ),
    check("questions_topic_nonempty_chk", sql`length(trim(${table.topic_tag})) > 0`),
    check("questions_stem_nonempty_chk", sql`length(trim(${table.stem_html})) > 0`),
    check("questions_difficulty_chk", sql`${table.difficulty_label} IN ('EASY', 'MEDIUM', 'HARD')`),
    check("questions_weight_positive_chk", sql`${table.weight} > 0`),
    check(
      "questions_source_chk",
      sql`${table.source} IN ('MANUAL', 'IMPORT_EXCEL', 'IMPORT_WORD', 'AI_DRAFT')`
    ),
  ]
);

/**
 * Group C/D — Append-only AI quota ledger (INSERT + SELECT only, cascade-aware on tenant erasure).
 */
export const aiQuotaLedger = lokaajarSchema.table(
  "ai_quota_ledger",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").references(() => authUsers.id, { onDelete: "set null" }),
    delta_units: integer("delta_units").notNull(),
    reason: text("reason").$type<AiQuotaReason>().notNull(),
    reference_id: text("reference_id"),
    idempotency_key: text("idempotency_key"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("ai_quota_ledger_tenant_created_idx").on(table.tenant_id, table.created_at),
    uniqueIndex("ai_quota_ledger_tenant_idempotency_uidx")
      .on(table.tenant_id, table.idempotency_key)
      .where(sql`${table.idempotency_key} IS NOT NULL`),
    check("ai_quota_ledger_delta_nonzero_chk", sql`${table.delta_units} <> 0`),
    check(
      "ai_quota_ledger_reason_chk",
      sql`${table.reason} IN ('DOC_GEN', 'QUESTION_GEN', 'GAME_GEN', 'ROLLBACK_FAILURE', 'TOPUP', 'CYCLE_RESET')`
    ),
  ]
);
