import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStudentGameJoinRateLimit } from "@/lib/rate-limit";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
} from "@/modules/classroom-games/http";
import { studentGameLookupSchema } from "@/modules/classroom-games/schemas";
import { lookupGameSessionForStudent } from "@/modules/classroom-games/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rateLimit = checkStudentGameJoinRateLimit(request);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan pencarian ruang permainan. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, studentGameLookupSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const data = await lookupGameSessionForStudent(parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      event: "student_game_lookup_failed",
    });
  }
}
