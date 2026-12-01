import { apiSuccess, getRequestId } from "@/lib/api-response";
import {
  handleQuestionBankRouteError,
  parseStrictJsonBody,
  parseStrictQueryParams,
} from "@/modules/question-bank/http";
import {
  createQuestionBankSchema,
  listQuestionBanksQuerySchema,
} from "@/modules/question-bank/schemas";
import { createQuestionBank, listQuestionBanks } from "@/modules/question-bank/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const query = parseStrictQueryParams(request.url, listQuestionBanksQuerySchema);
    const data = await listQuestionBanks(staff, query);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_banks_list_failed",
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["TEACHER"] });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, createQuestionBankSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await createQuestionBank(staff, parsed.data);
    return apiSuccess(data, { requestId, status: 201 });
  } catch (error) {
    return handleQuestionBankRouteError(error, {
      requestId,
      tenantId,
      event: "question_banks_create_failed",
    });
  }
}
