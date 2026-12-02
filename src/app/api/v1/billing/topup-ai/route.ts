import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  billingTopupAiSchema,
  createAiTopupCheckout,
  handleBillingRouteError,
  parseOptionalStrictJsonBody,
  resolveIdempotencyKey,
} from "@/modules/billing-quota";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseOptionalStrictJsonBody(request, billingTopupAiSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const idempotencyKey = resolveIdempotencyKey(
      request.headers.get("idempotency-key"),
      parsed.data.idempotency_key
    );

    const result = await createAiTopupCheckout(staff, parsed.data, idempotencyKey);
    return apiSuccess(
      {
        transaction: result.transaction,
        units_to_credit: result.units_to_credit,
        payment_instructions: result.payment_instructions,
      },
      {
        requestId,
        status: result.deduplicated ? 200 : 201,
      }
    );
  } catch (error) {
    return handleBillingRouteError(error, {
      requestId,
      tenantId,
      event: "billing_topup_ai_failed",
    });
  }
}
