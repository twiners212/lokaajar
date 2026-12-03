import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import { handlePrivacyRouteError } from "@/modules/privacy/http";
import { exportTenantPrivacyArchive } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const archive = await exportTenantPrivacyArchive(staff);
    return apiSuccess(archive, {
      requestId,
      headers: {
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      tenantId,
      event: "privacy_export_tenant_data_failed",
    });
  }
}
