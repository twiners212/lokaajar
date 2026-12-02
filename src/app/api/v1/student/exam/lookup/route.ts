import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStudentExamJoinRateLimit } from "@/lib/rate-limit";
import { handleExamEngineRouteError, parseStrictJsonBody } from "@/modules/exam-engine/http";
import { studentExamLookupSchema } from "@/modules/exam-engine/schemas";
import { lookupExamSessionForStudent } from "@/modules/exam-engine/student-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rateLimit = checkStudentExamJoinRateLimit(request);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan pencarian sesi ujian. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, studentExamLookupSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const data = await lookupExamSessionForStudent(parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      event: "student_exam_lookup_failed",
    });
  }
}
