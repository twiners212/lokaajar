import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError } from "@/modules/identity-tenant/http";
import {
  cpReferenceQuerySchema,
  parseStrictQueryParams,
} from "@/modules/identity-tenant/master-schemas";
import { listCpReferences } from "@/modules/identity-tenant/master-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request);
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, cpReferenceQuerySchema);
    const data = await listCpReferences(query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "cp_references_list_failed",
    });
  }
}
