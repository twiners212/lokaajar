import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { switchRoleSchema } from "@/modules/identity-tenant/schemas";
import { switchStaffRole } from "@/modules/identity-tenant/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { requireActiveRole: false });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, switchRoleSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await switchStaffRole(staff, parsed.data.role, requestId);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "auth_switch_role_failed",
    });
  }
}
