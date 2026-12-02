import crypto from "node:crypto";
import { getEnv } from "../../lib/env";
import { isValidUuid } from "../../lib/uuid";

export const GAME_SESSION_COOKIE_NAME = "lokaajar_game_session";
export const GAME_JWT_BUFFER_SECONDS = 15 * 60;
export const DEFAULT_LIVE_GAME_TTL_SECONDS = 4 * 60 * 60;

export interface GameParticipantJwtClaims {
  scope: "game_student";
  game_session_id: string;
  participant_id: string;
  tenant_id: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecodeToBuffer(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    return null;
  }
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  try {
    return Buffer.from(padded, "base64");
  } catch {
    return null;
  }
}

export function computeGameJwtExpiryEpochSec(params: {
  homeworkDeadlineAt: Date | null;
  nowMs?: number;
}): number {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (params.homeworkDeadlineAt) {
    const deadlineSec = Math.floor(params.homeworkDeadlineAt.getTime() / 1000);
    return Math.max(deadlineSec + GAME_JWT_BUFFER_SECONDS, nowSec + 60);
  }
  return nowSec + DEFAULT_LIVE_GAME_TTL_SECONDS;
}

export function signGameParticipantJwt(
  claims: Omit<GameParticipantJwtClaims, "scope" | "iat"> & { iat?: number },
  options: { secret?: string } = {}
): string {
  if (
    !isValidUuid(claims.game_session_id) ||
    !isValidUuid(claims.participant_id) ||
    !isValidUuid(claims.tenant_id)
  ) {
    throw new Error("Cannot sign Game Participant JWT with invalid UUID claims.");
  }

  const secret = options.secret ?? getEnv().EXAM_JWT_SECRET;
  const nowSec = claims.iat ?? Math.floor(Date.now() / 1000);
  const fullClaims: GameParticipantJwtClaims = {
    scope: "game_student",
    game_session_id: claims.game_session_id,
    participant_id: claims.participant_id,
    tenant_id: claims.tenant_id,
    iat: nowSec,
    exp: Math.max(claims.exp, nowSec + 60),
  };

  const encodedHeader = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullClaims));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto.createHmac("sha256", secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyGameParticipantJwt(
  token: string,
  options: { secret?: string; nowSec?: number } = {}
): GameParticipantJwtClaims | null {
  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts as [string, string, string];
  if (!encodedHeader || !encodedPayload || !encodedSig) {
    return null;
  }

  const headerBuf = base64UrlDecodeToBuffer(encodedHeader);
  const payloadBuf = base64UrlDecodeToBuffer(encodedPayload);
  const sigBuf = base64UrlDecodeToBuffer(encodedSig);
  if (!headerBuf || !payloadBuf || !sigBuf) {
    return null;
  }

  const secret = options.secret ?? getEnv().EXAM_JWT_SECRET;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest();

  if (sigBuf.length !== expectedSig.length || !crypto.timingSafeEqual(sigBuf, expectedSig)) {
    return null;
  }

  let parsedHeader: unknown;
  let parsedPayload: unknown;
  try {
    parsedHeader = JSON.parse(headerBuf.toString("utf8"));
    parsedPayload = JSON.parse(payloadBuf.toString("utf8"));
  } catch {
    return null;
  }

  if (
    !parsedHeader ||
    typeof parsedHeader !== "object" ||
    (parsedHeader as { alg?: unknown }).alg !== "HS256" ||
    (parsedHeader as { typ?: unknown }).typ !== "JWT"
  ) {
    return null;
  }

  if (!parsedPayload || typeof parsedPayload !== "object") {
    return null;
  }

  const claims = parsedPayload as Partial<GameParticipantJwtClaims>;
  if (
    claims.scope !== "game_student" ||
    typeof claims.game_session_id !== "string" ||
    !isValidUuid(claims.game_session_id) ||
    typeof claims.participant_id !== "string" ||
    !isValidUuid(claims.participant_id) ||
    typeof claims.tenant_id !== "string" ||
    !isValidUuid(claims.tenant_id) ||
    typeof claims.iat !== "number" ||
    !Number.isFinite(claims.iat) ||
    typeof claims.exp !== "number" ||
    !Number.isFinite(claims.exp)
  ) {
    return null;
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (nowSec >= claims.exp) {
    return null;
  }

  return claims as GameParticipantJwtClaims;
}

export function readGameParticipantCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  const segments = cookieHeader.split(";");
  for (const segment of segments) {
    const trimmed = segment.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = trimmed.slice(0, eqIndex).trim();
    if (name === GAME_SESSION_COOKIE_NAME) {
      const rawValue = trimmed.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }

  return null;
}

export function readGameParticipantToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token.length > 0) {
      return token;
    }
  }

  const customHeader = request.headers.get("x-game-participant-token")?.trim();
  if (customHeader && customHeader.length > 0) {
    return customHeader;
  }

  return readGameParticipantCookie(request);
}

export function buildGameSessionSetCookieHeader(
  jwtToken: string,
  expEpochSec: number,
  options: { request?: Request; forceSecure?: boolean; nowSec?: number } = {}
): string {
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAge = Math.max(expEpochSec - nowSec, 0);

  const req = options.request;
  const isHttpsRequest =
    Boolean(req?.url.startsWith("https://")) ||
    req?.headers.get("x-forwarded-proto")?.toLowerCase() === "https";
  const shouldSetSecure =
    options.forceSecure ?? (process.env.NODE_ENV === "production" || isHttpsRequest);

  const attributes = [
    `${GAME_SESSION_COOKIE_NAME}=${encodeURIComponent(jwtToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (shouldSetSecure) {
    attributes.push("Secure");
  }

  return attributes.join("; ");
}
