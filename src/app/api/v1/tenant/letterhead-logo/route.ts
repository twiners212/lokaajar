import { apiSuccess, getRequestId } from "@/lib/api-response";
import { handleIdentityRouteError } from "@/modules/identity-tenant/http";
import {
  readMultipartUploadFile,
  uploadTenantLetterheadLogo,
} from "@/modules/identity-tenant/master-service";
import { requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  let tenantId: string | null = null;

  try {
    const staff = await requireStaffSession(request, { allowedRoles: ["SCHOOL_ADMIN"] });
    tenantId = staff.tenantId;

    const file = await readMultipartUploadFile(request, "file");
    const data = await uploadTenantLetterheadLogo(staff, file);
    return apiSuccess(data, { requestId });
  } catch (error) {
    return handleIdentityRouteError(error, {
      requestId,
      tenantId,
      event: "tenant_letterhead_upload_failed",
    });
  }
}
