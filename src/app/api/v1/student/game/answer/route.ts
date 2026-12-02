import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
} from "@/modules/classroom-games/http";
import { studentGameAnswerSchema } from "@/modules/classroom-games/schemas";
import { submitStudentGameAnswer } from "@/modules/classroom-games/service";
import { requireGameParticipantSession } from "@/modules/classroom-games/session-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const claims = requireGameParticipantSession(request);
    tenantId = claims.tenant_id;

    const parsed = await parseStrictJsonBody(request, studentGameAnswerSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await submitStudentGameAnswer(claims, null, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "student_game_answer_failed",
    });
  }
}
