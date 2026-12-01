import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStaffAuthRateLimit } from "@/lib/rate-limit";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { registerTenantSchema } from "@/modules/identity-tenant/schemas";
import { registerTenant } from "@/modules/identity-tenant/service";

export const dynamic = "force-dynamic";

async function extractRegisterEmailSafely(request: Request): Promise<string | null> {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return null;
    }
    const body = (await request.clone().json()) as { admin_email?: unknown };
    return typeof body?.admin_email === "string" ? body.admin_email : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rawEmail = await extractRegisterEmailSafely(request);
  const rateLimit = checkStaffAuthRateLimit(request, rawEmail);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan pendaftaran. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, registerTenantSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const result = await registerTenant(parsed.data, request);
    const { setCookies, ...responsePayload } = result;

    const headers = new Headers();
    for (const cookie of setCookies) {
      headers.append("set-cookie", cookie);
    }

    return apiSuccess(responsePayload, {
      requestId,
      status: 201,
      headers,
    });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      event: "tenant_register_failed",
    });
  }
}
