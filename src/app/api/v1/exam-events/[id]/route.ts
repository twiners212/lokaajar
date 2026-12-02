import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleExamEngineRouteError, parseStrictJsonBody } from "@/modules/exam-engine/http";
import { updateExamEventSchema } from "@/modules/exam-engine/schemas";
import {
  deleteExamEvent,
  getExamEventById,
  updateExamEvent,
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
      allowedRoles: ["SCHOOL_ADMIN", "TEACHER", "PROCTOR"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await getExamEventById(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_event_get_failed",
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
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateExamEventSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateExamEvent(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_event_update_failed",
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
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await deleteExamEvent(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_event_delete_failed",
    });
  }
}
