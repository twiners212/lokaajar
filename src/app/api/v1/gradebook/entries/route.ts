import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleGradebookRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/gradebook-erapor/http";
import {
  listGradebookEntriesQuerySchema,
  patchGradebookEntriesFlexibleSchema,
} from "@/modules/gradebook-erapor/schemas";
import { listGradebookEntries, upsertGradebookEntries } from "@/modules/gradebook-erapor/service";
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

    const query = parseStrictQueryParams(request.url, listGradebookEntriesQuerySchema);
    const data = await listGradebookEntries(staff, query.column_id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_entries_list_failed",
    });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(
      request,
      patchGradebookEntriesFlexibleSchema,
      requestId
    );
    if (!parsed.ok) {
      return parsed.response;
    }

    const entriesList = "entries" in parsed.data ? parsed.data.entries : [parsed.data];
    const data = await upsertGradebookEntries(staff, entriesList);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_entries_patch_failed",
    });
  }
}
