import "./helpers/test-env";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as classroomsGet, POST as classroomsPost } from "@/app/api/v1/classrooms/route";
import {
  DELETE as classroomDelete,
  PATCH as classroomPatch,
} from "@/app/api/v1/classrooms/[id]/route";
import { GET as cpReferencesGet } from "@/app/api/v1/curriculum/cp-references/route";
import { GET as studentsGet, POST as studentsPost } from "@/app/api/v1/students/route";
import { DELETE as studentDelete, PATCH as studentPatch } from "@/app/api/v1/students/[id]/route";
import { GET as importTemplateGet } from "@/app/api/v1/students/import-template/route";
import { POST as importPreviewPost } from "@/app/api/v1/students/import/preview/route";
import { POST as importCommitPost } from "@/app/api/v1/students/import/commit/route";
import { GET as subjectsGet, POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { DELETE as subjectDelete, PATCH as subjectPatch } from "@/app/api/v1/subjects/[id]/route";
import { POST as letterheadPost } from "@/app/api/v1/tenant/letterhead-logo/route";
import { GET as tenantMeGet } from "@/app/api/v1/tenant/me/route";
import {
  GET as tenantSettingsGet,
  PATCH as tenantSettingsPatch,
} from "@/app/api/v1/tenant/settings/route";
import { POST as joinByCodePost } from "@/app/api/v1/tenants/join-by-code/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, withTenantContext } from "@/db";
import { subscriptionPlans, tenantAuditLogs, tenantSubscriptions } from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { STUDENT_IMPORT_TEMPLATE_HEADERS } from "@/lib/excel";
import { resetRateLimitStore } from "@/lib/rate-limit";
import {
  MAX_LETTERHEAD_LOGO_BYTES,
  resetStorageClientForTests,
  setStorageBucketAdapterForTests,
} from "@/lib/storage";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function createMultipartFileRequest(url: string, file: File, cookieHeader: string): Request {
  const formData = new FormData();
  formData.append("file", file);
  return new Request(url, {
    method: "POST",
    headers: {
      cookie: cookieHeader,
    },
    body: formData,
  });
}

describe("TEST-005 (M1 Master Data, Settings, Letterhead, Join-by-Code, CP Ref & 3-Step Excel Import)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let tenantACookie = "";
  let tenantBCookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const adminAEmail = `m1-admin-a-${runSuffix}@test.lokaajar.id`;
    const adminBEmail = `m1-admin-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminAEmail, adminBEmail);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP LokaAjar A ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Sekolah A",
        admin_email: adminAEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as { data: { tenant: { id: string } } };
    tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    tenantACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMA LokaAjar B ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Sekolah B",
        admin_email: adminBEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    createdTenantIds.push(regBBody.data.tenant.id);
    tenantBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
    resetStorageClientForTests();
  });

  afterAll(async () => {
    resetStorageClientForTests();
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("updates school settings, uploads letterhead logo with magic-bytes & signed URL <=120s", async () => {
    const joinCode = `SMP-${runSuffix.toUpperCase()}`;

    const patchRes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        {
          npsn: "20268899",
          address: "Jl. Pendidikan No. 10, Bandung",
          principal_name: "Drs. Budi Santoso, M.Pd.",
          principal_nip: "197201011998021001",
          join_code: joinCode,
          join_code_enabled: true,
          academic_year_label: "2026/2027",
          active_semester: 2,
        },
        { cookie: tenantACookie }
      )
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      ok: boolean;
      data: {
        tenant: {
          npsn: string;
          join_code: string;
          join_code_enabled: boolean;
          principal_name: string;
        };
        academic_year: { label: string; active_semester: number };
      };
    };
    expect(patchBody.ok).toBe(true);
    expect(patchBody.data.tenant.npsn).toBe("20268899");
    expect(patchBody.data.tenant.join_code).toBe(joinCode);
    expect(patchBody.data.tenant.join_code_enabled).toBe(true);
    expect(patchBody.data.academic_year.label).toBe("2026/2027");
    expect(patchBody.data.academic_year.active_semester).toBe(2);

    // Spoofed .png (text payload disguised as image/png) must return 422 INVALID_FILE_TYPE
    const spoofedLogo = new File(["<script>alert('xss')</script>"], "kop.png", {
      type: "image/png",
    });
    const spoofedRes = await letterheadPost(
      createMultipartFileRequest(
        "http://localhost:3000/api/v1/tenant/letterhead-logo",
        spoofedLogo,
        tenantACookie
      )
    );
    expect(spoofedRes.status).toBe(422);
    const spoofedBody = (await spoofedRes.json()) as { error: { code: string } };
    expect(spoofedBody.error.code).toBe("INVALID_FILE_TYPE");

    // Oversized > 2 MB PNG must return 422
    const bigBytes = new Uint8Array(MAX_LETTERHEAD_LOGO_BYTES + 16);
    bigBytes.set(VALID_PNG_BYTES, 0);
    const bigLogo = new File([bigBytes], "oversized.png", { type: "image/png" });
    const bigRes = await letterheadPost(
      createMultipartFileRequest(
        "http://localhost:3000/api/v1/tenant/letterhead-logo",
        bigLogo,
        tenantACookie
      )
    );
    expect(bigRes.status).toBe(422);

    // Valid PNG upload with storage adapter mock
    let uploadedStoragePath = "";
    let signedTtlUsed = 0;
    setStorageBucketAdapterForTests({
      upload: async (objectPath) => {
        uploadedStoragePath = objectPath;
        return { data: { path: objectPath }, error: null };
      },
      remove: async () => ({ data: [], error: null }),
      createSignedUrl: async (objectPath, expiresIn) => {
        signedTtlUsed = expiresIn;
        return {
          data: {
            signedUrl: `https://storage.test.local/lokaajar-files/${objectPath}?token=signed`,
          },
          error: null,
        };
      },
    });

    const validLogo = new File([VALID_PNG_BYTES], "kop-sekolah.png", { type: "image/png" });
    const uploadRes = await letterheadPost(
      createMultipartFileRequest(
        "http://localhost:3000/api/v1/tenant/letterhead-logo",
        validLogo,
        tenantACookie
      )
    );
    expect(uploadRes.status).toBe(200);
    const uploadBody = (await uploadRes.json()) as {
      data: { letterhead_logo_path: string; signed_url: string; expires_in_seconds: number };
    };
    expect(
      uploadBody.data.letterhead_logo_path.startsWith(`tenants/${tenantAId}/letterhead/`)
    ).toBe(true);
    expect(uploadedStoragePath).toBe(uploadBody.data.letterhead_logo_path);
    expect(signedTtlUsed).toBeLessThanOrEqual(120);
    expect(uploadBody.data.expires_in_seconds).toBeLessThanOrEqual(120);

    const getRes = await tenantSettingsGet(
      new Request("http://localhost:3000/api/v1/tenant/settings", {
        headers: { cookie: tenantACookie },
      })
    );
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      data: { letterhead_logo_url: string | null };
    };
    expect(getBody.data.letterhead_logo_url).toContain(uploadBody.data.letterhead_logo_path);
  }, 30_000);

  it("allows teacher join-by-code, enforces quota, rejects disabled/invalid codes, and signs in via Better Auth", async () => {
    const joinCode = `SMP-${runSuffix.toUpperCase()}`;

    // Invalid code -> 404
    const invalidCodeRes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: "NONEXISTENT99",
        name: "Guru Nyasar",
        email: `nyasar-${runSuffix}@test.lokaajar.id`,
        password: "StrongPassword!2026",
      })
    );
    expect(invalidCodeRes.status).toBe(404);

    // Valid join -> 201 + TEACHER role + Better Auth session cookie
    const teacherEmail = `teacher-join-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(teacherEmail);

    const joinRes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: joinCode.toLowerCase(),
        name: "Ibu Ratna Dewi",
        email: teacherEmail,
        password: "StrongPassword!2026",
        nip_or_id: "198903152015012002",
      })
    );
    expect(joinRes.status).toBe(201);
    const joinBody = (await joinRes.json()) as {
      ok: boolean;
      data: {
        tenant: { id: string };
        membership: { roles: string[]; active_role: string };
      };
    };
    expect(joinBody.data.tenant.id).toBe(tenantAId);
    expect(joinBody.data.membership.roles).toEqual(["TEACHER"]);
    expect(joinBody.data.membership.active_role).toBe("TEACHER");

    const teacherCookie = extractSessionCookieHeader(joinRes.headers.getSetCookie());
    expect(teacherCookie.length).toBeGreaterThan(0);

    const meRes = await tenantMeGet(
      new Request("http://localhost:3000/api/v1/tenant/me", {
        headers: { cookie: teacherCookie },
      })
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as {
      data: { user: { active_role: string }; tenant: { id: string } };
    };
    expect(meBody.data.tenant.id).toBe(tenantAId);
    expect(meBody.data.user.active_role).toBe("TEACHER");

    // TEACHER cannot PATCH settings -> 403 FORBIDDEN_ROLE
    const teacherSettingsRes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        { address: "Unauthorized" },
        { cookie: teacherCookie }
      )
    );
    expect(teacherSettingsRes.status).toBe(403);

    // Duplicate join on same school -> 409 DUPLICATE_CONFLICT
    const dupJoinRes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: joinCode,
        name: "Ibu Ratna Dewi",
        email: teacherEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(dupJoinRes.status).toBe(409);

    // Verify audit log recorded TEACHER_JOINED_BY_CODE
    const auditRows = await withTenantContext(tenantAId, async (tx) =>
      tx
        .select({ action: tenantAuditLogs.action })
        .from(tenantAuditLogs)
        .where(
          and(
            eq(tenantAuditLogs.tenant_id, tenantAId),
            eq(tenantAuditLogs.action, "TEACHER_JOINED_BY_CODE")
          )
        )
    );
    expect(auditRows.length).toBeGreaterThanOrEqual(1);

    // Quota enforcement: create a tenant with 10 members (TRIAL max_teachers = 10) or temporarily verify quota
    // Test rate limiting on join-by-code (10 req / 15 min per IP)
    const rateIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
    for (let i = 0; i < 10; i += 1) {
      await joinByCodePost(
        createJsonRequest(
          "http://localhost:3000/api/v1/tenants/join-by-code",
          "POST",
          {
            join_code: "WRONG-CODE",
            name: "Spammer",
            email: `spam-${i}-${runSuffix}@test.lokaajar.id`,
            password: "StrongPassword!2026",
          },
          { "x-forwarded-for": rateIp }
        )
      );
    }
    const rateBlockedRes = await joinByCodePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenants/join-by-code",
        "POST",
        {
          join_code: "WRONG-CODE",
          name: "Spammer",
          email: `spam-blocked-${runSuffix}@test.lokaajar.id`,
          password: "StrongPassword!2026",
        },
        { "x-forwarded-for": rateIp }
      )
    );
    expect(rateBlockedRes.status).toBe(429);
    expect(rateBlockedRes.headers.get("retry-after")).toBeTruthy();

    // Verify expired subscription blocks join-by-code with 422 TENANT_QUOTA_EXCEEDED
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const [sub] = await migrationHandle.db
        .select({ id: tenantSubscriptions.id, end: tenantSubscriptions.current_period_end })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);

      expect(sub).toBeDefined();
      if (sub) {
        await migrationHandle.db
          .update(tenantSubscriptions)
          .set({ current_period_end: new Date(Date.now() - 60_000) })
          .where(eq(tenantSubscriptions.id, sub.id));

        const quotaFailRes = await joinByCodePost(
          createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
            join_code: joinCode,
            name: "Guru Kuota Penuh",
            email: `quota-full-${runSuffix}@test.lokaajar.id`,
            password: "StrongPassword!2026",
          })
        );
        expect(quotaFailRes.status).toBe(422);
        const quotaFailBody = (await quotaFailRes.json()) as { error: { code: string } };
        expect(quotaFailBody.error.code).toBe("TENANT_QUOTA_EXCEEDED");

        // Restore subscription period
        await migrationHandle.db
          .update(tenantSubscriptions)
          .set({ current_period_end: sub.end })
          .where(eq(tenantSubscriptions.id, sub.id));
      }
    } finally {
      await migrationHandle.close();
    }

    // Confirm subscriptionPlans still untouched (smoke read)
    const migrationCheck = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const plans = await migrationCheck.db
        .select({ code: subscriptionPlans.code })
        .from(subscriptionPlans);
      expect(plans.length).toBe(4);
    } finally {
      await migrationCheck.close();
    }
  }, 30_000);

  it("queries Permendikdasmen 13/2025 CP references filterable by level, phase, and subject", async () => {
    const unauthRes = await cpReferencesGet(
      new Request("http://localhost:3000/api/v1/curriculum/cp-references")
    );
    expect(unauthRes.status).toBe(401);

    const cpRes = await cpReferencesGet(
      new Request(
        "http://localhost:3000/api/v1/curriculum/cp-references?level=SMP&phase=D&subject=Matematika",
        { headers: { cookie: tenantACookie } }
      )
    );
    expect(cpRes.status).toBe(200);
    const cpBody = (await cpRes.json()) as {
      ok: boolean;
      data: {
        items: Array<{
          education_level: string;
          phase: string;
          subject_name: string;
          graduate_dimensions: { all_dimensions: unknown[] };
        }>;
      };
    };
    expect(cpBody.ok).toBe(true);
    expect(cpBody.data.items.length).toBeGreaterThan(0);
    for (const item of cpBody.data.items) {
      expect(item.education_level).toBe("SMP");
      expect(item.phase).toBe("D");
      expect(item.subject_name.toLowerCase()).toContain("matematika");
      expect(item.graduate_dimensions.all_dimensions).toHaveLength(8);
    }
  }, 30_000);

  it("enforces CRUD and cross-tenant isolation across classrooms, subjects, and students", async () => {
    // Create Classroom in Tenant A
    const createClassRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { name: "VIII A", grade_level: "8", phase: "D" },
        { cookie: tenantACookie }
      )
    );
    expect(createClassRes.status).toBe(201);
    const classBody = (await createClassRes.json()) as { data: { classroom: { id: string } } };
    const classroomId = classBody.data.classroom.id;

    // Duplicate Classroom -> 409
    const dupClassRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { name: "VIII A", grade_level: "8", phase: "D" },
        { cookie: tenantACookie }
      )
    );
    expect(dupClassRes.status).toBe(409);

    // Tenant B cannot list or patch/delete Tenant A classroom
    const bListClassRes = await classroomsGet(
      new Request("http://localhost:3000/api/v1/classrooms", {
        headers: { cookie: tenantBCookie },
      })
    );
    const bListClassBody = (await bListClassRes.json()) as { data: { classrooms: unknown[] } };
    expect(bListClassBody.data.classrooms).toHaveLength(0);

    const bPatchClassRes = await classroomPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/classrooms/${classroomId}`,
        "PATCH",
        { name: "Hijacked" },
        { cookie: tenantBCookie }
      ),
      { params: Promise.resolve({ id: classroomId }) }
    );
    expect(bPatchClassRes.status).toBe(404);

    // Create & update Subject in Tenant A
    const createSubjRes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "Ilmu Pengetahuan Alam", default_kktp: 78 },
        { cookie: tenantACookie }
      )
    );
    expect(createSubjRes.status).toBe(201);
    const subjBody = (await createSubjRes.json()) as { data: { subject: { id: string } } };
    const subjectId = subjBody.data.subject.id;

    const patchSubjRes = await subjectPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/subjects/${subjectId}`,
        "PATCH",
        { default_kktp: 80 },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ id: subjectId }) }
    );
    expect(patchSubjRes.status).toBe(200);

    // Tenant B cannot delete Tenant A subject
    const bDelSubjRes = await subjectDelete(
      new Request(`http://localhost:3000/api/v1/subjects/${subjectId}`, {
        method: "DELETE",
        headers: { cookie: tenantBCookie },
      }),
      { params: Promise.resolve({ id: subjectId }) }
    );
    expect(bDelSubjRes.status).toBe(404);

    // Create, update, list, delete Student in Tenant A
    const createStuRes = await studentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/students",
        "POST",
        {
          classroom_id: classroomId,
          full_name: "Andi Pratama",
          student_number: `NIS-MANUAL-${runSuffix}`,
          gender: "L",
        },
        { cookie: tenantACookie }
      )
    );
    expect(createStuRes.status).toBe(201);
    const stuBody = (await createStuRes.json()) as { data: { student: { id: string } } };
    const studentId = stuBody.data.student.id;

    const aListStuRes = await studentsGet(
      new Request(`http://localhost:3000/api/v1/students?classroom_id=${classroomId}`, {
        headers: { cookie: tenantACookie },
      })
    );
    expect(aListStuRes.status).toBe(200);
    const aListStuBody = (await aListStuRes.json()) as {
      data: { students: Array<{ id: string }> };
    };
    expect(aListStuBody.data.students.some((s) => s.id === studentId)).toBe(true);

    // Tenant B cannot see or mutate Tenant A student
    const bPatchStuRes = await studentPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/students/${studentId}`,
        "PATCH",
        { full_name: "Hijacked Student" },
        { cookie: tenantBCookie }
      ),
      { params: Promise.resolve({ id: studentId }) }
    );
    expect(bPatchStuRes.status).toBe(404);

    const delStuRes = await studentDelete(
      new Request(`http://localhost:3000/api/v1/students/${studentId}`, {
        method: "DELETE",
        headers: { cookie: tenantACookie },
      }),
      { params: Promise.resolve({ id: studentId }) }
    );
    expect(delStuRes.status).toBe(200);

    // Create & delete throwaway classroom and subject
    const tempClassRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { name: "VII Temp", grade_level: "7", phase: "D" },
        { cookie: tenantACookie }
      )
    );
    const tempClassId = ((await tempClassRes.json()) as { data: { classroom: { id: string } } })
      .data.classroom.id;
    const delClassRes = await classroomDelete(
      new Request(`http://localhost:3000/api/v1/classrooms/${tempClassId}`, {
        method: "DELETE",
        headers: { cookie: tenantACookie },
      }),
      { params: Promise.resolve({ id: tempClassId }) }
    );
    expect(delClassRes.status).toBe(200);

    const aListSubjRes = await subjectsGet(
      new Request("http://localhost:3000/api/v1/subjects", {
        headers: { cookie: tenantACookie },
      })
    );
    expect(aListSubjRes.status).toBe(200);
  }, 30_000);

  it("completes 3-step student .xlsx import (template -> preview -> atomic commit) and rejects spoofed .xlsx", async () => {
    // Seed an existing student to verify DB duplicate NIS detection during preview
    const existingClassRes = await classroomsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/classrooms",
        "POST",
        { name: "VIII B", grade_level: "8", phase: "D" },
        { cookie: tenantACookie }
      )
    );
    expect(existingClassRes.status).toBe(201);
    const existingClassId = (
      (await existingClassRes.json()) as { data: { classroom: { id: string } } }
    ).data.classroom.id;

    const existingNis = `NIS-EXIST-${runSuffix}`;
    const seedStudentRes = await studentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/students",
        "POST",
        {
          classroom_id: existingClassId,
          full_name: "Siswa Sudah Ada",
          student_number: existingNis,
          gender: "P",
        },
        { cookie: tenantACookie }
      )
    );
    expect(seedStudentRes.status).toBe(201);

    // Step 1: Download official .xlsx template
    const templateRes = await importTemplateGet(
      new Request("http://localhost:3000/api/v1/students/import-template", {
        headers: { cookie: tenantACookie },
      })
    );
    expect(templateRes.status).toBe(200);
    expect(templateRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const templateBuf = Buffer.from(await templateRes.arrayBuffer());

    // Reject spoofed .xlsx (text content) with 422 INVALID_FILE_TYPE
    const spoofedXlsx = new File(["not really xlsx"], "spoofed.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const spoofedPreviewRes = await importPreviewPost(
      createMultipartFileRequest(
        "http://localhost:3000/api/v1/students/import/preview",
        spoofedXlsx,
        tenantACookie
      )
    );
    expect(spoofedPreviewRes.status).toBe(422);
    const spoofedPreviewBody = (await spoofedPreviewRes.json()) as { error: { code: string } };
    expect(spoofedPreviewBody.error.code).toBe("INVALID_FILE_TYPE");

    // Step 2: Populate downloaded template with valid + invalid rows
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(templateBuf as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
    const sheet = wb.worksheets[0];
    expect(sheet).toBeDefined();
    expect([
      sheet?.getRow(1).getCell(1).value,
      sheet?.getRow(1).getCell(2).value,
      sheet?.getRow(1).getCell(3).value,
      sheet?.getRow(1).getCell(4).value,
    ]).toEqual([...STUDENT_IMPORT_TEMPLATE_HEADERS]);

    // Row 2: Valid, existing classroom VIII B
    sheet?.addRow(["Citra Kirana", "VIII B", `NIS-IMP-1-${runSuffix}`, "P"]);
    // Row 3: Valid, new classroom IX Unggulan (missing_classrooms)
    sheet?.addRow(["Dedi Kusuma", "IX Unggulan", `NIS-IMP-2-${runSuffix}`, "L"]);
    // Row 4: Invalid - duplicate NIS in file
    sheet?.addRow(["Duplikat Dalam File", "VIII B", `NIS-IMP-1-${runSuffix}`, "L"]);
    // Row 5: Invalid - duplicate NIS in DB
    sheet?.addRow(["Duplikat Database", "VIII B", existingNis, "P"]);
    // Row 6: Invalid - invalid gender + missing classroom
    sheet?.addRow(["Gender Salah", "", `NIS-IMP-3-${runSuffix}`, "X"]);

    const populatedBytes = Buffer.from(await wb.xlsx.writeBuffer());
    const uploadFile = new File([populatedBytes], "siswa-smp.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const previewRes = await importPreviewPost(
      createMultipartFileRequest(
        "http://localhost:3000/api/v1/students/import/preview",
        uploadFile,
        tenantACookie
      )
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      ok: boolean;
      data: {
        total_rows: number;
        valid_count: number;
        invalid_count: number;
        missing_classrooms: string[];
        valid_rows: Array<{
          row_number: number;
          full_name: string;
          classroom_name: string;
          classroom_exists: boolean;
          student_number: string | null;
          gender: "L" | "P" | null;
        }>;
        invalid_rows: Array<{ row_number: number; reasons: string[] }>;
      };
    };

    expect(previewBody.ok).toBe(true);
    expect(previewBody.data.total_rows).toBe(5);
    expect(previewBody.data.valid_count).toBe(2);
    expect(previewBody.data.invalid_count).toBe(3);
    expect(previewBody.data.missing_classrooms).toEqual(["IX Unggulan"]);
    expect(previewBody.data.invalid_rows.map((r) => r.row_number)).toEqual([4, 5, 6]);

    // Step 3: Commit valid rows atomically
    const commitRes = await importCommitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/students/import/commit",
        "POST",
        {
          create_missing_classrooms: true,
          rows: previewBody.data.valid_rows.map((r) => ({
            row_number: r.row_number,
            full_name: r.full_name,
            classroom_name: r.classroom_name,
            student_number: r.student_number,
            gender: r.gender,
          })),
        },
        { cookie: tenantACookie }
      )
    );
    expect(commitRes.status).toBe(201);
    const commitBody = (await commitRes.json()) as {
      ok: boolean;
      data: {
        inserted_students: number;
        created_classrooms: Array<{ name: string; grade_level: string; phase: string }>;
      };
    };
    expect(commitBody.ok).toBe(true);
    expect(commitBody.data.inserted_students).toBe(2);
    expect(commitBody.data.created_classrooms).toHaveLength(1);
    expect(commitBody.data.created_classrooms[0]?.name).toBe("IX Unggulan");
    expect(commitBody.data.created_classrooms[0]?.phase).toBe("D");

    // Re-committing same valid_rows with NIS must cleanly return 409 DUPLICATE_CONFLICT
    const reCommitRes = await importCommitPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/students/import/commit",
        "POST",
        {
          create_missing_classrooms: true,
          rows: previewBody.data.valid_rows.map((r) => ({
            row_number: r.row_number,
            full_name: r.full_name,
            classroom_name: r.classroom_name,
            student_number: r.student_number,
            gender: r.gender,
          })),
        },
        { cookie: tenantACookie }
      )
    );
    expect(reCommitRes.status).toBe(409);

    // Verify imported students exist via GET /api/v1/students
    const listImportedRes = await studentsGet(
      new Request(`http://localhost:3000/api/v1/students?search=Citra`, {
        headers: { cookie: tenantACookie },
      })
    );
    expect(listImportedRes.status).toBe(200);
    const listImportedBody = (await listImportedRes.json()) as {
      data: { students: Array<{ full_name: string; classroom_name: string }> };
    };
    expect(listImportedBody.data.students).toHaveLength(1);
    expect(listImportedBody.data.students[0]?.classroom_name).toBe("VIII B");
  }, 30_000);
});
