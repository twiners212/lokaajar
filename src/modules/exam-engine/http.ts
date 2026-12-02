import { ZodError } from "zod";
import { apiError, type ApiErrorDetail } from "../../lib/api-response";
import { logger } from "../../lib/logger";
import { captureModuleError } from "../../lib/sentry";
import { parseStrictJsonBody } from "../identity-tenant/http";
import { parseStrictQueryParams } from "../identity-tenant/master-schemas";
import { IdentityTenantError } from "../identity-tenant/session-guard";

export { parseStrictJsonBody, parseStrictQueryParams };

/**
 * Parses an optional JSON body strictly against a Zod schema.
 * Empty body (`""` / whitespace) validates `{}` against the schema so callers
 * can invoke endpoints like `/publish`, `/unlock`, `/submit` with no body or `{}`.
 */
export async function parseOptionalStrictJsonBody<T>(
  request: Request,
  schema: {
    safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: ZodError };
  },
  requestId?: string
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: apiError("VALIDATION_ERROR", "Body permintaan tidak dapat dibaca.", 400, {
        requestId,
      }),
    };
  }

  let rawBody: unknown = {};
  if (rawText.trim().length > 0) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        response: apiError(
          "VALIDATION_ERROR",
          "Body permintaan harus berupa JSON yang valid.",
          400,
          {
            requestId,
          }
        ),
      };
    }
  }

  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    const details: ApiErrorDetail[] = parsed.error.issues.map((issue) => ({
      ...(issue.path.length > 0 ? { field: issue.path.join(".") } : {}),
      issue: issue.message,
    }));

    return {
      ok: false,
      response: apiError("VALIDATION_ERROR", "Input tidak valid.", 400, {
        requestId,
        details,
      }),
    };
  }

  return { ok: true, data: parsed.data };
}

export function handleExamEngineRouteError(
  error: unknown,
  context: { requestId: string; event: string; tenantId?: string | null }
): Response {
  if (error instanceof IdentityTenantError) {
    return apiError(error.code, error.message, error.status, {
      requestId: context.requestId,
      details: error.details,
    });
  }

  logger.error({
    module: "exam-engine",
    event: context.event,
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    status_code: 500,
    error,
  });

  captureModuleError(error, {
    module: "exam-engine",
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    event: context.event,
  });

  return apiError("INTERNAL_ERROR", "Terjadi kesalahan pada layanan mesin ujian.", 500, {
    requestId: context.requestId,
  });
}
