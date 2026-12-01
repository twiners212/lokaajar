import { relations } from "drizzle-orm";
import { subscriptionPlans } from "./group-a-references";
import { authAccounts, authSessions, authUsers } from "./group-b-auth";
import {
  academicYears,
  classrooms,
  students,
  subjects,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "./group-c-tenants";
import { aiQuotaLedger, questionBanks, questions } from "./group-d-curriculum-qbank";

export const authUsersRelations = relations(authUsers, ({ many }) => ({
  auth_sessions: many(authSessions),
  auth_accounts: many(authAccounts),
  tenant_memberships: many(tenantMemberships),
  question_banks: many(questionBanks),
  ai_quota_ledger: many(aiQuotaLedger),
}));

export const authSessionsRelations = relations(authSessions, ({ one }) => ({
  auth_users: one(authUsers, {
    fields: [authSessions.user_id],
    references: [authUsers.id],
  }),
}));

export const authAccountsRelations = relations(authAccounts, ({ one }) => ({
  auth_users: one(authUsers, {
    fields: [authAccounts.user_id],
    references: [authUsers.id],
  }),
}));

export const tenantsRelations = relations(tenants, ({ many }) => ({
  memberships: many(tenantMemberships),
  academic_years: many(academicYears),
  classrooms: many(classrooms),
  subjects: many(subjects),
  students: many(students),
  subscriptions: many(tenantSubscriptions),
  audit_logs: many(tenantAuditLogs),
  question_banks: many(questionBanks),
  questions: many(questions),
  ai_quota_ledger: many(aiQuotaLedger),
}));

export const tenantMembershipsRelations = relations(tenantMemberships, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantMemberships.tenant_id],
    references: [tenants.id],
  }),
  user: one(authUsers, {
    fields: [tenantMemberships.user_id],
    references: [authUsers.id],
  }),
}));

export const academicYearsRelations = relations(academicYears, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [academicYears.tenant_id],
    references: [tenants.id],
  }),
  classrooms: many(classrooms),
}));

export const classroomsRelations = relations(classrooms, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [classrooms.tenant_id],
    references: [tenants.id],
  }),
  academic_year: one(academicYears, {
    fields: [classrooms.academic_year_id],
    references: [academicYears.id],
  }),
  homeroom_teacher: one(authUsers, {
    fields: [classrooms.homeroom_teacher_id],
    references: [authUsers.id],
  }),
  students: many(students),
}));

export const subjectsRelations = relations(subjects, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [subjects.tenant_id],
    references: [tenants.id],
  }),
  question_banks: many(questionBanks),
}));

export const studentsRelations = relations(students, ({ one }) => ({
  tenant: one(tenants, {
    fields: [students.tenant_id],
    references: [tenants.id],
  }),
  classroom: one(classrooms, {
    fields: [students.classroom_id],
    references: [classrooms.id],
  }),
}));

export const tenantSubscriptionsRelations = relations(tenantSubscriptions, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantSubscriptions.tenant_id],
    references: [tenants.id],
  }),
  plan: one(subscriptionPlans, {
    fields: [tenantSubscriptions.plan_id],
    references: [subscriptionPlans.id],
  }),
}));

export const tenantAuditLogsRelations = relations(tenantAuditLogs, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantAuditLogs.tenant_id],
    references: [tenants.id],
  }),
  actor: one(authUsers, {
    fields: [tenantAuditLogs.actor_user_id],
    references: [authUsers.id],
  }),
}));

export const questionBanksRelations = relations(questionBanks, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [questionBanks.tenant_id],
    references: [tenants.id],
  }),
  author: one(authUsers, {
    fields: [questionBanks.author_id],
    references: [authUsers.id],
  }),
  subject: one(subjects, {
    fields: [questionBanks.subject_id],
    references: [subjects.id],
  }),
  questions: many(questions),
}));

export const questionsRelations = relations(questions, ({ one }) => ({
  tenant: one(tenants, {
    fields: [questions.tenant_id],
    references: [tenants.id],
  }),
  bank: one(questionBanks, {
    fields: [questions.bank_id],
    references: [questionBanks.id],
  }),
}));

export const aiQuotaLedgerRelations = relations(aiQuotaLedger, ({ one }) => ({
  tenant: one(tenants, {
    fields: [aiQuotaLedger.tenant_id],
    references: [tenants.id],
  }),
  user: one(authUsers, {
    fields: [aiQuotaLedger.user_id],
    references: [authUsers.id],
  }),
}));
