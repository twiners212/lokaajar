import { apiSuccess, getRequestId } from "@/lib/api-response";
import { isValidUuid } from "@/lib/uuid";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
} from "@/modules/classroom-games/http";
import { studentGameAnswerSchema } from "@/modules/classroom-games/schemas";
import { submitStudentGameAnswer } from "@/modules/classroom-games/service";
import { requireGameParticipantSession } from "@/modules/classroom-games/session-guard";
import { IdentityTenantError } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new IdentityTenantError("VALIDATION_ERROR", "ID sesi permainan tidak valid.", 400, [
        { field: "id", issue: "Format UUID tidak valid" },
      ]);
    }

    const claims = requireGameParticipantSession(request, id);
    tenantId = claims.tenant_id;

    const parsed = await parseStrictJsonBody(request, studentGameAnswerSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await submitStudentGameAnswer(claims, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "game_session_answer_failed",
    });
  }
}
