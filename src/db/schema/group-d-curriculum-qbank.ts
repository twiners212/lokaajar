import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { curriculumCpReferences } from "./group-a-references";
import { authUsers } from "./group-b-auth";
import { academicYears, subjects, tenants } from "./group-c-tenants";
import { lokaajarSchema } from "./schema-base";
import type {
  AiQuotaReason,
  CurriculumContentJson,
  CurriculumDocType,
  CurriculumPhase,
  DifficultyLabel,
  GraduateDimensionCode,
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

/**
 * Group D — Connected curriculum documents (PROTA -> PROMES -> ATP -> RPM/MODUL_AJAR -> LKPD).
 * `total_jp` is deterministically computed & enforced (`effective_weeks * jp_per_week`).
 */
export const curriculumDocuments = lokaajarSchema.table(
  "curriculum_documents",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    author_id: uuid("author_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    academic_year_id: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    subject_id: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    cp_reference_id: uuid("cp_reference_id").references(() => curriculumCpReferences.id, {
      onDelete: "set null",
    }),
    parent_doc_id: uuid("parent_doc_id"),
    doc_type: text("doc_type").$type<CurriculumDocType>().notNull(),
    title: text("title").notNull(),
    grade_phase: text("grade_phase").$type<CurriculumPhase>().notNull(),
    effective_weeks: integer("effective_weeks").notNull(),
    jp_per_week: integer("jp_per_week").notNull(),
    total_jp: integer("total_jp").notNull(),
    pedagogy_model: text("pedagogy_model").notNull(),
    graduate_dimensions: text("graduate_dimensions")
      .array()
      .$type<GraduateDimensionCode[]>()
      .notNull(),
    facility_context: text("facility_context").notNull().default(""),
    content_json: jsonb("content_json").$type<CurriculumContentJson>().notNull(),
    is_ai_draft: boolean("is_ai_draft").notNull().default(false),
    reviewed_by_teacher: boolean("reviewed_by_teacher").notNull().default(false),
    visibility: text("visibility").$type<VisibilityScope>().notNull().default("PRIVATE"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.parent_doc_id],
      foreignColumns: [table.id],
      name: "curriculum_documents_parent_doc_id_fk",
    }).onDelete("set null"),
    index("curriculum_documents_tenant_vis_type_updated_idx").on(
      table.tenant_id,
      table.visibility,
      table.doc_type,
      table.updated_at.desc()
    ),
    index("curriculum_documents_tenant_author_type_idx").on(
      table.tenant_id,
      table.author_id,
      table.doc_type
    ),
    index("curriculum_documents_tenant_parent_idx").on(table.tenant_id, table.parent_doc_id),
    check(
      "curriculum_documents_doc_type_chk",
      sql`${table.doc_type} IN ('PROTA', 'PROMES', 'ATP', 'RPM', 'MODUL_AJAR', 'LKPD')`
    ),
    check("curriculum_documents_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check(
      "curriculum_documents_grade_phase_chk",
      sql`${table.grade_phase} IN ('A', 'B', 'C', 'D', 'E', 'F')`
    ),
    check(
      "curriculum_documents_jp_deterministic_chk",
      sql`${table.effective_weeks} > 0 AND ${table.jp_per_week} > 0 AND ${table.total_jp} = (${table.effective_weeks} * ${table.jp_per_week})`
    ),
    check(
      "curriculum_documents_visibility_chk",
      sql`${table.visibility} IN ('PRIVATE', 'SHARED_LIBRARY')`
    ),
    check(
      "curriculum_documents_graduate_dims_valid_chk",
      sql`${table.graduate_dimensions} <@ ARRAY['KEIMANAN_KETAKWAAN', 'KEWARGAAN', 'PENALARAN_KRITIS', 'KREATIVITAS', 'KOLABORASI', 'KEMANDIRIAN', 'KESEHATAN', 'KOMUNIKASI']::text[]`
    ),
  ]
);
