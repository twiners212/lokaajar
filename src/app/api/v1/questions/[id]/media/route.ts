import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleQuestionBankRouteError,
  readMultipartUploadFile,
} from "@/modules/question-bank/http";
import { uploadQuestionMedia } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const file = await readMultipartUploadFile(request, "file");
    const data = await uploadQuestionMedia(staff, id, file);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "questions_media_upload_failed",
    });
  }
}
