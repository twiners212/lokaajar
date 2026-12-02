import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleGradebookRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/gradebook-erapor/http";
import {
  listAttendanceQuerySchema,
  upsertAttendanceSessionSchema,
} from "@/modules/gradebook-erapor/schemas";
import { listAttendance, upsertAttendanceSession } from "@/modules/gradebook-erapor/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listAttendanceQuerySchema);
    const data = await listAttendance(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "attendance_sessions_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, upsertAttendanceSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const result = await upsertAttendanceSession(staff, parsed.data);
    return apiSuccess(result, { requestId, status: result.created ? 201 : 200 });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "attendance_sessions_create_failed",
    });
  }
}
