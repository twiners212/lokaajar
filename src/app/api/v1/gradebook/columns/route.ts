import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleGradebookRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/gradebook-erapor/http";
import {
  createGradebookColumnSchema,
  listGradebookColumnsQuerySchema,
} from "@/modules/gradebook-erapor/schemas";
import { createGradebookColumn, listGradebookColumns } from "@/modules/gradebook-erapor/service";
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

    const query = parseStrictQueryParams(request.url, listGradebookColumnsQuerySchema);
    const data = await listGradebookColumns(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_columns_list_failed",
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

    const parsed = await parseStrictJsonBody(request, createGradebookColumnSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createGradebookColumn(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_column_create_failed",
    });
  }
}
