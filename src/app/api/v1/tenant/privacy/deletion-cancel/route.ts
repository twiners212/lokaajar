import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handlePrivacyRouteError, parseOptionalStrictJsonBody } from "@/modules/privacy/http";
import { cancelTenantDeletionSchema } from "@/modules/privacy/schemas";
import { cancelTenantDeletion } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  try {
    const parsed = await parseOptionalStrictJsonBody(
      request,
      cancelTenantDeletionSchema,
      requestId
    );
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await cancelTenantDeletion(request, parsed.data ?? {});
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      event: "tenant_privacy_deletion_cancel_failed",
    });
  }
}
