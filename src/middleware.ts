import { NextRequest, NextResponse } from "next/server";

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

function resolveSupabaseOrigin(): string | null {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl) {
    return null;
  }
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

function buildContentSecurityPolicy(): string {
  const connectSources = [
    "'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    "https://*.ingest.sentry.io",
    "https://*.sentry.io",
  ];

  const supabaseOrigin = resolveSupabaseOrigin();
  if (supabaseOrigin && !connectSources.includes(supabaseOrigin)) {
    connectSources.push(supabaseOrigin);
    if (supabaseOrigin.startsWith("https://")) {
      connectSources.push(supabaseOrigin.replace("https://", "wss://"));
    }
  }

  const isDev = process.env.NODE_ENV !== "production";

  return [
    "default-src 'self'",
    isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.supabase.co",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload"],
  ["X-Frame-Options", "DENY"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Permissions-Policy", "camera=(self), microphone=(), geolocation=()"],
];

/**
 * Edge-safe middleware that propagates or generates x-request-id and
 * attaches mandatory HTTP security headers to every matched response.
 */
export function middleware(request: NextRequest): NextResponse {
  const incomingRequestId = request.headers.get("x-request-id")?.trim();
  const requestId =
    incomingRequestId && REQUEST_ID_PATTERN.test(incomingRequestId)
      ? incomingRequestId
      : crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set("x-request-id", requestId);
  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy());
  for (const [headerName, headerValue] of SECURITY_HEADERS) {
    response.headers.set(headerName, headerValue);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
