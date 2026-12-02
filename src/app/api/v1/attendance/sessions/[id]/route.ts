import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleGradebookRouteError, parseStrictJsonBody } from "@/modules/gradebook-erapor/http";
import { updateAttendanceSessionSchema } from "@/modules/gradebook-erapor/schemas";
import {
  deleteAttendanceSession,
  getAttendanceSessionById,
  updateAttendanceSession,
} from "@/modules/gradebook-erapor/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await getAttendanceSessionById(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "attendance_session_get_failed",
    });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateAttendanceSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateAttendanceSession(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "attendance_session_update_failed",
    });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await deleteAttendanceSession(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "attendance_session_delete_failed",
    });
  }
}
