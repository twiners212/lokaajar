import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleQuestionBankRouteError, parseStrictJsonBody } from "@/modules/question-bank/http";
import { updateQuestionBankSchema } from "@/modules/question-bank/schemas";
import {
  deleteQuestionBank,
  getQuestionBankById,
  updateQuestionBank,
} from "@/modules/question-bank/service";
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
    const data = await getQuestionBankById(staff, bankId);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_bank_get_failed",
    });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, updateQuestionBankSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { bankId } = await context.params;
    const data = await updateQuestionBank(staff, bankId, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_bank_update_failed",
    });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const { bankId } = await context.params;
    const data = await deleteQuestionBank(staff, bankId);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_bank_delete_failed",
    });
  }
}
