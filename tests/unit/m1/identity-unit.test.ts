import { afterEach, describe, expect, it } from "vitest";
import { withTenantContext } from "@/db/tenant-context";
import { OFFICIAL_GRADUATE_DIMENSIONS } from "@/db/schema/types";
import {
  PERMENDIKDASMEN_13_2025_CP_SEED,
  SYSTEM_SUBSCRIPTION_PLANS,
} from "@/db/seeds/cp-permendikdasmen-13-2025";
import { checkStaffAuthRateLimit, resetRateLimitStore } from "@/lib/rate-limit";
import { generateUuidV7, isValidUuid } from "@/lib/uuid";
import { validatePasswordStrength } from "@/modules/identity-tenant/password-policy";
import {
  createMemberSchema,
  registerTenantSchema,
  switchRoleSchema,
  updateMemberSchema,
} from "@/modules/identity-tenant/schemas";
import { shouldSwitchToAppRuntimeRole } from "../../integration/helpers/db-setup";

describe("M1 unit checks: UUIDv7, password policy, strict Zod schemas, fail-closed context, rate limiting, and system seed specs", () => {
  afterEach(() => {
    resetRateLimitStore();
  });
  it("generates valid RFC 9562 UUIDv7 strings", () => {
    const id1 = generateUuidV7();
    const id2 = generateUuidV7();

    expect(isValidUuid(id1)).toBe(true);
    expect(isValidUuid(id2)).toBe(true);
    expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(id1).not.toBe(id2);
  });

  it("enforces SEC-001 password strength rules", () => {
    expect(validatePasswordStrength("short").valid).toBe(false);
    expect(validatePasswordStrength("password123").valid).toBe(false);
    expect(validatePasswordStrength("11111111").valid).toBe(false);
    expect(validatePasswordStrength("adminsekolah", "adminsekolah@sch.id").valid).toBe(false);
    expect(validatePasswordStrength("SekolahKuat!2026", "admin@sch.id").valid).toBe(true);
  });

  it("enforces strict Zod schemas rejecting unknown fields like tenant_id", () => {
    const badSwitch = switchRoleSchema.safeParse({
      role: "TEACHER",
      tenant_id: "01937c00-0000-7000-8000-000000000001",
    });
    expect(badSwitch.success).toBe(false);

    const badReg = registerTenantSchema.safeParse({
      institution_name: "SMA Harapan",
      institution_type: "SEKOLAH",
      levels: ["SMA"],
      admin_name: "Budi",
      admin_email: "budi@harapan.sch.id",
      password: "StrongPassword!2026",
      unexpected_flag: true,
    });
    expect(badReg.success).toBe(false);
  });

  it("fails closed in withTenantContext when tenantId is missing or invalid UUID", async () => {
    await expect(withTenantContext("", async () => true)).rejects.toThrow(/Fail-closed/);
    await expect(withTenantContext("not-a-uuid", async () => true)).rejects.toThrow(/Fail-closed/);
  });

  it("contains exact 4 subscription plans and full Permendikdasmen 13/2025 levels, phases, and 8 dimensions", () => {
    expect(SYSTEM_SUBSCRIPTION_PLANS.map((p) => p.code)).toEqual([
      "TRIAL",
      "HEMAT",
      "STANDAR",
      "BESAR",
    ]);
    const trial = SYSTEM_SUBSCRIPTION_PLANS.find((p) => p.code === "TRIAL");
    expect(trial).toMatchObject({
      max_teachers: 10,
      monthly_ai_units: 100,
      max_concurrent_exam: 60,
    });

    expect(OFFICIAL_GRADUATE_DIMENSIONS).toHaveLength(8);
    const levels = new Set(PERMENDIKDASMEN_13_2025_CP_SEED.map((c) => c.education_level));
    const phases = new Set(PERMENDIKDASMEN_13_2025_CP_SEED.map((c) => c.phase));
    expect(levels).toEqual(new Set(["SD", "SMP", "SMA", "SMK"]));
    expect(phases).toEqual(new Set(["A", "B", "C", "D", "E", "F"]));
  });

  it("enforces SEC-004 sliding-window rate limit (10 req / 15 min per IP and email)", () => {
    const req = new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.42" },
    });

    for (let i = 0; i < 10; i += 1) {
      const res = checkStaffAuthRateLimit(req, `guru${i}@sekolah.sch.id`);
      expect(res.allowed).toBe(true);
    }

    const blocked = checkStaffAuthRateLimit(req, "guru10@sekolah.sch.id");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("validates createMemberSchema and updateMemberSchema strictly", () => {
    const emptyUpdate = updateMemberSchema.safeParse({});
    expect(emptyUpdate.success).toBe(false);

    const extraFieldCreate = createMemberSchema.safeParse({
      name: "Guru Uji",
      email: "guru@sekolah.sch.id",
      roles: ["TEACHER"],
      tenant_id: "01937c00-0000-7000-8000-000000000001",
    });
    expect(extraFieldCreate.success).toBe(false);

    const existingUserLinkCreate = createMemberSchema.safeParse({
      name: "Guru Lintas Sekolah",
      email: "Guru.Lintas@Sekolah.SCH.ID",
      roles: ["TEACHER", "PROCTOR"],
    });
    expect(existingUserLinkCreate.success).toBe(true);
    if (existingUserLinkCreate.success) {
      expect(existingUserLinkCreate.data.email).toBe("guru.lintas@sekolah.sch.id");
      expect(existingUserLinkCreate.data.password).toBeUndefined();
    }
  });

  it("switches CI/Docker integration runtime role to NOBYPASSRLS lokaajar_app while leaving separate Supabase runtime URLs untouched", () => {
    expect(
      shouldSwitchToAppRuntimeRole(
        "postgresql://lokaajar_ci:pass@localhost:5432/lokaajar_ci_db",
        "postgresql://lokaajar_ci:pass@localhost:5432/lokaajar_ci_db"
      )
    ).toBe(true);
    expect(
      shouldSwitchToAppRuntimeRole(
        "postgresql://lokaajar_app.projref:pass@pooler.supabase.com:6543/postgres",
        "postgresql://postgres.projref:pass@direct.supabase.com:5432/postgres"
      )
    ).toBe(false);
    expect(
      shouldSwitchToAppRuntimeRole(
        "postgresql://lokaajar_app:pass@localhost:5432/postgres",
        "postgresql://lokaajar_app:pass@localhost:5432/postgres"
      )
    ).toBe(false);
  });
});
