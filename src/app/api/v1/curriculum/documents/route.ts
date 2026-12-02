import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleCurriculumRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/curriculum-admin/http";
import {
  createCurriculumDocumentSchema,
  listCurriculumDocumentsQuerySchema,
} from "@/modules/curriculum-admin/schemas";
import {
  createCurriculumDocument,
  listCurriculumDocuments,
} from "@/modules/curriculum-admin/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER", "SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listCurriculumDocumentsQuerySchema);
    const data = await listCurriculumDocuments(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_documents_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createCurriculumDocumentSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createCurriculumDocument(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_create_failed",
    });
  }
}
