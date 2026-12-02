import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import { handlePsychometricsRouteError } from "@/modules/psychometrics-ctt/http";
import { getExamSessionResults } from "@/modules/psychometrics-ctt/service";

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
    const data = await getExamSessionResults(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePsychometricsRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_results_failed",
    });
  }
}
