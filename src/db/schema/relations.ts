import { relations } from "drizzle-orm";
import { curriculumCpReferences, subscriptionPlans } from "./group-a-references";
import { authAccounts, authSessions, authUsers } from "./group-b-auth";
import {
  academicYears,
  classrooms,
  paymentTransactions,
  students,
  subjects,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "./group-c-tenants";
import {
  aiQuotaLedger,
  curriculumDocuments,
  questionBanks,
  questions,
} from "./group-d-curriculum-qbank";
import {
  examAnswers,
  examAttempts,
  examEvents,
  examItemAnalyses,
  examProctorLogs,
  examSessionQuestions,
  examSessions,
} from "./group-e-exam-engine";
import {
  attendanceRecords,
  attendanceSessions,
  gradebookColumns,
  gradebookEntries,
} from "./group-f-gradebook-attendance";
import { gameParticipants, gameResponses, gameSessions } from "./group-f-games";

export const authUsersRelations = relations(authUsers, ({ many }) => ({
  auth_sessions: many(authSessions),
  auth_accounts: many(authAccounts),
  tenant_memberships: many(tenantMemberships),
  curriculum_documents: many(curriculumDocuments),
  question_banks: many(questionBanks),
  ai_quota_ledger: many(aiQuotaLedger),
  created_exam_sessions: many(examSessions, { relationName: "exam_session_creator" }),
  proctored_exam_sessions: many(examSessions, { relationName: "exam_session_proctor" }),
  exam_proctor_logs: many(examProctorLogs),
  attendance_sessions: many(attendanceSessions),
  requested_tenant_deletions: many(tenants, { relationName: "tenant_deletion_requester" }),
  payment_transactions: many(paymentTransactions),
  hosted_game_sessions: many(gameSessions),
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

export const tenantsRelations = relations(tenants, ({ one, many }) => ({
  deletion_requester: one(authUsers, {
    fields: [tenants.deletion_requested_by],
    references: [authUsers.id],
    relationName: "tenant_deletion_requester",
  }),
  memberships: many(tenantMemberships),
  academic_years: many(academicYears),
  classrooms: many(classrooms),
  subjects: many(subjects),
  students: many(students),
  subscriptions: many(tenantSubscriptions),
  payment_transactions: many(paymentTransactions),
  audit_logs: many(tenantAuditLogs),
  curriculum_documents: many(curriculumDocuments),
  question_banks: many(questionBanks),
  questions: many(questions),
  ai_quota_ledger: many(aiQuotaLedger),
  exam_events: many(examEvents),
  exam_sessions: many(examSessions),
  exam_session_questions: many(examSessionQuestions),
  exam_attempts: many(examAttempts),
  exam_answers: many(examAnswers),
  exam_proctor_logs: many(examProctorLogs),
  exam_item_analyses: many(examItemAnalyses),
  gradebook_columns: many(gradebookColumns),
  gradebook_entries: many(gradebookEntries),
  attendance_sessions: many(attendanceSessions),
  attendance_records: many(attendanceRecords),
  game_sessions: many(gameSessions),
  game_participants: many(gameParticipants),
  game_responses: many(gameResponses),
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
  curriculum_documents: many(curriculumDocuments),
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
  curriculum_documents: many(curriculumDocuments),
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

export const curriculumCpReferencesRelations = relations(curriculumCpReferences, ({ many }) => ({
  curriculum_documents: many(curriculumDocuments),
}));

export const curriculumDocumentsRelations = relations(curriculumDocuments, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [curriculumDocuments.tenant_id],
    references: [tenants.id],
  }),
  author: one(authUsers, {
    fields: [curriculumDocuments.author_id],
    references: [authUsers.id],
  }),
  academic_year: one(academicYears, {
    fields: [curriculumDocuments.academic_year_id],
    references: [academicYears.id],
  }),
  subject: one(subjects, {
    fields: [curriculumDocuments.subject_id],
    references: [subjects.id],
  }),
  cp_reference: one(curriculumCpReferences, {
    fields: [curriculumDocuments.cp_reference_id],
    references: [curriculumCpReferences.id],
  }),
  parent_doc: one(curriculumDocuments, {
    fields: [curriculumDocuments.parent_doc_id],
    references: [curriculumDocuments.id],
    relationName: "curriculum_doc_hierarchy",
  }),
  child_docs: many(curriculumDocuments, {
    relationName: "curriculum_doc_hierarchy",
  }),
}));

export const examEventsRelations = relations(examEvents, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [examEvents.tenant_id],
    references: [tenants.id],
  }),
  academic_year: one(academicYears, {
    fields: [examEvents.academic_year_id],
    references: [academicYears.id],
  }),
  exam_sessions: many(examSessions),
}));

