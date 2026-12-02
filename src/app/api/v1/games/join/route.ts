import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStudentGameJoinRateLimit } from "@/lib/rate-limit";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
} from "@/modules/classroom-games/http";
import { studentGameJoinSchema } from "@/modules/classroom-games/schemas";
import { joinGameSession } from "@/modules/classroom-games/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rateLimit = checkStudentGameJoinRateLimit(request);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan bergabung ke permainan. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, studentGameJoinSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const { payload, setCookieHeader } = await joinGameSession(parsed.data, request);
    const headers = new Headers();
    headers.append("set-cookie", setCookieHeader);

    return apiSuccess(payload, { requestId, headers });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      event: "game_join_failed",
    });
  }
}
