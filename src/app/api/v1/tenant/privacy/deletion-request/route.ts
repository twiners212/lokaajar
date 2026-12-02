import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import {
  handlePrivacyRouteError,
  parseOptionalStrictJsonBody,
  parseStrictJsonBody,
} from "@/modules/privacy/http";
import { cancelTenantDeletionSchema, requestTenantDeletionSchema } from "@/modules/privacy/schemas";
import {
  cancelTenantDeletion,
  getPendingTenantDeletionStatus,
  requestTenantDeletion,
} from "@/modules/privacy/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  try {
    const data = await getPendingTenantDeletionStatus(request);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      event: "tenant_privacy_deletion_status_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, requestTenantDeletionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await requestTenantDeletion(staff, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_privacy_deletion_request_failed",
    });
  }
}

export async function DELETE(request: Request): Promise<Response> {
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
