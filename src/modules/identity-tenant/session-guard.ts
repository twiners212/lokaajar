import { and, eq } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import { tenantMemberships, tenants } from "../../db/schema";
import { STAFF_ROLES, type StaffRole, type TenantStatus } from "../../db/schema/types";
import { getAuth } from "../../lib/auth";
import type { ApiErrorCode, ApiErrorDetail } from "../../lib/api-response";
import { isValidUuid } from "../../lib/uuid";

export class IdentityTenantError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: ApiErrorDetail[];

  constructor(code: ApiErrorCode, message: string, status: number, details?: ApiErrorDetail[]) {
    super(message);
    this.name = "IdentityTenantError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface VerifiedStaffContext {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  tenantId: string;
  tenantStatus: TenantStatus;
  activeRole: StaffRole;
  availableRoles: StaffRole[];
  membershipId: string;
}

function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/**
 * Verifies Better Auth session cookie and enforces:
 * 1) Valid staff session (`401 UNAUTHORIZED` otherwise)
 * 2) Server-derived `tenant_id` (never from request payload)
 * 3) Active membership inside `withTenantContext` (`403 MEMBERSHIP_DEACTIVATED` if deactivated)
 * 4) Active role validation against `membership.roles` and `allowedRoles` (`403 FORBIDDEN_ROLE`)
 */
export async function requireStaffSession(
  request: Request,
  options: {
    allowedRoles?: readonly StaffRole[];
    requireActiveRole?: boolean;
  } = {}
): Promise<VerifiedStaffContext> {
  const sessionResult = await getAuth().api.getSession({
    headers: request.headers,
  });

  if (!sessionResult?.session || !sessionResult?.user) {
    throw new IdentityTenantError("UNAUTHORIZED", "Sesi tidak valid atau telah berakhir.", 401);
  }

  const rawSession = sessionResult.session as {
    id: string;
    userId: string;
    activeTenantId?: string | null;
    activeRole?: string | null;
  };
  const rawUser = sessionResult.user as {
    id: string;
    email: string;
    name: string;
  };

  const tenantId =
    typeof rawSession.activeTenantId === "string" ? rawSession.activeTenantId.trim() : "";

  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Akun belum terhubung ke instansi sekolah aktif.",
      403
    );
  }

  const membershipSnapshot = await withTenantContext(
    tenantId,
    async (tx: LokaAjarDbTransaction) => {
      const rows = await tx
        .select({
          membershipId: tenantMemberships.id,
          roles: tenantMemberships.roles,
          isActive: tenantMemberships.is_active,
          tenantStatus: tenants.status,
        })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenant_id))
        .where(
          and(eq(tenantMemberships.tenant_id, tenantId), eq(tenantMemberships.user_id, rawUser.id))
        )
        .limit(1);

      return rows[0] ?? null;
    }
  );

  if (!membershipSnapshot) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Keanggotaan pada sekolah ini tidak ditemukan.",
      403
    );
  }

  if (!membershipSnapshot.isActive) {
    throw new IdentityTenantError(
      "MEMBERSHIP_DEACTIVATED",
      "Keanggotaan Anda telah dinonaktifkan oleh Admin Sekolah.",
      403
    );
  }

  if (membershipSnapshot.tenantStatus !== "ACTIVE") {
    throw new IdentityTenantError("FORBIDDEN_ROLE", "Status instansi sekolah tidak aktif.", 403);
  }

  const availableRoles = membershipSnapshot.roles;
  const requireActiveRole = options.requireActiveRole ?? true;
  const activeRole = isStaffRole(rawSession.activeRole) ? rawSession.activeRole : availableRoles[0];

  if (!activeRole || (requireActiveRole && !availableRoles.includes(activeRole))) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Peran aktif Anda tidak lagi tersedia pada keanggotaan ini.",
      403
    );
  }

  if (options.allowedRoles && !options.allowedRoles.includes(activeRole)) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Peran aktif Anda tidak memiliki akses ke operasi ini.",
      403
    );
  }

  return {
    userId: rawUser.id,
    email: rawUser.email,
    name: rawUser.name,
    sessionId: rawSession.id,
    tenantId,
    tenantStatus: membershipSnapshot.tenantStatus,
    activeRole,
    availableRoles,
    membershipId: membershipSnapshot.membershipId,
  };
}
