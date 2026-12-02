import { and, asc, eq, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { getDb, withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  authAccounts,
  authSessions,
  authUsers,
  subscriptionPlans,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "../../db/schema";
import type { StaffRole } from "../../db/schema/types";
import { getAuth } from "../../lib/auth";
import { logger } from "../../lib/logger";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { validatePasswordStrength } from "./password-policy";
import type { CreateMemberInput, RegisterTenantInput, UpdateMemberInput } from "./schemas";
import { IdentityTenantError, type VerifiedStaffContext } from "./session-guard";

const TRIAL_DURATION_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === "string") {
      return nested;
    }
  }
  return undefined;
}

function deriveDefaultAcademicYear(now: Date): { label: string; activeSemester: 1 | 2 } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth(); // 0-indexed (6 = July)
  if (month >= 6) {
    return {
      label: `${year}/${year + 1}`,
      activeSemester: 1,
    };
  }
  return {
    label: `${year - 1}/${year}`,
    activeSemester: 2,
  };
}

function buildAuthForwardHeaders(sourceHeaders: Headers): Headers {
  const forwarded = new Headers();
  for (const headerName of ["user-agent", "x-forwarded-for", "x-real-ip"]) {
    const value = sourceHeaders.get(headerName);
    if (value) {
      forwarded.set(headerName, value);
    }
  }
  return forwarded;
}

export interface RegisterTenantResult {
  tenant: {
    id: string;
    name: string;
    institution_type: string;
    levels: string[];
    npsn: string | null;
    status: string;
  };
  user: {
    id: string;
    email: string;
    name: string;
  };
  membership: {
    id: string;
    roles: StaffRole[];
    active_role: StaffRole;
    is_active: boolean;
  };
  academic_year: {
    id: string;
    label: string;
    active_semester: 1 | 2;
    is_current: boolean;
  };
  subscription: {
    id: string;
    plan_code: string;
    plan_name: string;
    billing_cycle: string;
    status: string;
    ai_units_balance: number;
    auto_renew: boolean;
    current_period_start: string;
    current_period_end: string;
  };
  setCookies: string[];
}

