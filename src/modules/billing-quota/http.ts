import { apiError } from "../../lib/api-response";
import { logger } from "../../lib/logger";
import { captureModuleError } from "../../lib/sentry";
import { parseOptionalStrictJsonBody } from "../exam-engine/http";
import { parseStrictJsonBody } from "../identity-tenant/http";
import { parseStrictQueryParams } from "../identity-tenant/master-schemas";
import { IdentityTenantError } from "../identity-tenant/session-guard";
import { BillingQuotaError } from "./schemas";

export { parseOptionalStrictJsonBody, parseStrictJsonBody, parseStrictQueryParams };

export function handleBillingRouteError(
  error: unknown,
  context: { requestId: string; event: string; tenantId?: string | null }
): Response {
  if (error instanceof BillingQuotaError || error instanceof IdentityTenantError) {
    return apiError(error.code, error.message, error.status, {
      requestId: context.requestId,
      details: error.details,
    });
  }

  logger.error({
    module: "billing-quota",
    event: context.event,
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    status_code: 500,
    error,
  });

  captureModuleError(error, {
    module: "billing-quota",
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    event: context.event,
  });

  return apiError(
    "INTERNAL_ERROR",
    "Terjadi kesalahan pada layanan langganan dan pembayaran.",
    500,
    {
      requestId: context.requestId,
    }
  );
}