export const examSessionsRelations = relations(examSessions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [examSessions.tenant_id],
    references: [tenants.id],
  }),
  exam_event: one(examEvents, {
    fields: [examSessions.exam_event_id],
    references: [examEvents.id],
  }),
  classroom: one(classrooms, {
    fields: [examSessions.classroom_id],
    references: [classrooms.id],
  }),
  subject: one(subjects, {
    fields: [examSessions.subject_id],
    references: [subjects.id],
  }),
  question_bank: one(questionBanks, {
    fields: [examSessions.question_bank_id],
    references: [questionBanks.id],
  }),
  creator: one(authUsers, {
    fields: [examSessions.created_by],
    references: [authUsers.id],
    relationName: "exam_session_creator",
  }),
  proctor: one(authUsers, {
    fields: [examSessions.proctor_id],
    references: [authUsers.id],
    relationName: "exam_session_proctor",
  }),
  session_questions: many(examSessionQuestions),
  attempts: many(examAttempts),
  proctor_logs: many(examProctorLogs),
  item_analysis: one(examItemAnalyses, {
    fields: [examSessions.id],
    references: [examItemAnalyses.exam_session_id],
  }),
  gradebook_columns: many(gradebookColumns),
}));

export const examSessionQuestionsRelations = relations(examSessionQuestions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [examSessionQuestions.tenant_id],
    references: [tenants.id],
  }),
  exam_session: one(examSessions, {
    fields: [examSessionQuestions.exam_session_id],
    references: [examSessions.id],
  }),
  source_question: one(questions, {
    fields: [examSessionQuestions.source_question_id],
    references: [questions.id],
  }),
  answers: many(examAnswers),
}));

export const examAttemptsRelations = relations(examAttempts, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [examAttempts.tenant_id],
    references: [tenants.id],
  }),
  exam_session: one(examSessions, {
    fields: [examAttempts.exam_session_id],
    references: [examSessions.id],
  }),
  student: one(students, {
    fields: [examAttempts.student_id],
    references: [students.id],
  }),
  answers: many(examAnswers),
  proctor_logs: many(examProctorLogs),
}));

export const examAnswersRelations = relations(examAnswers, ({ one }) => ({
  tenant: one(tenants, {
    fields: [examAnswers.tenant_id],
    references: [tenants.id],
  }),
  attempt: one(examAttempts, {
    fields: [examAnswers.attempt_id],
    references: [examAttempts.id],
  }),
  session_question: one(examSessionQuestions, {
    fields: [examAnswers.session_question_id],
    references: [examSessionQuestions.id],
  }),
}));

export const examProctorLogsRelations = relations(examProctorLogs, ({ one }) => ({
  tenant: one(tenants, {
    fields: [examProctorLogs.tenant_id],
    references: [tenants.id],
  }),
  exam_session: one(examSessions, {
    fields: [examProctorLogs.exam_session_id],
    references: [examSessions.id],
  }),
  attempt: one(examAttempts, {
    fields: [examProctorLogs.attempt_id],
    references: [examAttempts.id],
  }),
  actor_user: one(authUsers, {
    fields: [examProctorLogs.actor_user_id],
    references: [authUsers.id],
  }),
}));

export const examItemAnalysesRelations = relations(examItemAnalyses, ({ one }) => ({
  tenant: one(tenants, {
    fields: [examItemAnalyses.tenant_id],
    references: [tenants.id],
  }),
  exam_session: one(examSessions, {
    fields: [examItemAnalyses.exam_session_id],
    references: [examSessions.id],
  }),
}));

