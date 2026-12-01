import { getRequestId } from "@/lib/api-response";
import { buildQuestionImportTemplateBuffer } from "@/lib/question-import";
import { handleQuestionBankRouteError } from "@/modules/question-bank/http";
import { getQuestionBankById } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const { bankId } = await context.params;
    await getQuestionBankById(staff, bankId);

    const buffer = await buildQuestionImportTemplateBuffer();
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="template-impor-soal-lokaajar.xlsx"',
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_import_template_failed",
    });
  }
}
