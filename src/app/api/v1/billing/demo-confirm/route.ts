import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  billingDemoConfirmSchema,
  confirmDemoPayment,
  handleBillingRouteError,
  parseStrictJsonBody,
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

    const parsed = await parseStrictJsonBody(request, billingDemoConfirmSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const result = await confirmDemoPayment(staff, parsed.data.transaction_id);
    return apiSuccess(result, { requestId });
  } catch (error) {
    return handleBillingRouteError(error, {
      requestId,
      tenantId,
      event: "billing_demo_confirm_failed",
    });
  }
}
