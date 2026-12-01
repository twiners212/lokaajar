import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { updateClassroomSchema } from "@/modules/identity-tenant/master-schemas";
import { deleteClassroom, updateClassroom } from "@/modules/identity-tenant/master-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateClassroomSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateClassroom(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "classrooms_update_failed",
    });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await deleteClassroom(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "classrooms_delete_failed",
    });
  }
}
