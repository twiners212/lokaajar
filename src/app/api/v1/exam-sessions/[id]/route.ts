import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleExamEngineRouteError, parseStrictJsonBody } from "@/modules/exam-engine/http";
import { updateExamSessionSchema } from "@/modules/exam-engine/schemas";
import {
  deleteExamSession,
  getExamSessionById,
  updateExamSession,
} from "@/modules/exam-engine/staff-service";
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
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "PROCTOR"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await getExamSessionById(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_get_failed",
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

    const parsed = await parseStrictJsonBody(request, updateExamSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateExamSession(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_update_failed",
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
    const data = await deleteExamSession(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_delete_failed",
    });
  }
}
