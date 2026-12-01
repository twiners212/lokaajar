import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import {
  createStudentSchema,
  listStudentsQuerySchema,
  parseStrictQueryParams,
} from "@/modules/identity-tenant/master-schemas";
import { createStudent, listStudents } from "@/modules/identity-tenant/master-service";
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

    const query = parseStrictQueryParams(request.url, listStudentsQuerySchema);
    const data = await listStudents(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "students_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createStudentSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createStudent(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "students_create_failed",
    });
  }
}
