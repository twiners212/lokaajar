import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleCurriculumRouteError, parseStrictJsonBody } from "@/modules/curriculum-admin/http";
import { updateCurriculumDocumentSchema } from "@/modules/curriculum-admin/schemas";
import {
  deleteCurriculumDocument,
  getCurriculumDocument,
  updateCurriculumDocument,
} from "@/modules/curriculum-admin/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER", "SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await getCurriculumDocument(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_get_failed",
    });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateCurriculumDocumentSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateCurriculumDocument(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_update_failed",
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
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await deleteCurriculumDocument(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_delete_failed",
    });
  }
}
