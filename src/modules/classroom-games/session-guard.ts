import { IdentityTenantError } from "../identity-tenant/session-guard";
import {
  readGameParticipantToken,
  verifyGameParticipantJwt,
  type GameParticipantJwtClaims,
} from "./jwt";

/**
 * Verifies the student's Scoped Game Participant Token (`SEC-001`, `FR-016`).
 * Never trusts `tenant_id` or `participant_id` from request payload.
 */
export function requireGameParticipantSession(
  request: Request,
  expectedGameSessionId?: string
): GameParticipantJwtClaims {
  const token = readGameParticipantToken(request);
  if (!token) {
    throw new IdentityTenantError(
      "UNAUTHORIZED",
      "Token peserta permainan tidak ditemukan atau telah berakhir.",
      401
    );
  }

  const claims = verifyGameParticipantJwt(token);
  if (!claims) {
    throw new IdentityTenantError(
      "UNAUTHORIZED",
      "Token peserta permainan tidak valid atau telah kedaluwarsa.",
      401
    );
  }

  if (expectedGameSessionId && claims.game_session_id !== expectedGameSessionId) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Token peserta tidak berlaku untuk sesi permainan ini.",
      403
    );
  }

  return claims;
}
