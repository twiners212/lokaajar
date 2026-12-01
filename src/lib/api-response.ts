import { NextResponse } from "next/server";
import { scrubSensitiveText } from "./logger";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "MEMBERSHIP_DEACTIVATED"
  | "FORBIDDEN_ROLE"
  | "NOT_FOUND"
  | "DEVICE_MISMATCH"
  | "DUPLICATE_CONFLICT"
  | "EXAM_LOCKED"
  | "LATE_CUTOFF"
  | "INVALID_FILE_TYPE"
  | "TENANT_QUOTA_EXCEEDED"
  | "RATE_LIMIT_EXCEEDED"
  | "AI_PROVIDER_ERROR_REFUNDED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface PaginationMeta {
  next_cursor: string | null;
  limit: number;
  total?: number;
}

export interface ApiSuccessMeta {
  server_time_utc: string;
  pagination?: PaginationMeta;
}

export interface ApiSuccessBody<T> {
  ok: true;
  request_id: string;
  data: T;
  meta: ApiSuccessMeta;
}

export interface ApiErrorDetail {
  field?: string;
  issue: string;
}

export interface ApiErrorBody {
  ok: false;
  request_id: string;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: ApiErrorDetail[];
  };
}

export interface ApiSuccessOptions {
  requestId?: string;
  status?: number;
  pagination?: PaginationMeta;
  headers?: HeadersInit;
}

export interface ApiErrorOptions {
  requestId?: string;
  details?: ApiErrorDetail[];
  headers?: HeadersInit;
}

export function getRequestId(source?: Request | Headers | null): string {
  if (!source) {
    return crypto.randomUUID();
  }
  const headers = source instanceof Headers ? source : source.headers;
  const headerValue = headers.get("x-request-id")?.trim();
  return headerValue || crypto.randomUUID();
}

function sanitizePublicErrorMessage(message: string): string {
  const scrubbed = scrubSensitiveText(message)
    .replace(/\b(lokaajar_dev|lokaajar_test|lokaajar_staging|lokaajar)\b/gi, "[schema]")
    .replace(/\bat\s+[A-Za-z0-9_.$<>]+\s+\([^)]+\)/g, "")
    .trim();

  return scrubbed || "Terjadi kesalahan pada server.";
}

export function apiSuccess<T>(
  data: T,
  opts: ApiSuccessOptions = {}
): NextResponse<ApiSuccessBody<T>> {
  const requestId = opts.requestId?.trim() || crypto.randomUUID();
  const headers = new Headers(opts.headers);
  headers.set("x-request-id", requestId);

  const meta: ApiSuccessMeta = {
    server_time_utc: new Date().toISOString(),
    ...(opts.pagination ? { pagination: opts.pagination } : {}),
  };

  return NextResponse.json(
    {
      ok: true,
      request_id: requestId,
      data,
      meta,
    },
    {
      status: opts.status ?? 200,
      headers,
    }
  );
}

export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  opts: ApiErrorOptions = {}
): NextResponse<ApiErrorBody> {
  const requestId = opts.requestId?.trim() || crypto.randomUUID();
  const headers = new Headers(opts.headers);
  headers.set("x-request-id", requestId);

  const errorPayload: ApiErrorBody["error"] = {
    code,
    message: sanitizePublicErrorMessage(message),
    ...(opts.details && opts.details.length > 0 ? { details: opts.details } : {}),
  };

  return NextResponse.json(
    {
      ok: false,
      request_id: requestId,
      error: errorPayload,
    },
    {
      status,
      headers,
    }
  );
}
