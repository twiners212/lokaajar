import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStudentExamJoinRateLimit } from "@/lib/rate-limit";
import { handleExamEngineRouteError, parseStrictJsonBody } from "@/modules/exam-engine/http";
import { studentExamJoinSchema } from "@/modules/exam-engine/schemas";
import { joinExamSessionForStudent } from "@/modules/exam-engine/student-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rateLimit = checkStudentExamJoinRateLimit(request);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan bergabung ke sesi ujian. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, studentExamJoinSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const { payload, setCookieHeader } = await joinExamSessionForStudent(parsed.data, request);
    const headers = new Headers();
    headers.append("set-cookie", setCookieHeader);

    return apiSuccess(payload, { requestId, headers });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      event: "student_exam_join_failed",
    });
  }
}
