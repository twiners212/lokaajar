import { IdentityTenantError } from "../identity-tenant/session-guard";
import { readExamSessionCookie, verifyExamSessionJwt, type ExamSessionJwtClaims } from "./jwt";

/**
 * Verifies the student's `HttpOnly` Scoped Exam Session JWT cookie (`SEC-001`).
 * Never trusts `tenant_id`, `attempt_id`, or `exam_session_id` from request payload.
 */
export function requireStudentExamSession(request: Request): ExamSessionJwtClaims {
  const token = readExamSessionCookie(request);
  if (!token) {
    throw new IdentityTenantError(
      "UNAUTHORIZED",
      "Sesi ujian tidak ditemukan atau telah berakhir.",
      401
    );
  }

  const claims = verifyExamSessionJwt(token);
  if (!claims) {
    throw new IdentityTenantError(
      "UNAUTHORIZED",
      "Token sesi ujian tidak valid atau telah kedaluwarsa.",
      401
    );
  }

  return claims;
}
