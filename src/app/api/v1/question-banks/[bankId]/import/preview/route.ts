import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleQuestionBankRouteError,
  readMultipartUploadFile,
} from "@/modules/question-bank/http";
import { previewQuestionImport } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { bankId } = await context.params;
    const file = await readMultipartUploadFile(request, "file");
    const data = await previewQuestionImport(staff, bankId, file);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_import_preview_failed",
    });
  }
}
