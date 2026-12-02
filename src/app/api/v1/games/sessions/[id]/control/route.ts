import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
} from "@/modules/classroom-games/http";
import { controlGameSessionSchema } from "@/modules/classroom-games/schemas";
import { controlGameSession } from "@/modules/classroom-games/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, controlGameSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await controlGameSession(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "game_session_control_failed",
    });
  }
}
