import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleExamEngineRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/exam-engine/http";
import {
  createExamSessionSchema,
  listExamSessionsQuerySchema,
} from "@/modules/exam-engine/schemas";
import { createExamSession, listExamSessions } from "@/modules/exam-engine/staff-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN", "PROCTOR"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listExamSessionsQuerySchema);
    const { exam_sessions, pagination } = await listExamSessions(staff, query);
    return apiSuccess({ exam_sessions }, { requestId, pagination });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_sessions_list_failed",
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

    const parsed = await parseStrictJsonBody(request, createExamSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createExamSession(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_sessions_create_failed",
    });
  }
}
