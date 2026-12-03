import { getRequestId } from "@/lib/api-response";
import { exportGradebookWorkbook } from "@/modules/gradebook-erapor/exporter";
import { handleGradebookRouteError, parseStrictQueryParams } from "@/modules/gradebook-erapor/http";
import { gradebookExportQuerySchema } from "@/modules/gradebook-erapor/schemas";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, gradebookExportQuerySchema);
    const exported = await exportGradebookWorkbook(staff, query);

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
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_export_failed",
    });
  }
}
