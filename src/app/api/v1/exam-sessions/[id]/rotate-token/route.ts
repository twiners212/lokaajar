import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleExamEngineRouteError } from "@/modules/exam-engine/http";
import { rotateExamSessionToken } from "@/modules/exam-engine/staff-service";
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
      allowedRoles: ["SCHOOL_ADMIN", "PROCTOR", "TEACHER"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await rotateExamSessionToken(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_rotate_token_failed",
    });
  }
}