export async function registerTenant(
  input: RegisterTenantInput,
  request: Request
): Promise<RegisterTenantResult> {
  const passwordCheck = validatePasswordStrength(input.password, input.admin_email);
  if (!passwordCheck.valid) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      passwordCheck.message ?? "Kata sandi tidak valid.",
      400,
      [{ field: "password", issue: passwordCheck.message ?? "Kata sandi lemah" }]
    );
  }

  const db = getDb();

  const [trialPlan] = await db
    .select()
    .from(subscriptionPlans)
    .where(and(eq(subscriptionPlans.code, "TRIAL"), eq(subscriptionPlans.is_active, true)))
    .limit(1);

  if (!trialPlan) {
    throw new IdentityTenantError(
      "SERVICE_UNAVAILABLE",
      "Paket uji coba sistem belum tersedia.",
      503
    );
  }

  const existingUsers = await db
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(eq(authUsers.email, input.admin_email))
    .limit(1);

  if (existingUsers.length > 0) {
    throw new IdentityTenantError("DUPLICATE_CONFLICT", "Email sudah terdaftar.", 409);
  }

  const passwordHash = await hashPassword(input.password);

  const now = new Date();
  const periodEnd = new Date(now.getTime() + TRIAL_DURATION_DAYS * MS_PER_DAY);
  const defaultYear = deriveDefaultAcademicYear(now);
  const academicYearLabel = input.academic_year_label ?? defaultYear.label;
  const activeSemester: 1 | 2 = input.academic_year_label ? 1 : defaultYear.activeSemester;

  const tenantId = generateUuidV7();
  const userId = generateUuidV7();
  const accountId = generateUuidV7();
  const membershipId = generateUuidV7();
  const academicYearId = generateUuidV7();
  const subscriptionId = generateUuidV7();
  const auditLogId = generateUuidV7();

  const roles: StaffRole[] = Array.from(
    new Set<StaffRole>(["SCHOOL_ADMIN", ...(input.initial_roles ?? [])])
  );
  const levels = Array.from(new Set(input.levels));

  try {
    await withTenantContext(tenantId, async (tx: LokaAjarDbTransaction) => {
      await tx.insert(authUsers).values({
        id: userId,
        email: input.admin_email,
        email_verified: false,
        name: input.admin_name,
      });

      await tx.insert(authAccounts).values({
        id: accountId,
        user_id: userId,
        provider_id: "credential",
        account_id: userId,
        password_hash: passwordHash,
      });

      await tx.insert(tenants).values({
        id: tenantId,
        name: input.institution_name,
        institution_type: input.institution_type,
        levels,
        npsn: input.npsn,
        address: input.address,
        status: "ACTIVE",
      });

      await tx.insert(tenantMemberships).values({
        id: membershipId,
        tenant_id: tenantId,
        user_id: userId,
        roles,
        is_active: true,
      });

      await tx.insert(academicYears).values({
        id: academicYearId,
        tenant_id: tenantId,
        label: academicYearLabel,
        active_semester: activeSemester,
        is_current: true,
      });

      await tx.insert(tenantSubscriptions).values({
        id: subscriptionId,
        tenant_id: tenantId,
        plan_id: trialPlan.id,
        billing_cycle: "TRIAL",
        status: "ACTIVE",
        current_period_start: now,
        current_period_end: periodEnd,
        ai_units_balance: trialPlan.monthly_ai_units,
        auto_renew: false,
      });

      await tx.insert(tenantAuditLogs).values({
        id: auditLogId,
        tenant_id: tenantId,
        actor_user_id: userId,
        action: "SUBSCRIPTION_CHANGED",
        target_entity: "tenant_subscriptions",
        target_id: subscriptionId,
        metadata: {
          event: "TENANT_TRIAL_ACTIVATED",
          plan_code: trialPlan.code,
          ai_units_balance: trialPlan.monthly_ai_units,
          duration_days: TRIAL_DURATION_DAYS,
        },
      });
    });
  } catch (error) {
    if (extractPgErrorCode(error) === "23505") {
      throw new IdentityTenantError("DUPLICATE_CONFLICT", "Email sudah terdaftar.", 409);
    }
    throw error;
  }

  const signInResponse = await getAuth().api.signInEmail({
    body: {
      email: input.admin_email,
      password: input.password,
    },
    headers: buildAuthForwardHeaders(request.headers),
    asResponse: true,
  });

  if (!signInResponse.ok) {
    logger.error({
      module: "identity-tenant",
      event: "register_auto_signin_failed",
      tenant_id: tenantId,
      status_code: signInResponse.status,
    });
    throw new IdentityTenantError(
      "INTERNAL_ERROR",
      "Pendaftaran berhasil, namun gagal membuat sesi masuk.",
      500
    );
  }

  const setCookies =
    typeof signInResponse.headers.getSetCookie === "function"
      ? signInResponse.headers.getSetCookie()
      : [];

  return {
    tenant: {
      id: tenantId,
      name: input.institution_name,
      institution_type: input.institution_type,
      levels,
      npsn: input.npsn,
      status: "ACTIVE",
    },
    user: {
      id: userId,
      email: input.admin_email,
      name: input.admin_name,
    },
    membership: {
      id: membershipId,
      roles,
      active_role: "SCHOOL_ADMIN",
      is_active: true,
    },
    academic_year: {
      id: academicYearId,
      label: academicYearLabel,
      active_semester: activeSemester,
      is_current: true,
    },
    subscription: {
      id: subscriptionId,
      plan_code: trialPlan.code,
      plan_name: trialPlan.name,
      billing_cycle: "TRIAL",
      status: "ACTIVE",
      ai_units_balance: trialPlan.monthly_ai_units,
      auto_renew: false,
      current_period_start: now.toISOString(),
      current_period_end: periodEnd.toISOString(),
    },
    setCookies,
  };
}

