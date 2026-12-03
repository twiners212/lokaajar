import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { consumeRateLimit } from "@/lib/rate-limit";
import { handleCurriculumRouteError, parseStrictJsonBody } from "@/modules/curriculum-admin/http";
import { generateCurriculumDocumentRequestSchema } from "@/modules/curriculum-admin/schemas";
import { generateCurriculumDocumentWithAi } from "@/modules/curriculum-admin/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const AI_CURRICULUM_RATE_LIMIT = {
  maxRequests: 10,
  windowMs: 60 * 1000,
};

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const rateResult = consumeRateLimit(
      `ai_curriculum:tenant:${staff.tenantId}`,
      AI_CURRICULUM_RATE_LIMIT
    );
    if (!rateResult.allowed) {
      return apiError(
        "RATE_LIMIT_EXCEEDED",
        "Batas permintaan AI per menit tercapai. Silakan tunggu sebentar.",
        429,
        {
          requestId,
          headers: { "Retry-After": String(rateResult.retryAfterSeconds) },
        }
      );
    }

    const parsed = await parseStrictJsonBody(
      request,
      generateCurriculumDocumentRequestSchema,
      requestId
    );
    if (!parsed.ok) {
      return parsed.response;
    }

    const idempotencyKey = request.headers.get("idempotency-key");
    const data = await generateCurriculumDocumentWithAi(staff, parsed.data, idempotencyKey);
    return apiSuccess(data, { requestId, status: data.deduplicated ? 200 : 201 });
  } catch (error) {
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_generate_ai_failed",
    });
  }
}
