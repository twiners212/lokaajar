import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleQuestionBankRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/question-bank/http";
import { createQuestionSchema, listQuestionsQuerySchema } from "@/modules/question-bank/schemas";
import { createQuestion, listQuestions } from "@/modules/question-bank/service";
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
    const query = parseStrictQueryParams(request.url, listQuestionsQuerySchema);
    const { questions, available_topics, pagination } = await listQuestions(staff, bankId, query);
    return apiSuccess({ questions, available_topics }, { requestId, pagination });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "questions_list_failed",
    });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ bankId: string }> }
): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createQuestionSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { bankId } = await context.params;
    const data = await createQuestion(staff, bankId, parsed.data, "MANUAL");
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "questions_create_failed",
    });
  }
}
