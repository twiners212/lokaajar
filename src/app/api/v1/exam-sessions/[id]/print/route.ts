import { getRequestId } from "@/lib/api-response";
import { handleExamEngineRouteError, parseStrictQueryParams } from "@/modules/exam-engine/http";
import { examPrintQuerySchema } from "@/modules/exam-engine/schemas";
import { printExamSessionDocument } from "@/modules/exam-engine/staff-service";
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
      allowedRoles: ["SCHOOL_ADMIN", "PROCTOR", "TEACHER"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, examPrintQuerySchema);
    const { id } = await context.params;
    const exported = await printExamSessionDocument(staff, id, query.doc);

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
    return handleExamEngineRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_print_failed",
    });
  }
}
