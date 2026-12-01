import { toNextJsHandler } from "better-auth/next-js";
import { apiError, getRequestId } from "@/lib/api-response";
import { getAuth } from "@/lib/auth";
import { checkStaffAuthRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const RATE_LIMITED_AUTH_PATHS = [
  "/api/auth/sign-in/email",
  "/api/auth/request-password-reset",
  "/api/auth/forget-password",
  "/api/auth/reset-password",
];

async function extractEmailSafely(request: Request): Promise<string | null> {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return null;
    }
    const body = (await request.clone().json()) as { email?: unknown };
    return typeof body?.email === "string" ? body.email : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  const handlers = toNextJsHandler(getAuth());
  return handlers.GET(request);
}

export async function POST(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (RATE_LIMITED_AUTH_PATHS.some((path) => pathname.startsWith(path))) {
    const requestId = getRequestId(request);
    const email = await extractEmailSafely(request);
    const limitResult = checkStaffAuthRateLimit(request, email);

    if (!limitResult.allowed) {
      return apiError(
        "RATE_LIMIT_EXCEEDED",
        "Terlalu banyak percobaan autentikasi. Silakan coba beberapa menit lagi.",
        429,
        {
          requestId,
          headers: {
            "Retry-After": String(limitResult.retryAfterSeconds),
          },
        }
      );
    }
  }

  const handlers = toNextJsHandler(getAuth());
  return handlers.POST(request);
}
