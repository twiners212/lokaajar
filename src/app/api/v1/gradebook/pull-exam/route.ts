import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleGradebookRouteError, parseStrictJsonBody } from "@/modules/gradebook-erapor/http";
import { pullExamToGradebookSchema } from "@/modules/gradebook-erapor/schemas";
import { pullExamToGradebook } from "@/modules/gradebook-erapor/service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, {
      allowedRoles: ["TEACHER", "SCHOOL_ADMIN"],
    });
    tenantId = staff.tenantId;

    const parsed = await parseStrictJsonBody(request, pullExamToGradebookSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const data = await pullExamToGradebook(staff, parsed.data);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleGradebookRouteError(error, {
      requestId,
      tenantId,
      event: "gradebook_pull_exam_failed",
    });
  }
}