export async function switchStaffRole(
  context: VerifiedStaffContext,
  targetRole: StaffRole,
  requestId?: string
): Promise<{
  active_tenant_id: string;
  active_role: StaffRole;
  available_roles: StaffRole[];
}> {
  if (!context.availableRoles.includes(targetRole)) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Peran yang dipilih tidak tersedia pada keanggotaan Anda.",
      403
    );
  }

  const db = getDb();
  const updated = await db
    .update(authSessions)
    .set({
      active_role: targetRole,
      updated_at: new Date(),
    })
    .where(and(eq(authSessions.id, context.sessionId), eq(authSessions.user_id, context.userId)))
    .returning({ id: authSessions.id });

  if (updated.length === 0) {
    throw new IdentityTenantError("UNAUTHORIZED", "Sesi tidak ditemukan.", 401);
  }

  logger.info({
    module: "identity-tenant",
    event: "staff_role_switched",
    request_id: requestId ?? null,
    tenant_id: context.tenantId,
    metadata: {
      active_role: targetRole,
    },
  });

  return {
    active_tenant_id: context.tenantId,
    active_role: targetRole,
    available_roles: context.availableRoles,
  };
}

export async function getTenantProfile(context: VerifiedStaffContext) {
  return withTenantContext(context.tenantId, async (tx) => {
    const [tenantRow] = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        institution_type: tenants.institution_type,
        levels: tenants.levels,
        npsn: tenants.npsn,
        address: tenants.address,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
        join_code_enabled: tenants.join_code_enabled,
        status: tenants.status,
      })
      .from(tenants)
      .where(eq(tenants.id, context.tenantId))
      .limit(1);

    if (!tenantRow) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    const [subscriptionRow] = await tx
      .select({
        id: tenantSubscriptions.id,
        billing_cycle: tenantSubscriptions.billing_cycle,
        status: tenantSubscriptions.status,
        ai_units_balance: tenantSubscriptions.ai_units_balance,
        auto_renew: tenantSubscriptions.auto_renew,
        current_period_start: tenantSubscriptions.current_period_start,
        current_period_end: tenantSubscriptions.current_period_end,
        plan_code: subscriptionPlans.code,
        plan_name: subscriptionPlans.name,
        max_teachers: subscriptionPlans.max_teachers,
        monthly_ai_units: subscriptionPlans.monthly_ai_units,
        max_concurrent_exam: subscriptionPlans.max_concurrent_exam,
      })
      .from(tenantSubscriptions)
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
      .where(
        and(
          eq(tenantSubscriptions.tenant_id, context.tenantId),
          eq(tenantSubscriptions.status, "ACTIVE")
        )
      )
      .limit(1);

    const [academicYearRow] = await tx
      .select({
        id: academicYears.id,
        label: academicYears.label,
        active_semester: academicYears.active_semester,
        is_current: academicYears.is_current,
      })
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    return {
      tenant: tenantRow,
      user: {
        id: context.userId,
        email: context.email,
        name: context.name,
        active_role: context.activeRole,
        available_roles: context.availableRoles,
      },
      academic_year: academicYearRow ?? null,
      subscription: subscriptionRow ?? null,
    };
  });
}

export async function listTenantMembers(context: VerifiedStaffContext) {
  return withTenantContext(context.tenantId, async (tx) => {
    const rows = await tx
      .select({
        id: tenantMemberships.id,
        user_id: tenantMemberships.user_id,
        name: authUsers.name,
        email: authUsers.email,
        roles: tenantMemberships.roles,
        nip_or_id: tenantMemberships.nip_or_id,
        is_active: tenantMemberships.is_active,
        created_at: tenantMemberships.created_at,
      })
      .from(tenantMemberships)
      .innerJoin(authUsers, eq(authUsers.id, tenantMemberships.user_id))
      .where(eq(tenantMemberships.tenant_id, context.tenantId))
      .orderBy(asc(tenantMemberships.created_at));

    return { members: rows };
  });
}

async function lockTenantRow(tx: LokaAjarDbTransaction, tenantId: string): Promise<void> {
  const [lockedTenant] = await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .for("update")
    .limit(1);

  if (!lockedTenant) {
    throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
  }
}

