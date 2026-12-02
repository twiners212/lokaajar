import "./helpers/test-env";
import ExcelJS from "exceljs";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as attendanceGet, POST as attendancePost } from "@/app/api/v1/attendance/route";
import {
  DELETE as attendanceSessionDelete,
  GET as attendanceSessionGet,
  PATCH as attendanceSessionPatch,
} from "@/app/api/v1/attendance/sessions/[id]/route";
import {
  GET as attendanceSessionsGet,
  POST as attendanceSessionsPost,
} from "@/app/api/v1/attendance/sessions/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import { GET as examAnalysisExportGet } from "@/app/api/v1/exam-sessions/[id]/analysis/export/route";
import { POST as examPublishPost } from "@/app/api/v1/exam-sessions/[id]/publish/route";
import { POST as examSessionsPost } from "@/app/api/v1/exam-sessions/route";
import {
  DELETE as gradebookColDelete,
  PATCH as gradebookColPatch,
} from "@/app/api/v1/gradebook/columns/[colId]/route";
import { POST as gradebookColPullExamPost } from "@/app/api/v1/gradebook/columns/[colId]/pull-exam/route";
import {
  GET as gradebookColsGet,
  POST as gradebookColsPost,
} from "@/app/api/v1/gradebook/columns/route";
import { PATCH as gradebookEntriesBatchPatch } from "@/app/api/v1/gradebook/entries/batch/route";
import {
  GET as gradebookEntriesGet,
  PATCH as gradebookEntriesPatch,
} from "@/app/api/v1/gradebook/entries/route";
import { GET as gradebookExportGet } from "@/app/api/v1/gradebook/export/route";
import { POST as gradebookPullExamPost } from "@/app/api/v1/gradebook/pull-exam/route";
import { GET as gradebookGet } from "@/app/api/v1/gradebook/route";
import { POST as questionBanksPost } from "@/app/api/v1/question-banks/route";
import { POST as questionsPost } from "@/app/api/v1/question-banks/[bankId]/questions/route";
import { POST as studentExamJoinPost } from "@/app/api/v1/student/exam/join/route";
import { POST as studentExamSubmitPost } from "@/app/api/v1/student/exam/submit/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { PATCH as tenantSettingsPatch } from "@/app/api/v1/tenant/settings/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, withTenantContext } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  examItemAnalyses,
  examSessions,
  gradebookColumns,
  gradebookEntries,
  students,
  tenants,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

function extractCellString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && "text" in value && typeof value.text === "string") {
    return value.text;
  }
  return String(value);
}

async function switchRole(cookieHeader: string, role: "SCHOOL_ADMIN" | "TEACHER" | "PROCTOR") {
  const res = await switchRolePost(
    createJsonRequest(
      "http://localhost:3000/api/v1/auth/switch-role",
      "POST",
      { role },
      { cookie: cookieHeader }
    )
  );
  expect(res.status).toBe(200);
}

