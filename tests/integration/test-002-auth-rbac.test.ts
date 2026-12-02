import "./helpers/test-env";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { GET as tenantMeGet } from "@/app/api/v1/tenant/me/route";
import { GET as membersGet, POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { PATCH as memberPatch } from "@/app/api/v1/tenant/members/[id]/route";
import { PATCH as tenantSettingsPatch } from "@/app/api/v1/tenant/settings/route";
import { POST as joinByCodePost } from "@/app/api/v1/tenants/join-by-code/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, withTenantContext } from "@/db";
import {
  authSessions,
  authUsers,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { and, eq } from "drizzle-orm";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

describe("TEST-002: Isolated Better Auth, 1-Email Multi-Role Switcher & Deactivated Membership (lokaajar_test)", () => {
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

  it("registers a tenant with auto 30-day trial (100 AI units) and enforces Zod strict & password policy", async () => {
    const weakRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Uji Lemah",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Uji",
        admin_email: `weak-${runSuffix}@test.lokaajar.id`,
        password: "password123",
      })
    );
    expect(weakRes.status).toBe(400);
    const weakBody = (await weakRes.json()) as { ok: boolean; error: { code: string } };
    expect(weakBody.ok).toBe(false);
    expect(weakBody.error.code).toBe("VALIDATION_ERROR");

    const unknownFieldRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Uji Strict",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Uji",
        admin_email: `strict-${runSuffix}@test.lokaajar.id`,
        password: "StrongPassword!2026",
        tenant_id: "01937c00-0000-7000-8000-000000000001",
      })
    );
    expect(unknownFieldRes.status).toBe(400);

    // Direct Better Auth /sign-up/email must stay disabled to prevent orphan users without tenants
    const directSignUpRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-up/email", "POST", {
        name: "Orphan User",
        email: `orphan-${runSuffix}@test.lokaajar.id`,
        password: "StrongPassword!2026",
      })
    );
    expect(directSignUpRes.ok).toBe(false);

    const adminEmail = `admin-trial-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminEmail);

    const regRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMP Negeri Uji 1",
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        npsn: "20261234",
        admin_name: "Kepala Sekolah Uji",
        admin_email: adminEmail,
        password: "StrongPassword!2026",
      })
    );

    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      ok: boolean;
      data: {
        tenant: { id: string; status: string };
        membership: { roles: string[]; active_role: string; is_active: boolean };
        academic_year: { is_current: boolean };
        subscription: {
          plan_code: string;
          billing_cycle: string;
          ai_units_balance: number;
          auto_renew: boolean;
          current_period_start: string;
          current_period_end: string;
        };
      };
    };

    expect(regBody.ok).toBe(true);
    createdTenantIds.push(regBody.data.tenant.id);

    expect(regBody.data.tenant.status).toBe("ACTIVE");
    expect(regBody.data.membership.roles).toEqual(["SCHOOL_ADMIN"]);
    expect(regBody.data.membership.active_role).toBe("SCHOOL_ADMIN");
    expect(regBody.data.academic_year.is_current).toBe(true);

    expect(regBody.data.subscription.plan_code).toBe("TRIAL");
    expect(regBody.data.subscription.billing_cycle).toBe("TRIAL");
    expect(regBody.data.subscription.ai_units_balance).toBe(100);
    expect(regBody.data.subscription.auto_renew).toBe(false);

    const startMs = Date.parse(regBody.data.subscription.current_period_start);
    const endMs = Date.parse(regBody.data.subscription.current_period_end);
    const diffDays = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000));
    expect(diffDays).toBe(30);

    const setCookies = regRes.headers.getSetCookie();
    expect(setCookies.length).toBeGreaterThan(0);
    expect(setCookies.some((c) => c.includes("HttpOnly") && c.includes("SameSite=Lax"))).toBe(true);

    // Duplicate email rejected with 409 DUPLICATE_CONFLICT
    const dupRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMP Duplikat",
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Dup Admin",
        admin_email: adminEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(dupRes.status).toBe(409);
    const dupBody = (await dupRes.json()) as { error: { code: string } };
    expect(dupBody.error.code).toBe("DUPLICATE_CONFLICT");

    // Verify Better Auth user & session were written inside lokaajar_test schema
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const userRows = await migrationHandle.db
        .select({ id: authUsers.id })
        .from(authUsers)
        .where(eq(authUsers.email, adminEmail));
      expect(userRows).toHaveLength(1);

      const sessionRows = await migrationHandle.db
        .select({
          activeTenantId: authSessions.active_tenant_id,
          activeRole: authSessions.active_role,
        })
        .from(authSessions)
        .where(eq(authSessions.user_id, userRows[0]!.id));
      expect(sessionRows).toHaveLength(1);
      expect(sessionRows[0]?.activeTenantId).toBe(regBody.data.tenant.id);
      expect(sessionRows[0]?.activeRole).toBe("SCHOOL_ADMIN");
    } finally {
      await migrationHandle.close();
    }
  }, 30_000);

  it("supports 1-email multi-role switching without logout, rejects unauthorized roles, and blocks deactivated memberships with 403", async () => {
    const dualEmail = `dual-role-${runSuffix}@test.lokaajar.id`;
    const teacherEmail = `teacher-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(dualEmail, teacherEmail);

    // 1. Register tenant with dual-role founding user (SCHOOL_ADMIN + TEACHER)
    const regRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Multi-Peran Uji",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Kepala & Guru Uji",
        admin_email: dualEmail,
        password: "StrongPassword!2026",
        initial_roles: ["SCHOOL_ADMIN", "TEACHER"],
      })
    );
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      data: {
        tenant: { id: string };
        membership: { roles: string[]; active_role: string };
      };
    };
    const tenantId = regBody.data.tenant.id;
    createdTenantIds.push(tenantId);
    expect(regBody.data.membership.roles).toEqual(["SCHOOL_ADMIN", "TEACHER"]);

    const dualCookie = extractSessionCookieHeader(regRes.headers.getSetCookie());
    expect(dualCookie).toContain("lokaajar.session_token=");

    // 2. Verify initial SCHOOL_ADMIN access works
    const initialMembersRes = await membersGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/members", "GET", undefined, {
        cookie: dualCookie,
      })
    );
    expect(initialMembersRes.status).toBe(200);

    // 3. Switch role to TEACHER without logout
    const switchToTeacherRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "TEACHER" },
        { cookie: dualCookie }
      )
    );
    expect(switchToTeacherRes.status).toBe(200);
    const switchBody = (await switchToTeacherRes.json()) as {
      ok: boolean;
      data: { active_role: string; available_roles: string[] };
    };
    expect(switchBody.data.active_role).toBe("TEACHER");
    expect(switchBody.data.available_roles).toEqual(["SCHOOL_ADMIN", "TEACHER"]);

    // 4. Endpoint access immediately reflects active_role = TEACHER (admin route returns 403 FORBIDDEN_ROLE)
    const blockedMembersRes = await membersGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/members", "GET", undefined, {
        cookie: dualCookie,
      })
    );
    expect(blockedMembersRes.status).toBe(403);
    const blockedBody = (await blockedMembersRes.json()) as { error: { code: string } };
    expect(blockedBody.error.code).toBe("FORBIDDEN_ROLE");

    // 5. /api/v1/tenant/me still works and shows active_role = TEACHER
    const meAsTeacherRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: dualCookie,
      })
    );
    expect(meAsTeacherRes.status).toBe(200);
    const meAsTeacherBody = (await meAsTeacherRes.json()) as {
      data: { user: { active_role: string } };
    };
    expect(meAsTeacherBody.data.user.active_role).toBe("TEACHER");

    // 6. Attempting to switch to unowned role (PROCTOR) is rejected with 403 FORBIDDEN_ROLE
    const invalidRoleRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "PROCTOR" },
        { cookie: dualCookie }
      )
    );
    expect(invalidRoleRes.status).toBe(403);
    const invalidRoleBody = (await invalidRoleRes.json()) as { error: { code: string } };
    expect(invalidRoleBody.error.code).toBe("FORBIDDEN_ROLE");

    // 7. Attempting to inject tenant_id into switch-role payload is rejected by Zod .strict()
    const injectTenantRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "SCHOOL_ADMIN", tenant_id: tenantId },
        { cookie: dualCookie }
      )
    );
    expect(injectTenantRes.status).toBe(400);

    // 8. Switch back to SCHOOL_ADMIN without logout and add a TEACHER member
    const switchBackRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "SCHOOL_ADMIN" },
        { cookie: dualCookie }
      )
    );
    expect(switchBackRes.status).toBe(200);

    const addTeacherRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Matematika",
          email: teacherEmail,
          password: "TeacherPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: dualCookie }
      )
    );
    expect(addTeacherRes.status).toBe(201);
    const addTeacherBody = (await addTeacherRes.json()) as {
      data: { member: { id: string; is_active: boolean } };
    };
    const teacherMembershipId = addTeacherBody.data.member.id;

    // 9. Teacher signs in via Better Auth /api/auth/sign-in/email
    const teacherSignInRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: teacherEmail,
        password: "TeacherPassword!2026",
      })
    );
    expect(teacherSignInRes.status).toBe(200);
    const teacherCookie = extractSessionCookieHeader(teacherSignInRes.headers.getSetCookie());
    expect(teacherCookie).toContain("lokaajar.session_token=");

    // Verify Better Auth /get-session works with cookie
    const authSessionRes = await authGet(
      createJsonRequest("http://localhost:3000/api/auth/get-session", "GET", undefined, {
        cookie: teacherCookie,
      })
    );
    expect(authSessionRes.status).toBe(200);

    // Teacher accesses /api/v1/tenant/me -> 200 OK
    const teacherMeBefore = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: teacherCookie,
      })
    );
    expect(teacherMeBefore.status).toBe(200);

    // 10. Admin deactivates Teacher's membership via PATCH /api/v1/tenant/members/:id
    const deactivateRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${teacherMembershipId}`,
        "PATCH",
        { is_active: false },
        { cookie: dualCookie }
      ),
      { params: Promise.resolve({ id: teacherMembershipId }) }
    );
    expect(deactivateRes.status).toBe(200);

    // Verify ROLE_UPDATED audit log was appended
    const auditLogs = await withTenantContext(tenantId, async (tx) =>
      tx.select().from(tenantAuditLogs).where(eq(tenantAuditLogs.target_id, teacherMembershipId))
    );
    expect(auditLogs.length).toBeGreaterThanOrEqual(2);
    expect(auditLogs.some((log) => log.action === "ROLE_UPDATED")).toBe(true);

    // 11. Teacher's EXISTING active cookie is IMMEDIATELY blocked with 403 MEMBERSHIP_DEACTIVATED
    const teacherMeAfter = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: teacherCookie,
      })
    );
    expect(teacherMeAfter.status).toBe(403);
    const deactivatedBody = (await teacherMeAfter.json()) as { error: { code: string } };
    expect(deactivatedBody.error.code).toBe("MEMBERSHIP_DEACTIVATED");

    const teacherSwitchAfter = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "TEACHER" },
        { cookie: teacherCookie }
      )
    );
    expect(teacherSwitchAfter.status).toBe(403);
    const deactivatedSwitchBody = (await teacherSwitchAfter.json()) as {
      error: { code: string };
    };
    expect(deactivatedSwitchBody.error.code).toBe("MEMBERSHIP_DEACTIVATED");

    // 12. Unauthenticated request returns 401 UNAUTHORIZED
    const unauthRes = await switchRolePost(
      createJsonRequest("http://localhost:3000/api/v1/auth/switch-role", "POST", {
        role: "TEACHER",
      })
    );
    expect(unauthRes.status).toBe(401);

    // Confirm membership is_active = false in DB
    const [dbMembership] = await withTenantContext(tenantId, async (tx) =>
      tx
        .select({ isActive: tenantMemberships.is_active })
        .from(tenantMemberships)
        .where(eq(tenantMemberships.id, teacherMembershipId))
    );
    expect(dbMembership?.isActive).toBe(false);

    // 13. Reactivate teacher with ["TEACHER", "PROCTOR"] and verify switching to PROCTOR works immediately
    const reactivateRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${teacherMembershipId}`,
        "PATCH",
        { is_active: true, roles: ["TEACHER", "PROCTOR"] },
        { cookie: dualCookie }
      ),
      { params: Promise.resolve({ id: teacherMembershipId }) }
    );
    expect(reactivateRes.status).toBe(200);

    const teacherSwitchProctor = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "PROCTOR" },
        { cookie: teacherCookie }
      )
    );
    expect(teacherSwitchProctor.status).toBe(200);
    const proctorBody = (await teacherSwitchProctor.json()) as {
      data: { active_role: string; available_roles: string[] };
    };
    expect(proctorBody.data.active_role).toBe("PROCTOR");
    expect(proctorBody.data.available_roles).toEqual(["TEACHER", "PROCTOR"]);

    // 14. Rate limiting on staff sign-in returns 429 RATE_LIMIT_EXCEEDED + Retry-After
    resetRateLimitStore();
    for (let i = 0; i < 10; i += 1) {
      const attempt = await authPost(
        createJsonRequest(
          "http://localhost:3000/api/auth/sign-in/email",
          "POST",
          {
            email: `ratelimit-${runSuffix}@test.lokaajar.id`,
            password: "WrongPassword!2026",
          },
          { "x-forwarded-for": "203.0.113.77" }
        )
      );
      expect(attempt.status).not.toBe(429);
    }

    const rateLimitedRes = await authPost(
      createJsonRequest(
        "http://localhost:3000/api/auth/sign-in/email",
        "POST",
        {
          email: `ratelimit-${runSuffix}@test.lokaajar.id`,
          password: "WrongPassword!2026",
        },
        { "x-forwarded-for": "203.0.113.77" }
      )
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(Number(rateLimitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
    const rlBody = (await rateLimitedRes.json()) as { error: { code: string } };
    expect(rlBody.error.code).toBe("RATE_LIMIT_EXCEEDED");
  }, 45_000);

  it("enforces max_teachers quota overflow (422 TENANT_QUOTA_EXCEEDED) under parallel additions and reactivation", async () => {
    const adminEmail = `quota-admin-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminEmail);

    // 1. Register TRIAL tenant (max_teachers = 10; founding SCHOOL_ADMIN occupies 1/10)
    const regRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Kuota Uji",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Kuota",
        admin_email: adminEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      data: {
        tenant: { id: string };
      };
    };
    const tenantId = regBody.data.tenant.id;
    createdTenantIds.push(tenantId);
    const adminCookie = extractSessionCookieHeader(regRes.headers.getSetCookie());

    // 2. Fill slots 2..9 (8 more teachers -> 9/10 active)
    const addMember = async (index: number) => {
      const email = `quota-teacher-${index}-${runSuffix}@test.lokaajar.id`;
      createdUserEmails.push(email);
      return membersPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/tenant/members",
          "POST",
          {
            name: `Guru Kuota ${index}`,
            email,
            password: "TeacherPassword!2026",
            roles: ["TEACHER"],
          },
          { cookie: adminCookie }
        )
      );
    };

    const batch1 = await Promise.all([1, 2, 3, 4].map((idx) => addMember(idx)));
    const batch2 = await Promise.all([5, 6, 7, 8].map((idx) => addMember(idx)));
    for (const res of [...batch1, ...batch2]) {
      expect(res.status).toBe(201);
    }

    // 3. With 9/10 active (only 1 slot remaining), fire 4 parallel requests simultaneously
    const raceEmails = [9, 10, 11, 12].map(
      (idx) => `quota-race-${idx}-${runSuffix}@test.lokaajar.id`
    );
    createdUserEmails.push(...raceEmails);

    const raceResponses = await Promise.all(
      raceEmails.map((email, idx) =>
        membersPost(
          createJsonRequest(
            "http://localhost:3000/api/v1/tenant/members",
            "POST",
            {
              name: `Guru Race ${idx + 9}`,
              email,
              password: "TeacherPassword!2026",
              roles: ["TEACHER"],
            },
            { cookie: adminCookie }
          )
        )
      )
    );

    const racePayloads = await Promise.all(
      raceResponses.map(async (res) => ({
        status: res.status,
        body: (await res.json()) as {
          ok: boolean;
          data?: { member: { id: string } };
          error?: { code: string };
        },
      }))
    );

    const succeededRace = racePayloads.filter((r) => r.status === 201);
    const rejectedRace = racePayloads.filter((r) => r.status === 422);
    expect(succeededRace).toHaveLength(1);
    expect(rejectedRace).toHaveLength(3);
    for (const rejected of rejectedRace) {
      expect(rejected.body.ok).toBe(false);
      expect(rejected.body.error?.code).toBe("TENANT_QUOTA_EXCEEDED");
    }

    // Verify DB & API list strictly contain 10 active members (never > max_teachers)
    const listAfterRaceRes = await membersGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/members", "GET", undefined, {
        cookie: adminCookie,
      })
    );
    expect(listAfterRaceRes.status).toBe(200);
    const listAfterRaceBody = (await listAfterRaceRes.json()) as {
      data: { members: Array<{ id: string; is_active: boolean }> };
    };
    const activeMembers = listAfterRaceBody.data.members.filter((m) => m.is_active);
    expect(activeMembers).toHaveLength(10);

    // 4. Subsequent sequential add at 10/10 is rejected with 422 TENANT_QUOTA_EXCEEDED
    const extraEmail = `quota-extra-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(extraEmail);
    const overflowRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Melebihi Kuota",
          email: extraEmail,
          password: "TeacherPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: adminCookie }
      )
    );
    expect(overflowRes.status).toBe(422);
    const overflowBody = (await overflowRes.json()) as { error: { code: string } };
    expect(overflowBody.error.code).toBe("TENANT_QUOTA_EXCEEDED");

    // Re-inviting an already registered member while at 10/10 capacity still returns 409 DUPLICATE_CONFLICT
    const dupAtFullQuotaRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Kuota 1",
          email: `quota-teacher-1-${runSuffix}@test.lokaajar.id`,
          roles: ["TEACHER"],
        },
        { cookie: adminCookie }
      )
    );
    expect(dupAtFullQuotaRes.status).toBe(409);
    const dupAtFullQuotaBody = (await dupAtFullQuotaRes.json()) as { error: { code: string } };
    expect(dupAtFullQuotaBody.error.code).toBe("DUPLICATE_CONFLICT");

    // 5. Deactivate 1 teacher -> add replacement -> reactivating deactivated teacher is blocked by 422
    const targetToDeactivateId = succeededRace[0]!.body.data!.member.id;
    const deactivateRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${targetToDeactivateId}`,
        "PATCH",
        { is_active: false },
        { cookie: adminCookie }
      ),
      { params: Promise.resolve({ id: targetToDeactivateId }) }
    );
    expect(deactivateRes.status).toBe(200);

    const replacementEmail = `quota-replacement-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(replacementEmail);
    const replacementRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Pengganti",
          email: replacementEmail,
          password: "TeacherPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: adminCookie }
      )
    );
    expect(replacementRes.status).toBe(201);

    const reactivateOverflowRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${targetToDeactivateId}`,
        "PATCH",
        { is_active: true },
        { cookie: adminCookie }
      ),
      { params: Promise.resolve({ id: targetToDeactivateId }) }
    );
    expect(reactivateOverflowRes.status).toBe(422);
    const reactivateOverflowBody = (await reactivateOverflowRes.json()) as {
      error: { code: string };
    };
    expect(reactivateOverflowBody.error.code).toBe("TENANT_QUOTA_EXCEEDED");

    const activeInDb = await withTenantContext(tenantId, async (tx) =>
      tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(eq(tenantMemberships.tenant_id, tenantId), eq(tenantMemberships.is_active, true))
        )
    );
    expect(activeInDb).toHaveLength(10);
  }, 60_000);

  it("supports multi-tenant user linking (existingUser) and Better Auth login across tenants (get_user_login_memberships)", async () => {
    const adminAEmail = `mt-admin-a-${runSuffix}@test.lokaajar.id`;
    const adminBEmail = `mt-admin-b-${runSuffix}@test.lokaajar.id`;
    const sharedTeacherEmail = `mt-shared-teacher-${runSuffix}@test.lokaajar.id`;
    const concurrentSharedEmail = `mt-concurrent-shared-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminAEmail, adminBEmail, sharedTeacherEmail, concurrentSharedEmail);

    // 1. Register Tenant A and Tenant B
    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMP Lintas Tenant A",
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Sekolah A",
        admin_email: adminAEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as { data: { tenant: { id: string } } };
    const tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    const cookieAdminA = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Lintas Tenant B",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Sekolah B",
        admin_email: adminBEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    const tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    const cookieAdminB = extractSessionCookieHeader(regBRes.headers.getSetCookie());

    // 2. Tenant A creates sharedTeacherEmail as TEACHER
    const addInARes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Lintas Sekolah",
          email: sharedTeacherEmail,
          password: "SharedTeacher!2026",
          roles: ["TEACHER"],
          nip_or_id: "19900101001",
        },
        { cookie: cookieAdminA }
      )
    );
    expect(addInARes.status).toBe(201);
    const addInABody = (await addInARes.json()) as {
      data: { member: { id: string; user_id: string; name: string; roles: string[] } };
    };
    const membershipAId = addInABody.data.member.id;
    const sharedUserId = addInABody.data.member.user_id;

    // 3. Tenant B enables Kode Gabung Sekolah and sharedTeacherEmail joins Tenant B via join-by-code,
    //    then Admin B assigns PROCTOR + TEACHER roles while keeping same user_id & name
    const joinCodeB = `JOINB-${runSuffix.slice(0, 6).toUpperCase()}`;
    const enableJoinBRes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        { join_code: joinCodeB, join_code_enabled: true },
        { cookie: cookieAdminB }
      )
    );
    expect(enableJoinBRes.status).toBe(200);

    const linkInBRes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: joinCodeB,
        name: "Nama Alias Dari Sekolah B",
        email: sharedTeacherEmail,
        password: "SharedTeacher!2026",
        nip_or_id: "19900101002",
      })
    );
    expect(linkInBRes.status).toBe(200);
    const linkInBBody = (await linkInBRes.json()) as {
      data: {
        user: { id: string; name: string };
        membership: { id: string; roles: string[] };
      };
    };
    expect(linkInBBody.data.user.id).toBe(sharedUserId);
    expect(linkInBBody.data.user.name).toBe("Guru Lintas Sekolah");

    const patchRolesInBRes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${linkInBBody.data.membership.id}`,
        "PATCH",
        { roles: ["PROCTOR", "TEACHER"] },
        { cookie: cookieAdminB }
      ),
      { params: Promise.resolve({ id: linkInBBody.data.membership.id }) }
    );
    expect(patchRolesInBRes.status).toBe(200);
    const patchRolesInBBody = (await patchRolesInBRes.json()) as {
      data: { member: { roles: string[] } };
    };
    expect(patchRolesInBBody.data.member.roles).toEqual(["PROCTOR", "TEACHER"]);

    // Duplicate linking in Tenant B is rejected with 409 DUPLICATE_CONFLICT
    const dupLinkInBRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Lintas Sekolah",
          email: sharedTeacherEmail,
          roles: ["TEACHER"],
        },
        { cookie: cookieAdminB }
      )
    );
    expect(dupLinkInBRes.status).toBe(409);
    const dupLinkInBBody = (await dupLinkInBRes.json()) as { error: { code: string } };
    expect(dupLinkInBBody.error.code).toBe("DUPLICATE_CONFLICT");

    // Verify single auth_users row exists for sharedTeacherEmail
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const userRows = await migrationHandle.db
        .select({ id: authUsers.id })
        .from(authUsers)
        .where(eq(authUsers.email, sharedTeacherEmail));
      expect(userRows).toHaveLength(1);
      expect(userRows[0]?.id).toBe(sharedUserId);
    } finally {
      await migrationHandle.close();
    }

    // 4. Better Auth sign-in lands on earliest active membership (Tenant A) via get_user_login_memberships
    const signIn1Res = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: sharedTeacherEmail,
        password: "SharedTeacher!2026",
      })
    );
    expect(signIn1Res.status).toBe(200);
    const sharedCookie1 = extractSessionCookieHeader(signIn1Res.headers.getSetCookie());

    const me1Res = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: sharedCookie1,
      })
    );
    expect(me1Res.status).toBe(200);
    const me1Body = (await me1Res.json()) as {
      data: {
        tenant: { id: string };
        user: { active_role: string; available_roles: string[] };
      };
    };
    expect(me1Body.data.tenant.id).toBe(tenantAId);
    expect(me1Body.data.user.active_role).toBe("TEACHER");
    expect(me1Body.data.user.available_roles).toEqual(["TEACHER"]);

    // While bound to Tenant A, switching to PROCTOR (only owned in Tenant B) is forbidden
    const forbiddenSwitchInARes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "PROCTOR" },
        { cookie: sharedCookie1 }
      )
    );
    expect(forbiddenSwitchInARes.status).toBe(403);

    // 5. Tenant A deactivates shared user -> existing Tenant A cookie blocked (403 MEMBERSHIP_DEACTIVATED),
    //    while fresh Better Auth login automatically selects active Tenant B via get_user_login_memberships
    const deactivateInARes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${membershipAId}`,
        "PATCH",
        { is_active: false },
        { cookie: cookieAdminA }
      ),
      { params: Promise.resolve({ id: membershipAId }) }
    );
    expect(deactivateInARes.status).toBe(200);

    const blockedAfterDeactivateRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: sharedCookie1,
      })
    );
    expect(blockedAfterDeactivateRes.status).toBe(403);
    const blockedAfterDeactivateBody = (await blockedAfterDeactivateRes.json()) as {
      error: { code: string };
    };
    expect(blockedAfterDeactivateBody.error.code).toBe("MEMBERSHIP_DEACTIVATED");

    const signIn2Res = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: sharedTeacherEmail,
        password: "SharedTeacher!2026",
      })
    );
    expect(signIn2Res.status).toBe(200);
    const sharedCookie2 = extractSessionCookieHeader(signIn2Res.headers.getSetCookie());

    const me2Res = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: sharedCookie2,
      })
    );
    expect(me2Res.status).toBe(200);
    const me2Body = (await me2Res.json()) as {
      data: {
        tenant: { id: string };
        user: { active_role: string; available_roles: string[] };
      };
    };
    expect(me2Body.data.tenant.id).toBe(tenantBId);
    expect(me2Body.data.user.active_role).toBe("TEACHER");
    expect(me2Body.data.user.available_roles).toEqual(["PROCTOR", "TEACHER"]);

    const switchInBRes = await switchRolePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/auth/switch-role",
        "POST",
        { role: "PROCTOR" },
        { cookie: sharedCookie2 }
      )
    );
    expect(switchInBRes.status).toBe(200);
    const switchInBBody = (await switchInBRes.json()) as {
      data: { active_tenant_id: string; active_role: string };
    };
    expect(switchInBBody.data.active_tenant_id).toBe(tenantBId);
    expect(switchInBBody.data.active_role).toBe("PROCTOR");

    // 6. Parallel first-time invitations for the same brand-new email across two tenants serialize cleanly:
    //    exactly one creates the user (201) and the racing tenant gets 409 DUPLICATE_CONFLICT (no silent cross-tenant attach)
    const [concurrentARes, concurrentBRes] = await Promise.all([
      membersPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/tenant/members",
          "POST",
          {
            name: "Guru Konkuren A",
            email: concurrentSharedEmail,
            password: "ConcurrentShared!2026",
            roles: ["TEACHER"],
          },
          { cookie: cookieAdminA }
        )
      ),
      membersPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/tenant/members",
          "POST",
          {
            name: "Guru Konkuren B",
            email: concurrentSharedEmail,
            password: "ConcurrentShared!2026",
            roles: ["PROCTOR"],
          },
          { cookie: cookieAdminB }
        )
      ),
    ]);

    expect([concurrentARes.status, concurrentBRes.status].sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const winningRes = concurrentARes.status === 201 ? concurrentARes : concurrentBRes;
    const losingRes = concurrentARes.status === 409 ? concurrentARes : concurrentBRes;
    expect(((await losingRes.json()) as { error: { code: string } }).error.code).toBe(
      "DUPLICATE_CONFLICT"
    );
    const winningBody = (await winningRes.json()) as {
      data: { member: { user_id: string } };
    };
    expect(winningBody.data.member.user_id).toBeTruthy();

    // Confirm user created by winning invite can sign in via Better Auth (case-insensitive email)
    const concurrentSignInRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: concurrentSharedEmail.toUpperCase(),
        password: "ConcurrentShared!2026",
      })
    );
    expect(concurrentSignInRes.status).toBe(200);
    const concurrentCookie = extractSessionCookieHeader(concurrentSignInRes.headers.getSetCookie());
    const concurrentMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: concurrentCookie,
      })
    );
    expect(concurrentMeRes.status).toBe(200);
  }, 60_000);

  it("prioritizes ACTIVE over SUSPENDED/DELETION_PENDING tenants on login, serializes mutual admin demotions, and rotates sessions on password change/sign-out", async () => {
    const admin1Email = `edge-admin1-${runSuffix}@test.lokaajar.id`;
    const admin2Email = `edge-admin2-${runSuffix}@test.lokaajar.id`;
    const suspendedAdminEmail = `edge-susp-admin-${runSuffix}@test.lokaajar.id`;
    const multiStatusTeacherEmail = `edge-mt-teacher-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(admin1Email, admin2Email, suspendedAdminEmail, multiStatusTeacherEmail);

    // 1. Register Tenant S (will be SUSPENDED), Tenant D (will be DELETION_PENDING), and Tenant A (ACTIVE)
    const regSRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Suspended Uji",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Suspended",
        admin_email: suspendedAdminEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regSRes.status).toBe(201);
    const regSBody = (await regSRes.json()) as { data: { tenant: { id: string } } };
    const tenantSId = regSBody.data.tenant.id;
    createdTenantIds.push(tenantSId);
    const cookieAdminS = extractSessionCookieHeader(regSRes.headers.getSetCookie());

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: "SMA Active Uji",
        institution_type: "SEKOLAH",
        levels: ["SMA"],
        admin_name: "Admin Active 1",
        admin_email: admin1Email,
        password: "StrongPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as {
      data: { tenant: { id: string }; membership: { id: string } };
    };
    const tenantAId = regABody.data.tenant.id;
    const admin1MembershipId = regABody.data.membership.id;
    createdTenantIds.push(tenantAId);
    const cookieAdmin1 = extractSessionCookieHeader(regARes.headers.getSetCookie());

    // Invite multiStatusTeacherEmail into Tenant S first (earliest created_at) and Tenant A second
    const addInSRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Multi Status",
          email: multiStatusTeacherEmail,
          password: "MultiStatus!2026",
          roles: ["TEACHER"],
        },
        { cookie: cookieAdminS }
      )
    );
    expect(addInSRes.status).toBe(201);

    const joinCodeA = `JOINA-${runSuffix.slice(0, 6).toUpperCase()}`;
    const enableJoinARes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        { join_code: joinCodeA, join_code_enabled: true },
        { cookie: cookieAdmin1 }
      )
    );
    expect(enableJoinARes.status).toBe(200);

    const addInARes = await joinByCodePost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/join-by-code", "POST", {
        join_code: joinCodeA,
        name: "Guru Multi Status",
        email: multiStatusTeacherEmail,
        password: "MultiStatus!2026",
      })
    );
    expect(addInARes.status).toBe(200);
    const addInABody = (await addInARes.json()) as {
      data: { membership: { id: string } };
    };

    const setProctorARes = await memberPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/tenant/members/${addInABody.data.membership.id}`,
        "PATCH",
        { roles: ["PROCTOR"] },
        { cookie: cookieAdmin1 }
      ),
      { params: Promise.resolve({ id: addInABody.data.membership.id }) }
    );
    expect(setProctorARes.status).toBe(200);

    // Suspend Tenant S in DB
    await withTenantContext(tenantSId, async (tx) => {
      await tx.update(tenants).set({ status: "SUSPENDED" }).where(eq(tenants.id, tenantSId));
    });

    // Existing Admin S cookie is blocked with 403 FORBIDDEN_ROLE due to SUSPENDED tenant status
    const suspendedMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: cookieAdminS,
      })
    );
    expect(suspendedMeRes.status).toBe(403);
    const suspendedMeBody = (await suspendedMeRes.json()) as { error: { code: string } };
    expect(suspendedMeBody.error.code).toBe("FORBIDDEN_ROLE");

    // Multi-tenant teacher signing in skips earlier SUSPENDED Tenant S and lands on ACTIVE Tenant A
    const mtSignInRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: multiStatusTeacherEmail,
        password: "MultiStatus!2026",
      })
    );
    expect(mtSignInRes.status).toBe(200);
    const mtCookie = extractSessionCookieHeader(mtSignInRes.headers.getSetCookie());
    const mtMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: mtCookie,
      })
    );
    expect(mtMeRes.status).toBe(200);
    const mtMeBody = (await mtMeRes.json()) as {
      data: { tenant: { id: string }; user: { active_role: string } };
    };
    expect(mtMeBody.data.tenant.id).toBe(tenantAId);
    expect(mtMeBody.data.user.active_role).toBe("PROCTOR");

    // Mark Tenant S as DELETION_PENDING: get_user_login_memberships excludes it completely
    await withTenantContext(tenantSId, async (tx) => {
      await tx.update(tenants).set({ status: "DELETION_PENDING" }).where(eq(tenants.id, tenantSId));
    });

    const delAdminSignInRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: suspendedAdminEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(delAdminSignInRes.status).toBe(200);
    const delAdminCookie = extractSessionCookieHeader(delAdminSignInRes.headers.getSetCookie());
    const delAdminMeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: delAdminCookie,
      })
    );
    expect(delAdminMeRes.status).toBe(403);
    const delAdminMeBody = (await delAdminMeRes.json()) as { error: { code: string } };
    expect(delAdminMeBody.error.code).toBe("FORBIDDEN_ROLE");

    // 2. Add second SCHOOL_ADMIN in Tenant A and test parallel mutual admin demotion race
    const addAdmin2Res = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Admin Active 2",
          email: admin2Email,
          password: "Admin2Password!2026",
          roles: ["SCHOOL_ADMIN", "TEACHER"],
        },
        { cookie: cookieAdmin1 }
      )
    );
    expect(addAdmin2Res.status).toBe(201);
    const addAdmin2Body = (await addAdmin2Res.json()) as {
      data: { member: { id: string } };
    };
    const admin2MembershipId = addAdmin2Body.data.member.id;

    const signInAdmin2Res = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: admin2Email,
        password: "Admin2Password!2026",
      })
    );
    expect(signInAdmin2Res.status).toBe(200);
    const cookieAdmin2 = extractSessionCookieHeader(signInAdmin2Res.headers.getSetCookie());

    // Admin 1 and Admin 2 simultaneously try to demote each other; lockTenantRow must serialize them
    // so exactly ONE succeeds (200) and ONE fails (409 DUPLICATE_CONFLICT) leaving >= 1 active SCHOOL_ADMIN
    const [demote2By1Res, demote1By2Res] = await Promise.all([
      memberPatch(
        createJsonRequest(
          `http://localhost:3000/api/v1/tenant/members/${admin2MembershipId}`,
          "PATCH",
          { roles: ["TEACHER"] },
          { cookie: cookieAdmin1 }
        ),
        { params: Promise.resolve({ id: admin2MembershipId }) }
      ),
      memberPatch(
        createJsonRequest(
          `http://localhost:3000/api/v1/tenant/members/${admin1MembershipId}`,
          "PATCH",
          { is_active: false },
          { cookie: cookieAdmin2 }
        ),
        { params: Promise.resolve({ id: admin1MembershipId }) }
      ),
    ]);

    const demoteStatuses = [demote2By1Res.status, demote1By2Res.status].sort((a, b) => a - b);
    expect(demoteStatuses).toEqual([200, 409]);

    // Ensure if Admin 2 was demoted (roles = ['TEACHER']), Admin 2's stale SCHOOL_ADMIN session gets 403
    // and can recover by switching to TEACHER; otherwise re-verify Admin 1 stays active
    if (demote2By1Res.status === 200) {
      const staleAdmin2Res = await tenantMeGet(
        createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
          cookie: cookieAdmin2,
        })
      );
      expect(staleAdmin2Res.status).toBe(403);
      const staleAdmin2Body = (await staleAdmin2Res.json()) as { error: { code: string } };
      expect(staleAdmin2Body.error.code).toBe("FORBIDDEN_ROLE");

      const recoverSwitchRes = await switchRolePost(
        createJsonRequest(
          "http://localhost:3000/api/v1/auth/switch-role",
          "POST",
          { role: "TEACHER" },
          { cookie: cookieAdmin2 }
        )
      );
      expect(recoverSwitchRes.status).toBe(200);

      const recoveredMeRes = await tenantMeGet(
        createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
          cookie: cookieAdmin2,
        })
      );
      expect(recoveredMeRes.status).toBe(200);
    }

    // 3. Better Auth /change-password enforces password strength and rotates session tokens automatically
    const weakChangeRes = await authPost(
      createJsonRequest(
        "http://localhost:3000/api/auth/change-password",
        "POST",
        {
          currentPassword: "MultiStatus!2026",
          newPassword: "password123",
        },
        { cookie: mtCookie }
      )
    );
    expect(weakChangeRes.status).toBe(400);

    const strongChangeRes = await authPost(
      createJsonRequest(
        "http://localhost:3000/api/auth/change-password",
        "POST",
        {
          currentPassword: "MultiStatus!2026",
          newPassword: "RotatedMultiStatus!2027",
        },
        { cookie: mtCookie }
      )
    );
    expect(strongChangeRes.status).toBe(200);
    const rotatedCookie = extractSessionCookieHeader(strongChangeRes.headers.getSetCookie());
    expect(rotatedCookie).toContain("lokaajar.session_token=");
    expect(rotatedCookie).not.toBe(mtCookie);

    // Old session cookie is invalidated immediately after password change
    const oldCookieAfterChangeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: mtCookie,
      })
    );
    expect(oldCookieAfterChangeRes.status).toBe(401);

    // Rotated session cookie works
    const newCookieAfterChangeRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: rotatedCookie,
      })
    );
    expect(newCookieAfterChangeRes.status).toBe(200);

    // Sign-out revokes session cookie cleanly
    const signOutRes = await authPost(
      createJsonRequest(
        "http://localhost:3000/api/auth/sign-out",
        "POST",
        {},
        {
          cookie: rotatedCookie,
        }
      )
    );
    expect(signOutRes.status).toBe(200);

    const afterSignOutRes = await tenantMeGet(
      createJsonRequest("http://localhost:3000/api/v1/tenant/me", "GET", undefined, {
        cookie: rotatedCookie,
      })
    );
    expect(afterSignOutRes.status).toBe(401);

    // 4. Expired subscription rejects new member creation with 422 TENANT_QUOTA_EXCEEDED
    const activeAdminCookie = demote2By1Res.status === 200 ? cookieAdmin1 : cookieAdmin2;
    await withTenantContext(tenantAId, async (tx) => {
      await tx
        .update(tenantSubscriptions)
        .set({ current_period_end: new Date(Date.now() - 60_000) })
        .where(eq(tenantSubscriptions.tenant_id, tenantAId));
    });

    const expiredQuotaEmail = `expired-sub-teacher-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(expiredQuotaEmail);
    const expiredQuotaRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Setelah Trial Habis",
          email: expiredQuotaEmail,
          password: "TeacherPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: activeAdminCookie }
      )
    );
    expect(expiredQuotaRes.status).toBe(422);
    const expiredQuotaBody = (await expiredQuotaRes.json()) as { error: { code: string } };
    expect(expiredQuotaBody.error.code).toBe("TENANT_QUOTA_EXCEEDED");

    // 5. Register rate limiting applies even on malformed/invalid payloads and preserves x-request-id
    resetRateLimitStore();
    for (let i = 0; i < 10; i += 1) {
      const invalidRegRes = await registerTenantPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/tenants/register",
          "POST",
          { invalid: true },
          {
            "x-forwarded-for": "198.51.100.88",
            "x-request-id": `req-reg-invalid-${i}`,
          }
        )
      );
      expect(invalidRegRes.status).toBe(400);
      expect(invalidRegRes.headers.get("x-request-id")).toBe(`req-reg-invalid-${i}`);
    }

    const rateLimitedRegRes = await registerTenantPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenants/register",
        "POST",
        { invalid: true },
        { "x-forwarded-for": "198.51.100.88" }
      )
    );
    expect(rateLimitedRegRes.status).toBe(429);
    expect(Number(rateLimitedRegRes.headers.get("retry-after"))).toBeGreaterThan(0);
  }, 60_000);

  it("rejects cross-tenant member creation with Tenant B email (409 DUPLICATE_CONFLICT, 0 memberships created, no name leak)", async () => {
    const adminAEmail = `cross-a-${runSuffix}@test.lokaajar.id`;
    const adminBEmail = `cross-b-${runSuffix}@test.lokaajar.id`;
    const secretBName = `Nama Rahasia Tenant B ${runSuffix}`;
    createdUserEmails.push(adminAEmail, adminBEmail);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Lintas A ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Admin Sekolah A",
        admin_email: adminAEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regARes.status).toBe(201);
    const tenantAId = ((await regARes.json()) as { data: { tenant: { id: string } } }).data.tenant
      .id;
    createdTenantIds.push(tenantAId);
    const cookieAdminA = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Lintas B ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: secretBName,
        admin_email: adminBEmail,
        password: "StrongPassword!2026",
      })
    );
    expect(regBRes.status).toBe(201);
    const tenantBId = ((await regBRes.json()) as { data: { tenant: { id: string } } }).data.tenant
      .id;
    createdTenantIds.push(tenantBId);

    const crossAddRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Impor Lintas Sekolah",
          email: adminBEmail,
          password: "TeacherPassword!2026",
          roles: ["TEACHER"],
        },
        { cookie: cookieAdminA }
      )
    );
    expect(crossAddRes.status).toBe(409);

    const crossAddRaw = await crossAddRes.text();
    expect(crossAddRaw).not.toContain(secretBName);
    const crossAddBody = JSON.parse(crossAddRaw) as {
      ok: boolean;
      error: { code: string };
    };
    expect(crossAddBody.ok).toBe(false);
    expect(crossAddBody.error.code).toBe("DUPLICATE_CONFLICT");

    const tenantAMemberships = await withTenantContext(tenantAId, async (tx) =>
      tx
        .select({
          id: tenantMemberships.id,
          email: authUsers.email,
        })
        .from(tenantMemberships)
        .innerJoin(authUsers, eq(authUsers.id, tenantMemberships.user_id))
        .where(eq(tenantMemberships.tenant_id, tenantAId))
    );
    expect(tenantAMemberships).toHaveLength(1);
    expect(tenantAMemberships[0]?.email).toBe(adminAEmail);
  }, 30_000);
});
