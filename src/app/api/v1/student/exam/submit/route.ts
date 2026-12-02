import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleExamEngineRouteError,
  parseOptionalStrictJsonBody,
} from "@/modules/exam-engine/http";
import { studentExamSubmitSchema } from "@/modules/exam-engine/schemas";
import { requireStudentExamSession } from "@/modules/exam-engine/session-guard";
import { submitStudentExamAttempt } from "@/modules/exam-engine/student-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const claims = requireStudentExamSession(request);
    tenantId = claims.tenant_id;

    const parsed = await parseOptionalStrictJsonBody(request, studentExamSubmitSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await submitStudentExamAttempt(claims, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "student_exam_submit_failed",
    });
  }
}
