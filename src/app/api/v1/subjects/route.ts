import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { createSubjectSchema } from "@/modules/identity-tenant/master-schemas";
import { createSubject, listSubjects } from "@/modules/identity-tenant/master-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN", "TEACHER"],
    });
    tenantId = staff.tenantId;

    const data = await listSubjects(staff);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "subjects_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createSubjectSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createSubject(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "subjects_create_failed",
    });
  }
}
