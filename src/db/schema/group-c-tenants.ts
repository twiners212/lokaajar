import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { subscriptionPlans } from "./group-a-references";
import { authUsers } from "./group-b-auth";
import { lokaajarSchema } from "./schema-base";
import type {
  BillingCycle,
  CurriculumPhase,
  InstitutionType,
  PaymentChannel,
  PaymentTxStatus,
  PaymentTxType,
  StaffRole,
  StudentGender,
  SubscriptionStatus,
  TenantAuditAction,
  TenantLevelOption,
  TenantStatus,
} from "./types";

/**
 * Group C — School / Bimbel tenant root (FORCE RLS on id = app.current_tenant_id).
 */
export const tenants = lokaajarSchema.table(
  "tenants",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    institution_type: text("institution_type").$type<InstitutionType>().notNull(),
    levels: text("levels").array().$type<TenantLevelOption[]>().notNull(),
    npsn: text("npsn"),
    address: text("address"),
    principal_name: text("principal_name"),
    principal_nip: text("principal_nip"),
    letterhead_logo_path: text("letterhead_logo_path"),
    join_code: text("join_code").unique(),
    join_code_enabled: boolean("join_code_enabled").notNull().default(false),
    status: text("status").$type<TenantStatus>().notNull().default("ACTIVE"),
    deletion_requested_at: timestamp("deletion_requested_at", { withTimezone: true }),
    deletion_scheduled_for: timestamp("deletion_scheduled_for", { withTimezone: true }),
    deletion_requested_by: uuid("deletion_requested_by").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    deletion_reason: text("deletion_reason"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tenants_deletion_pending_idx")
      .on(table.status, table.deletion_scheduled_for)
      .where(sql`${table.status} = 'DELETION_PENDING'`),
    check("tenants_institution_type_chk", sql`${table.institution_type} IN ('SEKOLAH', 'BIMBEL')`),
    check(
      "tenants_status_chk",
      sql`${table.status} IN ('ACTIVE', 'SUSPENDED', 'DELETION_PENDING')`
    ),
    check("tenants_levels_nonempty_chk", sql`cardinality(${table.levels}) >= 1`),
    check(
      "tenants_deletion_window_chk",
      sql`${table.deletion_requested_at} IS NULL OR ${table.deletion_scheduled_for} IS NULL OR ${table.deletion_scheduled_for} >= ${table.deletion_requested_at}`
    ),
  ]
);

/**
 * Group C — 1-Email Multi-Role membership per tenant (FORCE RLS on tenant_id).
 */
export const tenantMemberships = lokaajarSchema.table(
  "tenant_memberships",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    roles: text("roles").array().$type<StaffRole[]>().notNull(),
    nip_or_id: text("nip_or_id"),
    is_active: boolean("is_active").notNull().default(true),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tenant_memberships_tenant_user_uidx").on(table.tenant_id, table.user_id),
    index("tenant_memberships_tenant_active_idx").on(table.tenant_id, table.is_active),
    index("tenant_memberships_user_id_idx").on(table.user_id),
    check(
      "tenant_memberships_roles_valid_chk",
      sql`cardinality(${table.roles}) >= 1 AND ${table.roles} <@ ARRAY['SCHOOL_ADMIN', 'TEACHER', 'PROCTOR']::text[]`
    ),
  ]
);

/**
 * Group C — Academic years & active semester per tenant (max 1 is_current = true per tenant).
 */
export const academicYears = lokaajarSchema.table(
  "academic_years",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    active_semester: smallint("active_semester").$type<1 | 2>().notNull().default(1),
    is_current: boolean("is_current").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("academic_years_tenant_label_uidx").on(table.tenant_id, table.label),
    uniqueIndex("academic_years_one_current_uidx")
      .on(table.tenant_id)
      .where(sql`${table.is_current} = true`),
    check("academic_years_semester_chk", sql`${table.active_semester} IN (1, 2)`),
  ]
);

/**
 * Group C — Classrooms / Rombongan belajar per tenant and academic year.
 */
export const classrooms = lokaajarSchema.table(
  "classrooms",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    academic_year_id: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    grade_level: text("grade_level").notNull(),
    phase: text("phase").$type<CurriculumPhase>().notNull(),
    homeroom_teacher_id: uuid("homeroom_teacher_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("classrooms_tenant_year_name_uidx").on(
      table.tenant_id,
      table.academic_year_id,
      table.name
    ),
    index("classrooms_tenant_year_idx").on(table.tenant_id, table.academic_year_id),
    check("classrooms_phase_chk", sql`${table.phase} IN ('A', 'B', 'C', 'D', 'E', 'F')`),
  ]
);

/**
 * Group C — Subjects per tenant with default KKTP threshold.
 */
export const subjects = lokaajarSchema.table(
  "subjects",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    default_kktp: numeric("default_kktp", { precision: 5, scale: 2 }).notNull().default("75.00"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subjects_tenant_name_uidx").on(table.tenant_id, table.name),
    index("subjects_tenant_code_idx").on(table.tenant_id, table.code),
  ]
);

