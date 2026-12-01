import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleQuestionBankRouteError, parseStrictJsonBody } from "@/modules/question-bank/http";
import { updateQuestionSchema } from "@/modules/question-bank/schemas";
import { deleteQuestion, updateQuestion } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateQuestionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { id } = await context.params;
    const data = await updateQuestion(staff, id, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "questions_update_failed",
    });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { id } = await context.params;
    const data = await deleteQuestion(staff, id);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "questions_delete_failed",
    });
  }
}