async function assertTeacherQuotaAvailable(
  tx: LokaAjarDbTransaction,
  tenantId: string
): Promise<void> {
  const [subRow] = await tx
    .select({
      maxTeachers: subscriptionPlans.max_teachers,
      currentPeriodEnd: tenantSubscriptions.current_period_end,
    })
    .from(tenantSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
    .where(
      and(eq(tenantSubscriptions.tenant_id, tenantId), eq(tenantSubscriptions.status, "ACTIVE"))
    )
    .limit(1);

  if (!subRow || subRow.currentPeriodEnd.getTime() <= Date.now()) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      "Paket langganan aktif sekolah tidak ditemukan atau telah berakhir. Silakan perpanjang di menu Langganan.",
      422
    );
  }

  const maxTeachers = subRow.maxTeachers;
  const countRows = await tx
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(tenantMemberships)
    .where(and(eq(tenantMemberships.tenant_id, tenantId), eq(tenantMemberships.is_active, true)));

  const activeCount = countRows[0]?.total ?? 0;
  if (activeCount >= maxTeachers) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      `Kuota maksimal guru/staf (${maxTeachers}) pada paket aktif telah tercapai.`,
      422
    );
  }
}

export async function createTenantMember(context: VerifiedStaffContext, input: CreateMemberInput) {
  if (input.password) {
    const check = validatePasswordStrength(input.password, input.email);
    if (!check.valid) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        check.message ?? "Kata sandi tidak valid.",
        400,
        [{ field: "password", issue: check.message ?? "Kata sandi lemah" }]
      );
    }
  }

  const passwordHash = input.password ? await hashPassword(input.password) : null;
  const roles = Array.from(new Set(input.roles));

  return withTenantContext(context.tenantId, async (tx) => {
    // Serialize membership mutations per tenant so parallel requests cannot overflow max_teachers
    await lockTenantRow(tx, context.tenantId);

    const [existingUser] = await tx
      .select({
        id: authUsers.id,
      })
      .from(authUsers)
      .where(eq(authUsers.email, input.email))
      .limit(1);

    let targetUserId: string;
    let targetName = input.name;

    if (existingUser) {
      const [existingMembership] = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenant_id, context.tenantId),
            eq(tenantMemberships.user_id, existingUser.id)
          )
        )
        .limit(1);

      if (existingMembership) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Pengguna dengan email tersebut sudah terdaftar di sekolah ini.",
          409
        );
      }

      throw new IdentityTenantError(
        "DUPLICATE_CONFLICT",
        "Email sudah terdaftar pada akun LokaAjar lain. Minta pengguna tersebut bergabung melalui Kode Gabung Sekolah.",
        409
      );
    } else {
      if (!passwordHash) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Kata sandi wajib diisi untuk akun staf baru.",
          400,
          [{ field: "password", issue: "Wajib diisi untuk staf baru" }]
        );
      }

      await assertTeacherQuotaAvailable(tx, context.tenantId);

      const candidateUserId = generateUuidV7();
      const [insertedUser] = await tx
        .insert(authUsers)
        .values({
          id: candidateUserId,
          email: input.email,
          email_verified: false,
          name: input.name,
        })
        .onConflictDoNothing({ target: authUsers.email })
        .returning({ id: authUsers.id, name: authUsers.name });

      if (insertedUser) {
        targetUserId = insertedUser.id;
        targetName = insertedUser.name;

        await tx.insert(authAccounts).values({
          id: generateUuidV7(),
          user_id: targetUserId,
          provider_id: "credential",
          account_id: targetUserId,
          password_hash: passwordHash,
        });
      } else {
        const [concurrentUser] = await tx
          .select({
            id: authUsers.id,
          })
          .from(authUsers)
          .where(eq(authUsers.email, input.email))
          .limit(1);

        if (concurrentUser) {
          const [concurrentMembership] = await tx
            .select({ id: tenantMemberships.id })
            .from(tenantMemberships)
            .where(
              and(
                eq(tenantMemberships.tenant_id, context.tenantId),
                eq(tenantMemberships.user_id, concurrentUser.id)
              )
            )
            .limit(1);

          if (concurrentMembership) {
            throw new IdentityTenantError(
              "DUPLICATE_CONFLICT",
              "Pengguna dengan email tersebut sudah terdaftar di sekolah ini.",
              409
            );
          }
        }

        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Email sudah terdaftar pada akun LokaAjar lain. Minta pengguna tersebut bergabung melalui Kode Gabung Sekolah.",
          409
        );
      }
    }

    const membershipId = generateUuidV7();
    try {
      await tx.insert(tenantMemberships).values({
        id: membershipId,
        tenant_id: context.tenantId,
        user_id: targetUserId,
        roles,
        nip_or_id: input.nip_or_id,
        is_active: true,
      });
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Pengguna dengan email tersebut sudah terdaftar di sekolah ini.",
          409
        );
      }
      throw error;
    }

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      actor_user_id: context.userId,
      action: "ROLE_UPDATED",
      target_entity: "tenant_memberships",
      target_id: membershipId,
      metadata: {
        event: "MEMBER_ADDED",
        roles,
      },
    });

    return {
      member: {
        id: membershipId,
        user_id: targetUserId,
        name: targetName,
        email: input.email,
        roles,
        nip_or_id: input.nip_or_id,
        is_active: true,
      },
    };
  });
}

