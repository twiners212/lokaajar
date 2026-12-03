import "./helpers/test-env";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { GET as membersGet } from "@/app/api/v1/tenant/members/route";
import { PATCH as memberPatch } from "@/app/api/v1/tenant/members/[id]/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, getSqlClient, withTenantContext } from "@/db";
import {
  academicYears,
  classrooms,
  curriculumCpReferences,
  students,
  subjects,
  subscriptionPlans,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { seedSystemData } from "@/db/seeds/system-seed";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7 } from "@/lib/uuid";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  expectPgRejection,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

describe("TEST-003: Multi-Tenant FORCE RLS Isolation, NOBYPASSRLS, Audit Immutability & Coexistence (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
  });

  afterAll(async () => {
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("verifies runtime role NOBYPASSRLS, isolated __drizzle_migrations, and zero write privileges on public/auth", async () => {
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const roles = await migrationHandle.client<
        { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[]
      >`
        SELECT rolname, rolsuper, rolbypassrls
        FROM pg_catalog.pg_roles
        WHERE rolname = 'lokaajar_app'
      `;
      expect(roles).toHaveLength(1);
      expect(roles[0]?.rolsuper).toBe(false);
      expect(roles[0]?.rolbypassrls).toBe(false);

      const privileges = await migrationHandle.client<
        {
          public_create: boolean;
          auth_usage: boolean;
          auth_create: boolean;
          test_usage: boolean;
        }[]
      >`
        SELECT
          has_schema_privilege('lokaajar_app', 'public', 'CREATE') AS public_create,
          CASE
            WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth')
              THEN has_schema_privilege('lokaajar_app', 'auth', 'USAGE')
            ELSE false
          END AS auth_usage,
          CASE
            WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth')
              THEN has_schema_privilege('lokaajar_app', 'auth', 'CREATE')
            ELSE false
          END AS auth_create,
          has_schema_privilege('lokaajar_app', 'lokaajar_test', 'USAGE') AS test_usage
      `;
      expect(privileges[0]?.public_create).toBe(false);
      expect(privileges[0]?.auth_usage).toBe(false);
      expect(privileges[0]?.auth_create).toBe(false);
      expect(privileges[0]?.test_usage).toBe(true);

      const migrationTables = await migrationHandle.client<
        { schemaname: string; tablename: string }[]
      >`
        SELECT schemaname, tablename
        FROM pg_catalog.pg_tables
        WHERE tablename = '__drizzle_migrations'
          AND schemaname IN ('lokaajar_test', 'public')
      `;
      expect(migrationTables.some((t) => t.schemaname === "lokaajar_test")).toBe(true);
      expect(migrationTables.some((t) => t.schemaname === "public")).toBe(false);

      // Verify ENABLE + FORCE ROW LEVEL SECURITY on all 8 Group C tenant-scoped tables
      const rlsFlags = await migrationHandle.client<
        { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
      >`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_catalog.pg_class c
        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'lokaajar_test'
          AND c.relkind = 'r'
          AND c.relname IN (
            'tenants',
            'tenant_memberships',
            'academic_years',
            'classrooms',
            'subjects',
            'students',
            'tenant_subscriptions',
            'tenant_audit_logs'
          )
        ORDER BY c.relname
      `;
      expect(rlsFlags).toHaveLength(8);
      for (const row of rlsFlags) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }

      // Verify idempotent system seed and read-only Group A privileges for runtime role
      const firstCount = await migrationHandle.db.select().from(subscriptionPlans);
      const firstCp = await migrationHandle.db.select().from(curriculumCpReferences);
      await seedSystemData(migrationHandle.db);
      const secondCount = await migrationHandle.db.select().from(subscriptionPlans);
      const secondCp = await migrationHandle.db.select().from(curriculumCpReferences);
      expect(firstCount).toHaveLength(4);
      expect(secondCount).toHaveLength(4);
      expect(secondCp.length).toBe(firstCp.length);
      expect(firstCp.length).toBeGreaterThanOrEqual(20);
    } finally {
      await migrationHandle.close();
    }

    // Runtime role can read Group A, but cannot mutate Group A tables
    const runtimeDb = getDb();
    const runtimePlans = await runtimeDb.select().from(subscriptionPlans);
    expect(runtimePlans).toHaveLength(4);
    const runtimeCpRefs = await runtimeDb.select().from(curriculumCpReferences);
    expect(runtimeCpRefs.length).toBeGreaterThanOrEqual(20);

    await expect(
      runtimeDb.insert(subscriptionPlans).values({
        id: generateUuidV7(),
        code: "TRIAL",
        name: "Unauthorized",
        price_monthly_idr: 0,
        price_yearly_idr: 0,
        max_teachers: 1,
        monthly_ai_units: 0,
        max_concurrent_exam: 1,
      })
    ).rejects.toThrow();

    await expect(
      runtimeDb.insert(curriculumCpReferences).values({
        id: generateUuidV7(),
        regulation_code: "PERMENDIKDASMEN_13_2025",
        education_level: "SMP",
        phase: "D",
        subject_name: "Unauthorized",
        element_name: "Unauthorized",
        cp_text: "Unauthorized",
        graduate_dimensions: {
          framework: "PERMENDIKDASMEN_13_2025",
          all_dimensions: [],
          recommended_codes: [],
        },
        version: "2025.1",
      })
    ).rejects.toThrow();
  }, 30_000);

  it("enforces fail-closed FORCE RLS, cross-tenant isolation, append-only audit logs, and Right to Erasure", async () => {
    const emailA = `tenant-a-${runSuffix}@test.lokaajar.id`;
    const emailB = `tenant-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA, emailB);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMP Tenant Alpha",
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Alpha",
        admin_email: emailA,
        password: "AlphaPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: {
        tenant: { id: string };
        membership: { id: string };
        academic_year: { id: string };
      };
    };
    const tenantAId = regABody.data.tenant.id;
    const membershipAId = regABody.data.membership.id;
    const yearAId = regABody.data.academic_year.id;
    createdTenantIds.push(tenantAId);

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMP Tenant Beta",
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Beta",
        admin_email: emailB,
        password: "BetaPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as {
      data: {
        tenant: { id: string };
        membership: { id: string };
        academic_year: { id: string };
      };
    };
    const tenantBId = regBBody.data.tenant.id;
    const yearBId = regBBody.data.academic_year.id;
    createdTenantIds.push(tenantBId);
    const cookieB = extractSessionCookieHeader(regBRes.headers.getSetCookie());

    // Populate classrooms, subjects, and students inside Tenant A and Tenant B
    const classroomAId = generateUuidV7();
    const subjectAId = generateUuidV7();
    const studentAId = generateUuidV7();
    await withTenantContext(tenantAId, async (tx) => {
      await tx.insert(classrooms).values({
        id: classroomAId,
        tenant_id: tenantAId,
        academic_year_id: yearAId,
        name: "VIII A",
        grade_level: "8",
        phase: "D",
      });
      await tx.insert(subjects).values({
        id: subjectAId,
        tenant_id: tenantAId,
        code: "IPA",
        name: "Ilmu Pengetahuan Alam",
      });
      await tx.insert(students).values({
        id: studentAId,
        tenant_id: tenantAId,
        classroom_id: classroomAId,
        full_name: "Siswa Alpha Rahasia",
        student_number: `NIS-A-${runSuffix}`,
        gender: "L",
      });
    });

    const classroomBId = generateUuidV7();
    const subjectBId = generateUuidV7();
    const studentBId = generateUuidV7();
    await withTenantContext(tenantBId, async (tx) => {
      await tx.insert(classrooms).values({
        id: classroomBId,
        tenant_id: tenantBId,
        academic_year_id: yearBId,
        name: "VIII B",
        grade_level: "8",
        phase: "D",
      });
      await tx.insert(subjects).values({
        id: subjectBId,
        tenant_id: tenantBId,
        code: "MTK",
        name: "Matematika",
      });
      await tx.insert(students).values({
        id: studentBId,
        tenant_id: tenantBId,
        classroom_id: classroomBId,
        full_name: "Siswa Beta",
        student_number: `NIS-B-${runSuffix}`,
        gender: "P",
      });
    });

    // 1. Fail-closed verification: querying ALL 8 Group C tables without SET LOCAL app.current_tenant_id returns 0 rows
    const runtimeDb = getDb();
    await expect(withTenantContext("invalid-uuid", async () => "unreachable")).rejects.toThrow(
      /Fail-closed/
    );
    await expect(withTenantContext("", async () => "unreachable")).rejects.toThrow(/Fail-closed/);

    expect(await runtimeDb.select().from(tenants)).toHaveLength(0);
    expect(await runtimeDb.select().from(tenantMemberships)).toHaveLength(0);
    expect(await runtimeDb.select().from(academicYears)).toHaveLength(0);
    expect(await runtimeDb.select().from(classrooms)).toHaveLength(0);
    expect(await runtimeDb.select().from(subjects)).toHaveLength(0);
    expect(await runtimeDb.select().from(students)).toHaveLength(0);
    expect(await runtimeDb.select().from(tenantSubscriptions)).toHaveLength(0);
    expect(await runtimeDb.select().from(tenantAuditLogs)).toHaveLength(0);

    // Direct INSERT without tenant context fails RLS
    await expect(
      runtimeDb.insert(subjects).values({
        id: generateUuidV7(),
        tenant_id: tenantAId,
        code: "HACK",
        name: "Injected Subject",
      })
    ).rejects.toThrow();

    // 2. Cross-tenant isolation inside Tenant B's withTenantContext
    await withTenantContext(tenantBId, async (tx) => {
      const visibleTenants = await tx.select().from(tenants);
      expect(visibleTenants.map((t) => t.id)).toEqual([tenantBId]);

      const visibleMemberships = await tx.select().from(tenantMemberships);
      expect(visibleMemberships.every((m) => m.tenant_id === tenantBId)).toBe(true);

      const visibleYears = await tx.select().from(academicYears);
      expect(visibleYears.every((y) => y.tenant_id === tenantBId)).toBe(true);

      const visibleClassrooms = await tx.select().from(classrooms);
      expect(visibleClassrooms.map((c) => c.id)).toEqual([classroomBId]);

      const visibleSubjects = await tx.select().from(subjects);
      expect(visibleSubjects.map((s) => s.id)).toEqual([subjectBId]);

      const visibleStudents = await tx.select().from(students);
      expect(visibleStudents.map((s) => s.id)).toEqual([studentBId]);

      const visibleSubs = await tx.select().from(tenantSubscriptions);
      expect(visibleSubs.every((s) => s.tenant_id === tenantBId)).toBe(true);

      const visibleAudits = await tx.select().from(tenantAuditLogs);
      expect(visibleAudits.every((l) => l.tenant_id === tenantBId)).toBe(true);

      // Cross-tenant UPDATE / DELETE targeting Tenant A IDs affects 0 rows
      const updatedCross = await tx
        .update(students)
        .set({ full_name: "PWNED" })
        .where(eq(students.id, studentAId))
        .returning({ id: students.id });
      expect(updatedCross).toHaveLength(0);

      const deletedCross = await tx
        .delete(students)
        .where(eq(students.id, studentAId))
        .returning({ id: students.id });
      expect(deletedCross).toHaveLength(0);
    });

    // Cross-tenant INSERT spoofing Tenant A's tenant_id is rejected by RLS WITH CHECK
    await expectPgRejection(
      withTenantContext(tenantBId, async (tx) =>
        tx.insert(subjects).values({
          id: generateUuidV7(),
          tenant_id: tenantAId,
          code: "SPOOF",
          name: "Spoofed Subject",
        })
      ),
      /row-level security/
    );

    // Confirm app.current_tenant_id did NOT leak outside transaction on Supavisor connection
    const sqlClient = getSqlClient();
    const settingRows = await sqlClient<{ current_tenant: string | null }[]>`
      SELECT nullif(current_setting('app.current_tenant_id', true), '') AS current_tenant
    `;
    expect(settingRows[0]?.current_tenant).toBeNull();

    // 3. API-level cross-tenant isolation: Tenant B Admin cannot view or modify Tenant A's membership
    const membersBRes = await membersGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/members", "GET", undefined, {
        cookie: cookieB,
      })
    );
    expect(membersBRes.status).toBe(200);
    const membersBBody = (await membersBRes.json()) as {
      data: { members: Array<{ id: string }> };
    };
    expect(membersBBody.data.members.some((m) => m.id === membershipAId)).toBe(false);

    const crossPatchRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${membershipAId}`,
        "PATCH",
        { is_active: false },
        { cookie: cookieB }
      ),
      { params: Promise.resolve({ id: membershipAId }) }
    );
    expect(crossPatchRes.status).toBe(404);

    // 4. Audit log append-only immutability (runtime role AND migration owner role)
    await expect(
      withTenantContext(tenantAId, async (tx) =>
        tx
          .update(tenantAuditLogs)
          .set({ action: "TAMPERED" })
          .where(eq(tenantAuditLogs.tenant_id, tenantAId))
      )
    ).rejects.toThrow();

    await expect(
      withTenantContext(tenantAId, async (tx) =>
        tx.delete(tenantAuditLogs).where(eq(tenantAuditLogs.tenant_id, tenantAId))
      )
    ).rejects.toThrow();

    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      await expectPgRejection(
        migrationHandle.db
          .update(tenantAuditLogs)
          .set({ action: "OWNER_TAMPER" })
          .where(eq(tenantAuditLogs.tenant_id, tenantAId)),
        /append-only/
      );

      await expectPgRejection(
        migrationHandle.db.delete(tenantAuditLogs).where(eq(tenantAuditLogs.tenant_id, tenantAId)),
        /append-only/
      );
    } finally {
      await migrationHandle.close();
    }

    // 5. Right to Erasure: deleting Tenant A cascades cleanly across all Group C tables while leaving Tenant B untouched
    await withTenantContext(tenantAId, async (tx) => {
      const deleted = await tx
        .delete(tenants)
        .where(eq(tenants.id, tenantAId))
        .returning({ id: tenants.id });
      expect(deleted).toHaveLength(1);
    });

    const verifyHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      expect(
        await verifyHandle.db.select().from(tenants).where(eq(tenants.id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db
          .select()
          .from(tenantAuditLogs)
          .where(eq(tenantAuditLogs.tenant_id, tenantAId))
      ).toHaveLength(0);
      expect(
        await verifyHandle.db.select().from(students).where(eq(students.tenant_id, tenantAId))
      ).toHaveLength(0);

      // Tenant B remains 100% intact
      expect(
        await verifyHandle.db.select().from(tenants).where(eq(tenants.id, tenantBId))
      ).toHaveLength(1);
      expect(
        await verifyHandle.db.select().from(students).where(eq(students.tenant_id, tenantBId))
      ).toHaveLength(1);
    } finally {
      await verifyHandle.close();
    }
  }, 30_000);
});
