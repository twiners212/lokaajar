import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleClassroomGamesRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/classroom-games/http";
import {
  createGameSessionSchema,
  listGameSessionsQuerySchema,
} from "@/modules/classroom-games/schemas";
import { createGameSession, listGameSessions } from "@/modules/classroom-games/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listGameSessionsQuerySchema);
    const { game_sessions, pagination } = await listGameSessions(staff, query);
    return apiSuccess({ game_sessions }, { requestId, pagination });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "game_sessions_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createGameSessionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createGameSession(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleClassroomGamesRouteError(error, {
      requestId,
      tenantId,
      event: "game_sessions_create_failed",
    });
  }
}
