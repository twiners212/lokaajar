import { z } from "zod";
import { getRequestId } from "@/lib/api-response";
import { EXAM_ANALYSIS_EXPORT_FORMATS, exportExamSessionAnalysis } from "@/modules/document-export";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";
import {
  handlePsychometricsRouteError,
  parseStrictQueryParams,
} from "@/modules/psychometrics-ctt/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const exportAnalysisQuerySchema = z
  .object({
    format: z.enum(EXAM_ANALYSIS_EXPORT_FORMATS, {
      errorMap: () => ({
        message: "Format ekspor analisis wajib berupa 'pdf' atau 'xlsx'.",
      }),
    }),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, exportAnalysisQuerySchema);
    const { id } = await context.params;
    const exported = await exportExamSessionAnalysis(staff, id, query.format);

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
    return handlePsychometricsRouteError(error, {
      requestId,
      tenantId,
      event: "exam_session_analysis_export_failed",
    });
  }
}