/**
 * Group C — Classroom students without permanent login accounts (PII prohibited from LLM).
 */
export const students = lokaajarSchema.table(
  "students",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    classroom_id: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id, { onDelete: "cascade" }),
    full_name: text("full_name").notNull(),
    student_number: text("student_number"),
    gender: text("gender").$type<StudentGender | null>(),
    is_active: boolean("is_active").notNull().default(true),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("students_tenant_number_uidx")
      .on(table.tenant_id, table.student_number)
      .where(sql`${table.student_number} IS NOT NULL`),
    index("students_tenant_classroom_active_idx").on(
      table.tenant_id,
      table.classroom_id,
      table.is_active
    ),
    check("students_gender_chk", sql`${table.gender} IS NULL OR ${table.gender} IN ('L', 'P')`),
  ]
);

/**
 * Group C — Tenant subscription tier & AI unit balance (auto_renew = false enforces no surprise trial billing).
 */
export const tenantSubscriptions = lokaajarSchema.table(
  "tenant_subscriptions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    plan_id: uuid("plan_id")
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: "restrict" }),
    billing_cycle: text("billing_cycle").$type<BillingCycle>().notNull(),
    status: text("status").$type<SubscriptionStatus>().notNull().default("ACTIVE"),
    current_period_start: timestamp("current_period_start", { withTimezone: true }).notNull(),
    current_period_end: timestamp("current_period_end", { withTimezone: true }).notNull(),
    ai_units_balance: integer("ai_units_balance").notNull(),
    auto_renew: boolean("auto_renew").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tenant_subscriptions_one_active_uidx")
      .on(table.tenant_id)
      .where(sql`${table.status} = 'ACTIVE'`),
    index("tenant_subscriptions_tenant_status_idx").on(table.tenant_id, table.status),
    check(
      "tenant_subscriptions_billing_cycle_chk",
      sql`${table.billing_cycle} IN ('TRIAL', 'MONTHLY', 'YEARLY')`
    ),
    check(
      "tenant_subscriptions_status_chk",
      sql`${table.status} IN ('ACTIVE', 'EXPIRED', 'CANCELLED')`
    ),
    check("tenant_subscriptions_ai_units_chk", sql`${table.ai_units_balance} >= 0`),
  ]
);

/**
 * Group C — Append-only audit log for sensitive tenant operations (INSERT + SELECT only).
 */
export const tenantAuditLogs = lokaajarSchema.table(
  "tenant_audit_logs",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    actor_user_id: uuid("actor_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    action: text("action").$type<TenantAuditAction>().notNull(),
    target_entity: text("target_entity").notNull(),
    target_id: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tenant_audit_logs_tenant_created_idx").on(table.tenant_id, table.created_at),
    check("tenant_audit_logs_action_nonempty_chk", sql`length(${table.action}) > 0`),
  ]
);

/**
 * Group C — Billing & SPJ payment transactions (`FR-005`, FORCE RLS on tenant_id).
 */
export const paymentTransactions = lokaajarSchema.table(
  "payment_transactions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    subscription_id: uuid("subscription_id").references(() => tenantSubscriptions.id, {
      onDelete: "set null",
    }),
    actor_user_id: uuid("actor_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    invoice_number: text("invoice_number").notNull(),
    tx_type: text("tx_type").$type<PaymentTxType>().notNull(),
    amount_idr: integer("amount_idr").notNull(),
    payment_channel: text("payment_channel").$type<PaymentChannel>().notNull(),
    status: text("status").$type<PaymentTxStatus>().notNull().default("PENDING"),
    idempotency_key: text("idempotency_key"),
    paid_at: timestamp("paid_at", { withTimezone: true }),
    expires_at: timestamp("expires_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_transactions_invoice_number_uidx").on(table.invoice_number),
    uniqueIndex("payment_transactions_tenant_idempotency_uidx")
      .on(table.tenant_id, table.idempotency_key)
      .where(sql`${table.idempotency_key} IS NOT NULL`),
    index("payment_transactions_tenant_created_idx").on(table.tenant_id, table.created_at.desc()),
    index("payment_transactions_tenant_status_idx").on(table.tenant_id, table.status),
    check(
      "payment_transactions_invoice_nonempty_chk",
      sql`length(trim(${table.invoice_number})) > 0`
    ),
    check(
      "payment_transactions_tx_type_chk",
      sql`${table.tx_type} IN ('SUBSCRIPTION', 'AI_TOPUP')`
    ),
    check("payment_transactions_amount_positive_chk", sql`${table.amount_idr} > 0`),
    check(
      "payment_transactions_channel_chk",
      sql`${table.payment_channel} IN ('VA_SANDBOX', 'QRIS_SANDBOX', 'DEMO_SIMULATION')`
    ),
    check(
      "payment_transactions_status_chk",
      sql`${table.status} IN ('PENDING', 'PAID', 'EXPIRED', 'FAILED')`
    ),
  ]
);
