import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleExamEngineRouteError,
  parseOptionalStrictJsonBody,
} from "@/modules/exam-engine/http";
import { publishExamSessionSchema } from "@/modules/exam-engine/schemas";
import { publishExamSession } from "@/modules/exam-engine/staff-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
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

    const parsed = await parseOptionalStrictJsonBody(request, publishExamSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await publishExamSession(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_publish_failed",
    });
  }
}
