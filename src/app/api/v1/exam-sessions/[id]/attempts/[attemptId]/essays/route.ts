import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import {
  handlePsychometricsRouteError,
  parseStrictJsonBody,
} from "@/modules/psychometrics-ctt/http";
import { gradeAttemptEssaysSchema } from "@/modules/psychometrics-ctt/schemas";
import {
  getAttemptEssaysForGrading,
  gradeAttemptEssays,
} from "@/modules/psychometrics-ctt/service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; attemptId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { id, attemptId } = await context.params;
    const data = await getAttemptEssaysForGrading(staff, id, attemptId);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePsychometricsRouteError(error, {
      requestId,
      tenantId,
      event: "exam_attempt_essays_get_failed",
    });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; attemptId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, gradeAttemptEssaysSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id, attemptId } = await context.params;
    const data = await gradeAttemptEssays(staff, id, attemptId, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePsychometricsRouteError(error, {
      requestId,
      tenantId,
      event: "exam_attempt_essays_grade_failed",
    });
  }
}
