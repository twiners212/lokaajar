import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleCurriculumRouteError } from "@/modules/curriculum-admin/http";
import { cloneSharedCurriculumDocument } from "@/modules/curriculum-admin/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await cloneSharedCurriculumDocument(staff, id);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_clone_failed",
    });
  }
}
