import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleExamEngineRouteError } from "@/modules/exam-engine/http";
import { getExamSessionMonitor } from "@/modules/exam-engine/staff-service";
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
      allowedRoles: ["TEACHER", "PROCTOR", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await getExamSessionMonitor(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_monitor_failed",
    });
  }
}
