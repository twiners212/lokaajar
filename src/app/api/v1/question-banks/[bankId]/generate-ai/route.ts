import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { consumeRateLimit } from "@/lib/rate-limit";
import { handleQuestionBankRouteError, parseStrictJsonBody } from "@/modules/question-bank/http";
import { generateAiQuestionsRequestSchema } from "@/modules/question-bank/schemas";
import { generateAiQuestionsForBank } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const AI_QBANK_RATE_LIMIT = {
  maxRequests: 10,
  windowMs: 60 * 1000,
};

export async function POST(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const rateResult = consumeRateLimit(`ai_qbank:tenant:${staff.tenantId}`, AI_QBANK_RATE_LIMIT);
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

    const parsed = await parseStrictJsonBody(request, generateAiQuestionsRequestSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { bankId } = await context.params;
    const idempotencyKey = request.headers.get("idempotency-key");
    const data = await generateAiQuestionsForBank(staff, bankId, parsed.data, idempotencyKey);
    return apiSuccess(data, { requestId, status: data.deduplicated ? 200 : 201 });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_bank_generate_ai_failed",
    });
  }
}
