import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleClassroomGamesRouteError } from "@/modules/classroom-games/http";
import { getStudentGameState } from "@/modules/classroom-games/service";
import { requireGameParticipantSession } from "@/modules/classroom-games/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const claims = requireGameParticipantSession(request);
    tenantId = claims.tenant_id;

    const data = await getStudentGameState(claims);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "student_game_state_failed",
    });
  }
}
