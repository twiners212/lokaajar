import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleExamEngineRouteError,
  parseOptionalStrictJsonBody,
} from "@/modules/exam-engine/http";
import { proctorActionNoteSchema } from "@/modules/exam-engine/schemas";
import { markExamStudentAbsent } from "@/modules/exam-engine/staff-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; studentId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "PROCTOR", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseOptionalStrictJsonBody(request, proctorActionNoteSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id, studentId } = await context.params;
    const data = await markExamStudentAbsent(staff, id, studentId, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_student_mark_absent_failed",
    });
  }
}
