import { getRequestId } from "@/lib/api-response";
import {
  billingPdfQuerySchema,
  exportTransactionSpjPdf,
  handleBillingRouteError,
  parseStrictQueryParams,
} from "@/modules/billing-quota";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, billingPdfQuerySchema);
    const { id } = await context.params;
    const exported = await exportTransactionSpjPdf(staff, id, query.type);

    return new Response(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        "content-type": exported.mimeType,
        "content-disposition": `attachment; filename="${exported.filename}"`,
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    });
  } catch (error) {
    return handleBillingRouteError(error, {
      requestId,
      tenantId,
      event: "billing_transaction_pdf_failed",
    });
  }
}
