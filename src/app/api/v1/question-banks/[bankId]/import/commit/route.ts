import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleQuestionBankRouteError, parseStrictJsonBody } from "@/modules/question-bank/http";
import { commitQuestionImportSchema } from "@/modules/question-bank/schemas";
import { commitQuestionImport } from "@/modules/question-bank/service";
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

    const parsed = await parseStrictJsonBody(request, commitQuestionImportSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { bankId } = await context.params;
    const data = await commitQuestionImport(staff, bankId, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_import_commit_failed",
    });
  }
}
