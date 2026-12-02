import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  billingCheckoutSchema,
  createPlanCheckout,
  handleBillingRouteError,
  parseStrictJsonBody,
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

    const parsed = await parseStrictJsonBody(request, billingCheckoutSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const idempotencyKey = resolveIdempotencyKey(
      request.headers.get("idempotency-key"),
      parsed.data.idempotency_key
    );

    const result = await createPlanCheckout(staff, parsed.data, idempotencyKey);
    return apiSuccess(
      {
        transaction: result.transaction,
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
      event: "billing_checkout_failed",
    });
  }
}
