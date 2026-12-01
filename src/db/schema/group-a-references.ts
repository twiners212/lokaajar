import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { lokaajarSchema } from "./schema-base";
import type {
  CurriculumGraduateDimensionsJson,
  CurriculumPhase,
  EducationLevel,
  PlanCode,
} from "./types";

/**
 * Group A — Global subscription tiers (System Seed, read-only for tenants).
 */
export const subscriptionPlans = lokaajarSchema.table(
  "subscription_plans",
  {
    id: uuid("id").primaryKey(),
    code: text("code").$type<PlanCode>().notNull().unique(),
    name: text("name").notNull(),
    price_monthly_idr: integer("price_monthly_idr").notNull(),
    price_yearly_idr: integer("price_yearly_idr").notNull(),
    max_teachers: integer("max_teachers").notNull(),
    monthly_ai_units: integer("monthly_ai_units").notNull(),
    max_concurrent_exam: integer("max_concurrent_exam").notNull(),
    is_active: boolean("is_active").notNull().default(true),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "subscription_plans_code_chk",
      sql`${table.code} IN ('TRIAL', 'HEMAT', 'STANDAR', 'BESAR')`
    ),
    check(
      "subscription_plans_non_negative_chk",
      sql`${table.price_monthly_idr} >= 0 AND ${table.price_yearly_idr} >= 0 AND ${table.max_teachers} > 0 AND ${table.monthly_ai_units} >= 0 AND ${table.max_concurrent_exam} > 0`
    ),
  ]
);

/**
 * Group A — Official Permendikdasmen No. 13/2025 CP & 8 Dimensi Profil Lulusan references.
 */
export const curriculumCpReferences = lokaajarSchema.table(
  "curriculum_cp_references",
  {
    id: uuid("id").primaryKey(),
    regulation_code: text("regulation_code").notNull().default("PERMENDIKDASMEN_13_2025"),
    education_level: text("education_level").$type<EducationLevel>().notNull(),
    phase: text("phase").$type<CurriculumPhase>().notNull(),
    subject_name: text("subject_name").notNull(),
    element_name: text("element_name").notNull(),
    cp_text: text("cp_text").notNull(),
    graduate_dimensions: jsonb("graduate_dimensions")
      .$type<CurriculumGraduateDimensionsJson>()
      .notNull(),
    version: text("version").notNull().default("2025.1"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "curriculum_cp_references_level_chk",
      sql`${table.education_level} IN ('SD', 'SMP', 'SMA', 'SMK')`
    ),
    check(
      "curriculum_cp_references_phase_chk",
      sql`${table.phase} IN ('A', 'B', 'C', 'D', 'E', 'F')`
    ),
    uniqueIndex("curriculum_cp_references_natural_uidx").on(
      table.regulation_code,
      table.education_level,
      table.phase,
      table.subject_name,
      table.element_name,
      table.version
    ),
    index("curriculum_cp_references_lookup_idx").on(
      table.education_level,
      table.phase,
      table.subject_name
    ),
  ]
);