export async function updateTenantMember(
  context: VerifiedStaffContext,
  membershipId: string,
  input: UpdateMemberInput
) {
  if (!isValidUuid(membershipId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID keanggotaan tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    await lockTenantRow(tx, context.tenantId);

    const [existing] = await tx
      .select({
        id: tenantMemberships.id,
        user_id: tenantMemberships.user_id,
        roles: tenantMemberships.roles,
        nip_or_id: tenantMemberships.nip_or_id,
        is_active: tenantMemberships.is_active,
      })
      .from(tenantMemberships)
      .where(
        and(
          eq(tenantMemberships.id, membershipId),
          eq(tenantMemberships.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Keanggotaan tidak ditemukan.", 404);
    }

    const nextRoles = input.roles ? Array.from(new Set(input.roles)) : existing.roles;
    const nextIsActive = input.is_active ?? existing.is_active;
    const nextNipOrId = input.nip_or_id !== undefined ? input.nip_or_id : existing.nip_or_id;

    if (!existing.is_active && nextIsActive) {
      await assertTeacherQuotaAvailable(tx, context.tenantId);
    }

    const losesAdminPrivilege =
      existing.roles.includes("SCHOOL_ADMIN") &&
      existing.is_active &&
      (!nextIsActive || !nextRoles.includes("SCHOOL_ADMIN"));

    if (losesAdminPrivilege) {
      const otherAdmins = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenant_id, context.tenantId),
            eq(tenantMemberships.is_active, true),
            sql`${tenantMemberships.roles} @> ARRAY['SCHOOL_ADMIN']::text[]`,
            sql`${tenantMemberships.id} <> ${existing.id}::uuid`
          )
        );

      if (otherAdmins.length === 0) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Sekolah harus memiliki minimal satu Admin Sekolah aktif.",
          409
        );
      }
    }

    const [updated] = await tx
      .update(tenantMemberships)
      .set({
        roles: nextRoles,
        is_active: nextIsActive,
        nip_or_id: nextNipOrId,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(tenantMemberships.id, existing.id),
          eq(tenantMemberships.tenant_id, context.tenantId)
        )
      )
      .returning({
        id: tenantMemberships.id,
        user_id: tenantMemberships.user_id,
        roles: tenantMemberships.roles,
        nip_or_id: tenantMemberships.nip_or_id,
        is_active: tenantMemberships.is_active,
      });

    await tx.insert(tenantAuditLogs).values({
      id: generateUuidV7(),
      tenant_id: context.tenantId,
      actor_user_id: context.userId,
      action: "ROLE_UPDATED",
      target_entity: "tenant_memberships",
      target_id: existing.id,
      metadata: {
        previous_roles: existing.roles,
        next_roles: nextRoles,
        previous_is_active: existing.is_active,
        next_is_active: nextIsActive,
      },
    });

    return { member: updated };
  });
}
