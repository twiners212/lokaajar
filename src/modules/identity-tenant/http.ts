import { ZodError } from "zod";
import { apiError, type ApiErrorDetail } from "../../lib/api-response";
import { captureModuleError } from "../../lib/sentry";
import { logger } from "../../lib/logger";
import { IdentityTenantError } from "./session-guard";

export async function parseStrictJsonBody<T>(
  request: Request,
  schema: {
    safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: ZodError };
  },
  requestId?: string
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return {
      ok: false,
      response: apiError("VALIDATION_ERROR", "Body permintaan harus berupa JSON yang valid.", 400, {
        requestId,
      }),
    };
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

export function handleIdentityRouteError(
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
    module: "identity-tenant",
    event: context.event,
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    status_code: 500,
    error,
  });

  captureModuleError(error, {
    module: "identity-tenant",
    request_id: context.requestId,
    tenant_id: context.tenantId ?? null,
    event: context.event,
  });

  return apiError("INTERNAL_ERROR", "Terjadi kesalahan pada layanan autentikasi.", 500, {
    requestId: context.requestId,
  });
}
