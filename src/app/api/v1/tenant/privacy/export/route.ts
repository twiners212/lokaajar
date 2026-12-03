import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import { handlePrivacyRouteError, parseStrictQueryParams } from "@/modules/privacy/http";
import { exportTenantPrivacyQuerySchema } from "@/modules/privacy/schemas";
import { exportTenantPrivacyArchive } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, exportTenantPrivacyQuerySchema);
    const archive = await exportTenantPrivacyArchive(staff);
    const headers = new Headers({
      "cache-control": "no-store",
    });
    if (query.download) {
      headers.set(
        "content-disposition",
        `attachment; filename="lokaajar-privacy-export-${staff.tenantId.slice(0, 8)}.json"`
      );
    }

    return apiSuccess(archive, { requestId, headers });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_privacy_export_failed",
    });
  }
}
