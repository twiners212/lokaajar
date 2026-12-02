import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleGradebookRouteError, parseStrictJsonBody } from "@/modules/gradebook-erapor/http";
import { batchUpdateGradebookEntriesSchema } from "@/modules/gradebook-erapor/schemas";
import { upsertGradebookEntries } from "@/modules/gradebook-erapor/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, batchUpdateGradebookEntriesSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await upsertGradebookEntries(staff, parsed.data.entries);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_entries_batch_patch_failed",
    });
  }
}
