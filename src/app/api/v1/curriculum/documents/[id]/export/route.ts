import { z } from "zod";
import { getRequestId } from "@/lib/api-response";
import {
  handleCurriculumRouteError,
  parseStrictQueryParams,
} from "@/modules/curriculum-admin/http";
import { DOCUMENT_EXPORT_FORMATS, exportCurriculumDocumentById } from "@/modules/document-export";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const exportCurriculumQuerySchema = z
  .object({
    format: z.enum(DOCUMENT_EXPORT_FORMATS, {
      errorMap: () => ({
        message: "Format ekspor wajib berupa 'docx' atau 'pdf'.",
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
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER", "SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, exportCurriculumQuerySchema);
    const { id } = await context.params;
    const exported = await exportCurriculumDocumentById(staff, id, query.format);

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
    return handleCurriculumRouteError(error, {
      requestId,
      tenantId,
      event: "curriculum_document_export_failed",
    });
  }
}
