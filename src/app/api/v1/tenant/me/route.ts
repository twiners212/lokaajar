import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError } from "@/modules/identity-tenant/http";
import { getTenantProfile } from "@/modules/identity-tenant/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request);
    tenantId = staff.tenantId;

    const profile = await getTenantProfile(staff);
    return apiSuccess(profile, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_me_failed",
    });
  }
}
