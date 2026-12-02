import crypto from "node:crypto";
import { getEnv } from "../../lib/env";
import { isValidUuid } from "../../lib/uuid";

export const EXAM_SESSION_COOKIE_NAME = "lokaajar_exam_session";
export const EXAM_JWT_BUFFER_SECONDS = 5 * 60;

export interface ExamSessionJwtClaims {
  scope: "exam_student";
  attempt_id: string;
  exam_session_id: string;
  tenant_id: string;
  device_token_hash: string;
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

export function generateDeviceTokenPair(): { deviceToken: string; deviceTokenHash: string } {
  const deviceToken = crypto.randomBytes(32).toString("hex");
  const deviceTokenHash = crypto.createHash("sha256").update(deviceToken).digest("hex");
  return { deviceToken, deviceTokenHash };
}

export function verifyDeviceTokenHashMatch(
  expectedHash: string | null | undefined,
  providedHash: string | null | undefined
): boolean {
  if (!expectedHash || !providedHash) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  const providedBuf = Buffer.from(providedHash, "utf8");
  if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function computeExamJwtExpiryEpochSec(serverEndsAt: Date, graceWindowSec: number): number {
  const deadlineMs = serverEndsAt.getTime() + graceWindowSec * 1000;
  return Math.floor(deadlineMs / 1000) + EXAM_JWT_BUFFER_SECONDS;
}

export function signExamSessionJwt(
  claims: Omit<ExamSessionJwtClaims, "scope" | "iat"> & { iat?: number },
  options: { secret?: string } = {}
): string {
  if (
    !isValidUuid(claims.attempt_id) ||
    !isValidUuid(claims.exam_session_id) ||
    !isValidUuid(claims.tenant_id)
  ) {
    throw new Error("Cannot sign Exam Session JWT with invalid UUID claims.");
  }
  if (!claims.device_token_hash || claims.device_token_hash.trim().length < 16) {
    throw new Error("Cannot sign Exam Session JWT without valid device_token_hash.");
  }

  const secret = options.secret ?? getEnv().EXAM_JWT_SECRET;
  const nowSec = claims.iat ?? Math.floor(Date.now() / 1000);
  const fullClaims: ExamSessionJwtClaims = {
    scope: "exam_student",
    attempt_id: claims.attempt_id,
    exam_session_id: claims.exam_session_id,
    tenant_id: claims.tenant_id,
    device_token_hash: claims.device_token_hash,
    iat: nowSec,
    exp: Math.max(claims.exp, nowSec + 60),
  };

  const encodedHeader = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullClaims));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto.createHmac("sha256", secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyExamSessionJwt(
  token: string,
  options: { secret?: string; nowSec?: number } = {}
): ExamSessionJwtClaims | null {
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

  const claims = parsedPayload as Partial<ExamSessionJwtClaims>;
  if (
    claims.scope !== "exam_student" ||
    typeof claims.attempt_id !== "string" ||
    !isValidUuid(claims.attempt_id) ||
    typeof claims.exam_session_id !== "string" ||
    !isValidUuid(claims.exam_session_id) ||
    typeof claims.tenant_id !== "string" ||
    !isValidUuid(claims.tenant_id) ||
    typeof claims.device_token_hash !== "string" ||
    claims.device_token_hash.length < 16 ||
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

  return claims as ExamSessionJwtClaims;
}

export function readExamSessionCookie(request: Request): string | null {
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
    if (name === EXAM_SESSION_COOKIE_NAME) {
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

export function buildExamSessionSetCookieHeader(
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
    `${EXAM_SESSION_COOKIE_NAME}=${encodeURIComponent(jwtToken)}`,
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
