import { apiSuccess, getRequestId } from "@/lib/api-response";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import { handlePrivacyRouteError, parseStrictQueryParams } from "@/modules/privacy/http";
import { dpaTemplateQuerySchema } from "@/modules/privacy/schemas";
import { getSchoolDpaTemplate } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, dpaTemplateQuerySchema);
    const result = await getSchoolDpaTemplate(staff, query.format);

    if (result.format === "json") {
      return apiSuccess(result.dpa, { requestId });
    }

    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        "content-type": result.mimeType,
        "content-disposition": `attachment; filename="${result.filename}"`,
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    });
  } catch (error) {
    return handlePrivacyRouteError(error, {
      requestId,
      tenantId,
      event: "privacy_dpa_template_failed",
    });
  }
}
