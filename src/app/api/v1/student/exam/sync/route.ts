import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStudentExamSyncRateLimit } from "@/lib/rate-limit";
import { handleExamEngineRouteError, parseStrictJsonBody } from "@/modules/exam-engine/http";
import { studentExamSyncSchema } from "@/modules/exam-engine/schemas";
import { requireStudentExamSession } from "@/modules/exam-engine/session-guard";
import { syncStudentExamAttempt } from "@/modules/exam-engine/student-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const claims = requireStudentExamSession(request);
    tenantId = claims.tenant_id;

    const rateLimit = checkStudentExamSyncRateLimit(claims.attempt_id);
    if (!rateLimit.allowed) {
      return apiError(
        "RATE_LIMIT_EXCEEDED",
        "Terlalu banyak permintaan sinkronisasi dalam waktu singkat.",
        429,
        {
          requestId,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const parsed = await parseStrictJsonBody(request, studentExamSyncSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const result = await syncStudentExamAttempt(claims, parsed.data, request);
    const headers = new Headers();
    if (result.setCookieHeader) {
      headers.append("set-cookie", result.setCookieHeader);
    }

    return apiSuccess(result.data, { requestId, headers });
  } catch (error) {
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "student_exam_sync_failed",
    });
  }
}
