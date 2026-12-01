import { apiError } from "../../lib/api-response";
import { logger } from "../../lib/logger";
import { captureModuleError } from "../../lib/sentry";
import { AiGatewayError } from "../ai-gateway/schemas";
import { parseStrictJsonBody } from "../identity-tenant/http";
import { parseStrictQueryParams } from "../identity-tenant/master-schemas";
import { IdentityTenantError } from "../identity-tenant/session-guard";

export { parseStrictJsonBody, parseStrictQueryParams };

export function handleCurriculumRouteError(
  error: unknown,
  context: { requestId: string; event: string; tenantId?: string | null }
): Response {
  if (error instanceof IdentityTenantError || error instanceof AiGatewayError) {
    return apiError(error.code, error.message, error.status, {
      requestId: context.requestId,
      details: error.details,
    });
  }

  logger.error({
    module: "curriculum-admin",
    event: context.event,
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    status_code: 500,
    error,
  });

  captureModuleError(error, {
    module: "curriculum-admin",
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    event: context.event,
  });

  return apiError("INTERNAL_ERROR", "Terjadi kesalahan pada layanan kurikulum.", 500, {
    requestId: context.requestId,
  });
}
