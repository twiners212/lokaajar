import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { checkStaffAuthRateLimit } from "@/lib/rate-limit";
import { handleIdentityRouteError, parseStrictJsonBody } from "@/modules/identity-tenant/http";
import { joinByCodeSchema } from "@/modules/identity-tenant/master-schemas";
import { joinTenantByCode } from "@/modules/identity-tenant/master-service";

export const dynamic = "force-dynamic";

async function extractEmailSafely(request: Request): Promise<string | null> {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return null;
    }
    const body = (await request.clone().json()) as { email?: unknown };
    return typeof body?.email === "string" ? body.email : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const rawEmail = await extractEmailSafely(request);
  const rateLimit = checkStaffAuthRateLimit(request, rawEmail);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      "Terlalu banyak percobaan bergabung. Silakan coba beberapa saat lagi.",
      429,
      {
        requestId,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const parsed = await parseStrictJsonBody(request, joinByCodeSchema, requestId);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const result = await joinTenantByCode(parsed.data, request);
    const { setCookies, createdNewUser, ...responsePayload } = result;

    const headers = new Headers();
    for (const cookie of setCookies) {
      headers.append("set-cookie", cookie);
    }

    return apiSuccess(responsePayload, {
      requestId,
      status: createdNewUser ? 201 : 200,
      headers,
    });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      event: "tenant_join_by_code_failed",
    });
  }
}