export const gradebookColumnsRelations = relations(gradebookColumns, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [gradebookColumns.tenant_id],
    references: [tenants.id],
  }),
  classroom: one(classrooms, {
    fields: [gradebookColumns.classroom_id],
    references: [classrooms.id],
  }),
  subject: one(subjects, {
    fields: [gradebookColumns.subject_id],
    references: [subjects.id],
  }),
  academic_year: one(academicYears, {
    fields: [gradebookColumns.academic_year_id],
    references: [academicYears.id],
  }),
  source_exam_session: one(examSessions, {
    fields: [gradebookColumns.source_exam_session_id],
    references: [examSessions.id],
  }),
  entries: many(gradebookEntries),
}));

export const gradebookEntriesRelations = relations(gradebookEntries, ({ one }) => ({
  tenant: one(tenants, {
    fields: [gradebookEntries.tenant_id],
    references: [tenants.id],
  }),
  column: one(gradebookColumns, {
    fields: [gradebookEntries.column_id],
    references: [gradebookColumns.id],
  }),
  student: one(students, {
    fields: [gradebookEntries.student_id],
    references: [students.id],
  }),
}));

export const attendanceSessionsRelations = relations(attendanceSessions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [attendanceSessions.tenant_id],
    references: [tenants.id],
  }),
  classroom: one(classrooms, {
    fields: [attendanceSessions.classroom_id],
    references: [classrooms.id],
  }),
  subject: one(subjects, {
    fields: [attendanceSessions.subject_id],
    references: [subjects.id],
  }),
  teacher: one(authUsers, {
    fields: [attendanceSessions.teacher_id],
    references: [authUsers.id],
  }),
  records: many(attendanceRecords),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  tenant: one(tenants, {
    fields: [attendanceRecords.tenant_id],
    references: [tenants.id],
  }),
  attendance_session: one(attendanceSessions, {
    fields: [attendanceRecords.attendance_session_id],
    references: [attendanceSessions.id],
  }),
  student: one(students, {
    fields: [attendanceRecords.student_id],
    references: [students.id],
  }),
}));

export const paymentTransactionsRelations = relations(paymentTransactions, ({ one }) => ({
  tenant: one(tenants, {
    fields: [paymentTransactions.tenant_id],
    references: [tenants.id],
  }),
  subscription: one(tenantSubscriptions, {
    fields: [paymentTransactions.subscription_id],
    references: [tenantSubscriptions.id],
  }),
  actor: one(authUsers, {
    fields: [paymentTransactions.actor_user_id],
    references: [authUsers.id],
  }),
}));

export const gameSessionsRelations = relations(gameSessions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [gameSessions.tenant_id],
    references: [tenants.id],
  }),
  host: one(authUsers, {
    fields: [gameSessions.host_user_id],
    references: [authUsers.id],
  }),
  bank: one(questionBanks, {
    fields: [gameSessions.bank_id],
    references: [questionBanks.id],
  }),
  classroom: one(classrooms, {
    fields: [gameSessions.classroom_id],
    references: [classrooms.id],
  }),
  participants: many(gameParticipants),
  responses: many(gameResponses),
}));

export const gameParticipantsRelations = relations(gameParticipants, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [gameParticipants.tenant_id],
    references: [tenants.id],
  }),
  game_session: one(gameSessions, {
    fields: [gameParticipants.game_session_id],
    references: [gameSessions.id],
  }),
  student: one(students, {
    fields: [gameParticipants.student_id],
    references: [students.id],
  }),
  responses: many(gameResponses),
}));

export const gameResponsesRelations = relations(gameResponses, ({ one }) => ({
  tenant: one(tenants, {
    fields: [gameResponses.tenant_id],
    references: [tenants.id],
  }),
  game_session: one(gameSessions, {
    fields: [gameResponses.game_session_id],
    references: [gameSessions.id],
  }),
  participant: one(gameParticipants, {
    fields: [gameResponses.participant_id],
    references: [gameParticipants.id],
  }),
  question: one(questions, {
    fields: [gameResponses.question_id],
    references: [questions.id],
  }),
}));