describe("TEST-005 M5B Integration: CTT PDF/XLSX Export, Gradebook CRUD, Pull-Exam Overwrite Protection, Attendance % & e-Rapor Excel Escaping (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let tenantAYearId = "";
  let teacherACookie = "";
  let proctorACookie = "";
  let classroomAId = "";
  let subjectAId = "";
  let studentA1Id = "";
  let studentA2Id = "";

  let tenantBId = "";
  let teacherBCookie = "";

  let examSessionAId = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailTeacherA = `m5b-teacher-a-${runSuffix}@test.lokaajar.id`;
    const emailProcA = `m5b-proctor-a-${runSuffix}@test.lokaajar.id`;
    const emailTeacherB = `m5b-teacher-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailTeacherA, emailProcA, emailTeacherB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M5B Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        npsn: "20265511",
        admin_name: "Guru M5B Alpha",
        admin_email: emailTeacherA,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string }; academic_year: { id: string } };
    };
    tenantAId = regABody.data.tenant.id;
    tenantAYearId = regABody.data.academic_year.id;
    createdTenantIds.push(tenantAId);
    teacherACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const settingsRes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        {
          principal_name: "Dra. Ratna Sari, M.Pd.",
          principal_nip: "196904121995032001",
          address: "Jl. Cendekia No. 88",
        },
        { cookie: teacherACookie }
      )
    );
    expect(settingsRes.status).toBe(200);

    const clsARes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { academic_year_id: tenantAYearId, name: "VIII-A", grade_level: "8", phase: "D" },
        { cookie: teacherACookie }
      )
    );
    expect(clsARes.status).toBe(201);
    classroomAId = ((await clsARes.json()) as { data: { classroom: { id: string } } }).data
      .classroom.id;

    const subARes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "Ilmu Pengetahuan Alam", default_kktp: 75 },
        { cookie: teacherACookie }
      )
    );
    expect(subARes.status).toBe(201);
    subjectAId = ((await subARes.json()) as { data: { subject: { id: string } } }).data.subject.id;

    // Add Proctor A to verify PROCTOR role is blocked on CTT export, gradebook & attendance
    const procRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Pengawas M5B",
          email: emailProcA,
          password: "ProctorPassword!2026",
          roles: ["PROCTOR"],
        },
        { cookie: teacherACookie }
      )
    );
    expect(procRes.status).toBe(201);

    const signProcRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailProcA,
        password: "ProctorPassword!2026",
      })
    );
    expect(signProcRes.status).toBe(200);
    proctorACookie = extractSessionCookieHeader(signProcRes.headers.getSetCookie());

    await switchRole(teacherACookie, "TEACHER");

    // Seed 2 students — student 2 intentionally carries formula injection payload in name & NIS
    studentA1Id = generateUuidV7();
    studentA2Id = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(students).values([
        {
          id: studentA1Id,
          tenant_id: tenantAId,
          classroom_id: classroomAId,
          full_name: "Andi Pratama",
          student_number: `2026001-${runSuffix}`,
          gender: "L",
        },
        {
          id: studentA2Id,
          tenant_id: tenantAId,
          classroom_id: classroomAId,
          full_name: "=cmd|' /C calc'!A0",
          student_number: `+2026002-${runSuffix}`,
          gender: "P",
        },
      ]);
    });

    // Create Question Bank + 2 MCQ questions + Exam Session & submit attempts for both students
    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        { subject_id: subjectAId, title: "Bank Soal M5B", grade_phase: "D" },
        { cookie: teacherACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    for (const [topic, stem] of [
      ["Gaya dan Gerak", "<p>Satuan SI untuk gaya adalah?</p>"],
      ["=Energi", "<p>Energi potensial dipengaruhi oleh?</p>"],
    ] as const) {
      const qRes = await questionsPost(
        createJsonRequest(
          `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
          "POST",
          {
            question_type: "MCQ",
            topic_tag: topic,
            difficulty_label: "MEDIUM",
            weight: 1,
            stem_html: stem,
            options_json: {
              type: "MCQ",
              options: [
                { key: "A", label_html: "<p>Benar</p>" },
                { key: "B", label_html: "<p>Salah 1</p>" },
                { key: "C", label_html: "<p>Salah 2</p>" },
                { key: "D", label_html: "<p>Salah 3</p>" },
              ],
            },
            answer_key_json: { type: "MCQ", correct_key: "A" },
          },
          { cookie: teacherACookie }
        ),
        { params: Promise.resolve({ bankId }) }
      );
      expect(qRes.status).toBe(201);
    }

    const sesRes = await examSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/exam-sessions",
        "POST",
        {
          classroom_id: classroomAId,
          subject_id: subjectAId,
          question_bank_id: bankId,
          title: "Sumatif IPA Bab 1",
          pin: "1234",
          duration_minutes: 45,
          kktp_threshold: 75,
          shuffle_questions: false,
          shuffle_options: false,
        },
        { cookie: teacherACookie }
      )
    );
    expect(sesRes.status).toBe(201);
    examSessionAId = ((await sesRes.json()) as { data: { exam_session: { id: string } } }).data
      .exam_session.id;

    const pubRes = await examPublishPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionAId}/publish`,
        "POST",
        {},
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: examSessionAId }) }
    );
    expect(pubRes.status).toBe(200);
    const pubData = (
      (await pubRes.json()) as {
        data: { exam_session: { session_code: string; active_token: string } };
      }
    ).data.exam_session;

    // Student 1 scores 100 (2/2 correct), Student 2 scores 50 (1/2 correct)
    const join1 = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "1234",
        active_token: pubData.active_token,
        student_id: studentA1Id,
      })
    );
    expect(join1.status).toBe(200);
    const j1Body = (await join1.json()) as {
      data: { questions: Array<{ session_question_id: string }> };
    };
    const cookie1 = extractSessionCookieHeader(join1.headers.getSetCookie());

    const sub1 = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: j1Body.data.questions.map((q, idx) => ({
            session_question_id: q.session_question_id,
            client_seq: idx + 1,
            answer_payload: { selected_key: "A" },
            is_flagged_unsure: false,
          })),
        },
        { cookie: cookie1 }
      )
    );
    expect(sub1.status).toBe(200);

    const join2 = await studentExamJoinPost(
      createJsonRequest("http://localhost:3000/api/v1/student/exam/join", "POST", {
        session_code: pubData.session_code,
        pin: "1234",
        active_token: pubData.active_token,
        student_id: studentA2Id,
      })
    );
    expect(join2.status).toBe(200);
    const j2Body = (await join2.json()) as {
      data: { questions: Array<{ session_question_id: string }> };
    };
    const cookie2 = extractSessionCookieHeader(join2.headers.getSetCookie());

    const sub2 = await studentExamSubmitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/student/exam/submit",
        "POST",
        {
          answers: j2Body.data.questions.map((q, idx) => ({
            session_question_id: q.session_question_id,
            client_seq: idx + 1,
            answer_payload: { selected_key: idx === 0 ? "A" : "B" },
            is_flagged_unsure: false,
          })),
        },
        { cookie: cookie2 }
      )
    );
    expect(sub2.status).toBe(200);

    // Register Tenant B for cross-tenant isolation tests
    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M5B Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru M5B Beta",
        admin_email: emailTeacherB,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    teacherBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
    await switchRole(teacherBCookie, "TEACHER");
  }, 60_000);

  beforeEach(() => {
    resetRateLimitStore();
  });

  afterAll(async () => {
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });

    // Verify 0 leftover rows for created tenants in lokaajar_test
    if (createdTenantIds.length > 0 && process.env.DATABASE_MIGRATION_URL) {
      const handle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
      try {
        const leftTenants = await handle.db
          .select({ id: tenants.id })
          .from(tenants)
          .where(inArray(tenants.id, createdTenantIds));
        const leftCols = await handle.db
          .select({ id: gradebookColumns.id })
          .from(gradebookColumns)
          .where(inArray(gradebookColumns.tenant_id, createdTenantIds));
        const leftEntries = await handle.db
          .select({ id: gradebookEntries.id })
          .from(gradebookEntries)
          .where(inArray(gradebookEntries.tenant_id, createdTenantIds));
        const leftAttSes = await handle.db
          .select({ id: attendanceSessions.id })
          .from(attendanceSessions)
          .where(inArray(attendanceSessions.tenant_id, createdTenantIds));
        const leftAttRec = await handle.db
          .select({ id: attendanceRecords.id })
          .from(attendanceRecords)
          .where(inArray(attendanceRecords.tenant_id, createdTenantIds));
        const leftExamSes = await handle.db
          .select({ id: examSessions.id })
          .from(examSessions)
          .where(inArray(examSessions.tenant_id, createdTenantIds));
        const leftAnalyses = await handle.db
          .select({ id: examItemAnalyses.id })
          .from(examItemAnalyses)
          .where(inArray(examItemAnalyses.tenant_id, createdTenantIds));

        expect(leftTenants).toHaveLength(0);
        expect(leftCols).toHaveLength(0);
        expect(leftEntries).toHaveLength(0);
        expect(leftAttSes).toHaveLength(0);
        expect(leftAttRec).toHaveLength(0);
        expect(leftExamSes).toHaveLength(0);
        expect(leftAnalyses).toHaveLength(0);
      } finally {
        await handle.close();
      }
    }

    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("exports CTT Analysis as PDF (%PDF-) and XLSX (PK/ZIP + formula escaping) and enforces RBAC & tenant isolation", async () => {
    const pdfRes = await examAnalysisExportGet(
      new Request(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionAId}/analysis/export?format=pdf`,
        { method: "GET", headers: { cookie: teacherACookie } }
      ),
      { params: Promise.resolve({ id: examSessionAId }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const xlsxRes = await examAnalysisExportGet(
      new Request(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionAId}/analysis/export?format=xlsx`,
        { method: "GET", headers: { cookie: teacherACookie } }
      ),
      { params: Promise.resolve({ id: examSessionAId }) }
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    expect(xlsxBuf.subarray(0, 2).toString("ascii")).toBe("PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Ringkasan & KKTP",
      "Analisis Butir Soal",
      "Remedial & Pengayaan",
    ]);

    const itemsSheet = wb.getWorksheet("Analisis Butir Soal")!;
    const topicValues = [
      extractCellString(itemsSheet.getRow(2).getCell(2).value),
      extractCellString(itemsSheet.getRow(3).getCell(2).value),
    ];
    expect(topicValues).toContain("'=Energi");

    const kktpSheet = wb.getWorksheet("Remedial & Pengayaan")!;
    const allNames: string[] = [];
    kktpSheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        allNames.push(extractCellString(row.getCell(2).value));
      }
    });
    expect(allNames).toContain("'=cmd|' /C calc'!A0");

    // PROCTOR blocked
    const procRes = await examAnalysisExportGet(
      new Request(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionAId}/analysis/export?format=pdf`,
        { method: "GET", headers: { cookie: proctorACookie } }
      ),
      { params: Promise.resolve({ id: examSessionAId }) }
    );
    expect(procRes.status).toBe(403);

    // Tenant B isolated
    const crossRes = await examAnalysisExportGet(
      new Request(
        `http://localhost:3000/api/v1/exam-sessions/${examSessionAId}/analysis/export?format=pdf`,
        { method: "GET", headers: { cookie: teacherBCookie } }
      ),
      { params: Promise.resolve({ id: examSessionAId }) }
    );
    expect(crossRes.status).toBe(404);
  });

  it("executes full Gradebook CRUD, pull-exam overwrite protection, Attendance % calculation, e-Rapor Excel escaping & tenant isolation", async () => {
    // 1. Create a manual column + update it + batch edit entries
    const createColRes = await gradebookColsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/gradebook/columns",
        "POST",
        {
          classroom_id: classroomAId,
          subject_id: subjectAId,
          academic_year_id: tenantAYearId,
          semester: 1,
          category: "HARIAN",
          title: "UH 1",
          weight: 1,
        },
        { cookie: teacherACookie }
      )
    );
    expect(createColRes.status).toBe(201);
    const col1Id = ((await createColRes.json()) as { data: { column: { id: string } } }).data.column
      .id;

    const patchColRes = await gradebookColPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/gradebook/columns/${col1Id}`,
        "PATCH",
        { title: "=UH 1 Revisi", weight: 2 },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ colId: col1Id }) }
    );
    expect(patchColRes.status).toBe(200);

    const listColsRes = await gradebookColsGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook/columns?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(listColsRes.status).toBe(200);

    // Batch update via /entries/batch and /entries
    const batchRes = await gradebookEntriesBatchPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/gradebook/entries/batch",
        "PATCH",
        {
          entries: [
            { column_id: col1Id, student_id: studentA1Id, score: 80, notes: "-Catatan aman" },
            { column_id: col1Id, student_id: studentA2Id, score: 60, notes: "@Perlu remedial" },
          ],
        },
        { cookie: teacherACookie }
      )
    );
    expect(batchRes.status).toBe(200);

    const getEntriesRes = await gradebookEntriesGet(
      new Request(`http://localhost:3000/api/v1/gradebook/entries?column_id=${col1Id}`, {
        method: "GET",
        headers: { cookie: teacherACookie },
      })
    );
    expect(getEntriesRes.status).toBe(200);

    // 2. Pull exam into a new column via /api/v1/gradebook/pull-exam
    const pullCreateRes = await gradebookPullExamPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/gradebook/pull-exam",
        "POST",
        {
          exam_session_id: examSessionAId,
          create_column: {
            title: "Sumatif 1 Online",
            category: "SUMATIF",
            weight: 3,
          },
          overwrite: false,
        },
        { cookie: teacherACookie }
      )
    );
    expect(pullCreateRes.status).toBe(200);
    const pullCreateData = (
      (await pullCreateRes.json()) as {
        data: {
          column: { id: string; source_exam_session_id: string };
          updated_count: number;
          skipped_existing_count: number;
        };
      }
    ).data;
    expect(pullCreateData.updated_count).toBe(2);
    expect(pullCreateData.skipped_existing_count).toBe(0);
    const sumatifColId = pullCreateData.column.id;

    // 3. Manually override studentA1's score in sumatifColId to 99, then pull again with overwrite: false
    const manualPatchRes = await gradebookEntriesPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/gradebook/entries",
        "PATCH",
        {
          column_id: sumatifColId,
          student_id: studentA1Id,
          score: 99,
        },
        { cookie: teacherACookie }
      )
    );
    expect(manualPatchRes.status).toBe(200);

    const pullSkipRes = await gradebookColPullExamPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/gradebook/columns/${sumatifColId}/pull-exam`,
        "POST",
        { exam_session_id: examSessionAId, overwrite: false },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ colId: sumatifColId }) }
    );
    expect(pullSkipRes.status).toBe(200);
    const pullSkipData = (
      (await pullSkipRes.json()) as {
        data: {
          updated_count: number;
          skipped_existing_count: number;
          skipped_student_names: string[];
        };
      }
    ).data;
    expect(pullSkipData.skipped_existing_count).toBe(2);
    expect(pullSkipData.skipped_student_names).toContain("Andi Pratama");
    expect(pullSkipData.updated_count).toBe(0);

    // Check gradebook weighted average preserves manual 99 when overwrite: false
    // Student 1: (80*2 + 99*3) / 5 = (160 + 297)/5 = 91.4
    const gridBeforeOverwriteRes = await gradebookGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(gridBeforeOverwriteRes.status).toBe(200);
    const gridBefore = (
      (await gridBeforeOverwriteRes.json()) as {
        data: {
          students: Array<{
            student_id: string;
            weighted_average: number | null;
            kktp_status: string;
          }>;
        };
      }
    ).data;
    const s1Before = gridBefore.students.find((s) => s.student_id === studentA1Id)!;
    expect(s1Before.weighted_average).toBe(91.4);
    expect(s1Before.kktp_status).toBe("TUNTAS");

    // Now pull with overwrite: true -> overwrites studentA1's 99 back to 100
    const pullOverwriteRes = await gradebookColPullExamPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/gradebook/columns/${sumatifColId}/pull-exam`,
        "POST",
        { exam_session_id: examSessionAId, overwrite: true },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ colId: sumatifColId }) }
    );
    expect(pullOverwriteRes.status).toBe(200);
    const pullOverwriteData = (
      (await pullOverwriteRes.json()) as {
        data: { updated_count: number; skipped_existing_count: number };
      }
    ).data;
    expect(pullOverwriteData.updated_count).toBe(2);
    expect(pullOverwriteData.skipped_existing_count).toBe(0);

    // 4. Attendance CRUD + upsert + percentage calculation
    const att1Res = await attendancePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/attendance",
        "POST",
        {
          classroom_id: classroomAId,
          subject_id: subjectAId,
          session_date: "2026-12-01",
          topic_note: "Pertemuan 1: Gaya",
          records: [
            { student_id: studentA1Id, status: "HADIR" },
            { student_id: studentA2Id, status: "SAKIT", note: "Surat dokter" },
          ],
        },
        { cookie: teacherACookie }
      )
    );
    expect(att1Res.status).toBe(201);
    const att1SessionId = ((await att1Res.json()) as { data: { session: { id: string } } }).data
      .session.id;

    // Upsert same date via /attendance/sessions updates existing rather than duplicating
    const att1UpsertRes = await attendanceSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/attendance/sessions",
        "POST",
        {
          classroom_id: classroomAId,
          subject_id: subjectAId,
          session_date: "2026-12-01",
          topic_note: "Pertemuan 1: Gaya (Revisi)",
          records: [
            { student_id: studentA1Id, status: "HADIR" },
            { student_id: studentA2Id, status: "HADIR" },
          ],
        },
        { cookie: teacherACookie }
      )
    );
    expect(att1UpsertRes.status).toBe(200);

    // Meeting 2
    const att2Res = await attendanceSessionsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/attendance/sessions",
        "POST",
        {
          classroom_id: classroomAId,
          subject_id: subjectAId,
          session_date: "2026-12-02",
          topic_note: "Pertemuan 2: Energi",
          records: [
            { student_id: studentA1Id, status: "HADIR" },
            { student_id: studentA2Id, status: "ALPA" },
          ],
        },
        { cookie: teacherACookie }
      )
    );
    expect(att2Res.status).toBe(201);
    const att2SessionId = ((await att2Res.json()) as { data: { session: { id: string } } }).data
      .session.id;

    // Verify GET /attendance, GET /attendance/sessions, GET/PATCH /attendance/sessions/:id
    const attListRes = await attendanceGet(
      new Request(
        `http://localhost:3000/api/v1/attendance?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(attListRes.status).toBe(200);
    const attListData = (
      (await attListRes.json()) as {
        data: {
          sessions: Array<{ id: string }>;
          student_summaries: Array<{
            student_id: string;
            hadir: number;
            alpa: number;
            total_meetings: number;
            attendance_pct: number | null;
          }>;
        };
      }
    ).data;
    expect(attListData.sessions).toHaveLength(2);
    const attS1 = attListData.student_summaries.find((s) => s.student_id === studentA1Id)!;
    const attS2 = attListData.student_summaries.find((s) => s.student_id === studentA2Id)!;
    expect(attS1.attendance_pct).toBe(100);
    expect(attS2.hadir).toBe(1);
    expect(attS2.alpa).toBe(1);
    expect(attS2.attendance_pct).toBe(50);

    const attSesGetRes = await attendanceSessionGet(
      new Request(`http://localhost:3000/api/v1/attendance/sessions/${att1SessionId}`, {
        method: "GET",
        headers: { cookie: teacherACookie },
      }),
      { params: Promise.resolve({ id: att1SessionId }) }
    );
    expect(attSesGetRes.status).toBe(200);

    const attSesPatchRes = await attendanceSessionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/attendance/sessions/${att2SessionId}`,
        "PATCH",
        { topic_note: "Pertemuan 2: Energi Kinetik" },
        { cookie: teacherACookie }
      ),
      { params: Promise.resolve({ id: att2SessionId }) }
    );
    expect(attSesPatchRes.status).toBe(200);

    // Also verify GET /attendance/sessions list route
    const attSessionsListRes = await attendanceSessionsGet(
      new Request(`http://localhost:3000/api/v1/attendance/sessions?classroom_id=${classroomAId}`, {
        method: "GET",
        headers: { cookie: teacherACookie },
      })
    );
    expect(attSessionsListRes.status).toBe(200);

    // 5. Verify Gradebook Grid reflects overwritten exam score (100) + attendance %
    // Student 1: (80*2 + 100*3) / 5 = (160 + 300)/5 = 92 (TUNTAS), attendance 100%
    // Student 2: (60*2 + 50*3) / 5 = (120 + 150)/5 = 54 (REMEDIAL), attendance 50%
    const finalGridRes = await gradebookGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(finalGridRes.status).toBe(200);
    const finalGrid = (
      (await finalGridRes.json()) as {
        data: {
          students: Array<{
            student_id: string;
            weighted_average: number | null;
            kktp_status: string;
            competency_description: string;
            attendance_summary: { attendance_pct: number | null };
          }>;
        };
      }
    ).data;
    const fgS1 = finalGrid.students.find((s) => s.student_id === studentA1Id)!;
    const fgS2 = finalGrid.students.find((s) => s.student_id === studentA2Id)!;
    expect(fgS1.weighted_average).toBe(92);
    expect(fgS1.kktp_status).toBe("TUNTAS");
    expect(fgS1.attendance_summary.attendance_pct).toBe(100);
    expect(fgS1.competency_description).toContain("sangat baik");
    expect(fgS2.weighted_average).toBe(54);
    expect(fgS2.kktp_status).toBe("REMEDIAL");
    expect(fgS2.attendance_summary.attendance_pct).toBe(50);
    expect(fgS2.competency_description).toContain("remedial");

    // 6. Gradebook Excel Export (erapor & full) + Formula Injection Escaping verification
    const eraporRes = await gradebookExportGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook/export?classroom_id=${classroomAId}&subject_id=${subjectAId}&format=erapor`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(eraporRes.status).toBe(200);
    const eraporBuf = Buffer.from(await eraporRes.arrayBuffer());
    expect(eraporBuf.subarray(0, 2).toString("ascii")).toBe("PK");

    const fullExportRes = await gradebookExportGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook/export?classroom_id=${classroomAId}&subject_id=${subjectAId}&format=full`,
        { method: "GET", headers: { cookie: teacherACookie } }
      )
    );
    expect(fullExportRes.status).toBe(200);
    const fullExportBuf = Buffer.from(await fullExportRes.arrayBuffer());
    expect(fullExportBuf.subarray(0, 2).toString("ascii")).toBe("PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fullExportBuf as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
    const recapSheet = wb.getWorksheet("Rekap Buku Nilai")!;
    expect(extractCellString(recapSheet.getRow(7).getCell(4).value)).toContain("'=UH 1 Revisi");

    const exportedNames: string[] = [];
    const exportedNis: string[] = [];
    recapSheet.eachRow((row, rowNumber) => {
      if (rowNumber >= 8) {
        exportedNis.push(extractCellString(row.getCell(2).value));
        exportedNames.push(extractCellString(row.getCell(3).value));
      }
    });
    expect(exportedNames).toContain("'=cmd|' /C calc'!A0");
    expect(exportedNis).toContain(`'+2026002-${runSuffix}`);

    const notesSheet = wb.getWorksheet("Catatan Penilaian")!;
    const noteValues: string[] = [];
    notesSheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        noteValues.push(extractCellString(row.getCell(6).value));
      }
    });
    expect(noteValues).toContain("'-Catatan aman");
    expect(noteValues).toContain("'@Perlu remedial");

    // 7. Delete extra column & attendance session cleanly
    const delAttRes = await attendanceSessionDelete(
      new Request(`http://localhost:3000/api/v1/attendance/sessions/${att2SessionId}`, {
        method: "DELETE",
        headers: { cookie: teacherACookie },
      }),
      { params: Promise.resolve({ id: att2SessionId }) }
    );
    expect(delAttRes.status).toBe(200);

    const delColRes = await gradebookColDelete(
      new Request(`http://localhost:3000/api/v1/gradebook/columns/${col1Id}`, {
        method: "DELETE",
        headers: { cookie: teacherACookie },
      }),
      { params: Promise.resolve({ colId: col1Id }) }
    );
    expect(delColRes.status).toBe(200);

    // 8. Role & Cross-tenant guards
    const procGradebookRes = await gradebookGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: proctorACookie } }
      )
    );
    expect(procGradebookRes.status).toBe(403);

    const crossGradebookRes = await gradebookGet(
      new Request(
        `http://localhost:3000/api/v1/gradebook?classroom_id=${classroomAId}&subject_id=${subjectAId}`,
        { method: "GET", headers: { cookie: teacherBCookie } }
      )
    );
    expect(crossGradebookRes.status).toBe(404);
  }, 60_000);
});
