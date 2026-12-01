import { apiError } from "../../lib/api-response";
import { logger } from "../../lib/logger";
import { captureModuleError } from "../../lib/sentry";
import { AiGatewayError } from "../ai-gateway/schemas";
import { parseStrictJsonBody } from "../identity-tenant/http";
import { parseStrictQueryParams } from "../identity-tenant/master-schemas";
import { readMultipartUploadFile } from "../identity-tenant/master-service";
import { IdentityTenantError } from "../identity-tenant/session-guard";

export { parseStrictJsonBody, parseStrictQueryParams, readMultipartUploadFile };

export function handleQuestionBankRouteError(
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
    module: "question-bank",
    event: context.event,
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    status_code: 500,
    error,
  });

  captureModuleError(error, {
    module: "question-bank",
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    event: context.event,
  });

  return apiError("INTERNAL_ERROR", "Terjadi kesalahan pada layanan bank soal.", 500, {
    requestId: context.requestId,
  });
}
