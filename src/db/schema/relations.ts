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

export const authUsersRelations = relations(authUsers, ({ many }) => ({
  auth_sessions: many(authSessions),
  auth_accounts: many(authAccounts),
  tenant_memberships: many(tenantMemberships),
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

export const subjectsRelations = relations(subjects, ({ one }) => ({
  tenant: one(tenants, {
    fields: [subjects.tenant_id],
    references: [tenants.id],
  }),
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
