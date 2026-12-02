import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleExamEngineRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/exam-engine/http";
import { createExamEventSchema, listExamEventsQuerySchema } from "@/modules/exam-engine/schemas";
import { createExamEvent, listExamEvents } from "@/modules/exam-engine/staff-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN", "TEACHER", "PROCTOR"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listExamEventsQuerySchema);
    const data = await listExamEvents(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_events_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createExamEventSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createExamEvent(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_events_create_failed",
    });
  }
}
