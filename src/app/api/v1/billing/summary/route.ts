import { apiSuccess, getRequestId } from "@/lib/api-response";
import { getBillingSummary, handleBillingRouteError } from "@/modules/billing-quota";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const summary = await getBillingSummary(staff);
    return apiSuccess(summary, { requestId });
  } catch (error) {
    return handleBillingRouteError(error, {
      requestId,
      tenantId,
      event: "billing_summary_failed",
    });
  }
}
