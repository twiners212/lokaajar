import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { createMemberSchema } from "@/modules/identity-tenant/schemas";
import { createTenantMember, listTenantMembers } from "@/modules/identity-tenant/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const data = await listTenantMembers(staff);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_members_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createMemberSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createTenantMember(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_members_create_failed",
    });
  }
}
