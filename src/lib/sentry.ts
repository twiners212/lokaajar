import * as Sentry from "@sentry/nextjs";
import type { ErrorEvent, EventHint } from "@sentry/nextjs";
import { isSensitiveKey, redactPii, scrubSensitiveText } from "./logger";

const REDACTED_VALUE = "[REDACTED]";
const STRIPPED_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
]);

let sentryInitialized = false;
let sentryClientInitialized = false;

/**
 * Normalizes a raw Sentry DSN and rejects empty, placeholder, or invalid URLs.
 */
export function resolveValidSentryDsn(rawDsn: string | undefined): string | null {
  const trimmed = rawDsn?.trim() ?? "";
  if (!trimmed) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (trimmed.startsWith("<") || trimmed.endsWith(">") || lower.includes("placeholder")) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function sanitizeHeaders(
  headers: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!headers) {
    return headers;
  }

  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (STRIPPED_HEADER_KEYS.has(lower) || isSensitiveKey(key)) {
      cleaned[key] = REDACTED_VALUE;
    } else {
      cleaned[key] = scrubSensitiveText(value);
    }
  }
  return cleaned;
}

/**
 * Sentry `beforeSend` hook enforcing SEC-007 PII and credential redaction.
 */
export function redactSentryEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  const cloned = { ...event };

  if (cloned.message) {
    cloned.message = scrubSensitiveText(cloned.message);
  }

  if (cloned.request) {
    const req = { ...cloned.request };
    if (req.headers) {
      req.headers = sanitizeHeaders(req.headers);
    }
    if (req.cookies) {
      req.cookies = { redacted: REDACTED_VALUE };
    }
    if (req.data !== undefined) {
      req.data = redactPii(req.data);
    }
    if (typeof req.url === "string") {
      req.url = scrubSensitiveText(req.url);
    }
    if (typeof req.query_string === "string") {
      req.query_string = scrubSensitiveText(req.query_string);
    }
    cloned.request = req;
  }

  if (cloned.user) {
    const safeUser: Record<string, unknown> = {};
    if (cloned.user.id !== undefined) {
      safeUser.id = cloned.user.id;
    }
    if (cloned.user.email !== undefined) {
      safeUser.email = REDACTED_VALUE;
    }
    if (cloned.user.username !== undefined) {
      safeUser.username = REDACTED_VALUE;
    }
    if (cloned.user.ip_address !== undefined) {
      safeUser.ip_address = REDACTED_VALUE;
    }
    cloned.user = safeUser as ErrorEvent["user"];
  }

  if (cloned.extra) {
    cloned.extra = redactPii(cloned.extra);
  }

  if (cloned.contexts) {
    cloned.contexts = redactPii(cloned.contexts);
  }

  if (cloned.tags) {
    cloned.tags = redactPii(cloned.tags);
  }

  if (cloned.breadcrumbs) {
    cloned.breadcrumbs = cloned.breadcrumbs.map((crumb) => ({
      ...crumb,
      ...(crumb.message ? { message: scrubSensitiveText(crumb.message) } : {}),
      ...(crumb.data ? { data: redactPii(crumb.data) } : {}),
    }));
  }

  if (cloned.exception?.values) {
    cloned.exception = {
      ...cloned.exception,
      values: cloned.exception.values.map((ex) => ({
        ...ex,
        ...(ex.value ? { value: scrubSensitiveText(ex.value) } : {}),
      })),
    };
  }

  return cloned;
}

function buildSentryInitOptions(dsn: string) {
  return {
    dsn,
    release: process.env.SENTRY_RELEASE?.trim() || "0.1.0",
    environment: process.env.NODE_ENV || "development",
    sendDefaultPii: false,
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    beforeSend: redactSentryEvent,
  };
}

export function initSentryServer(): boolean {
  if (sentryInitialized) {
    return true;
  }

  const dsn = resolveValidSentryDsn(process.env.SENTRY_DSN);
  if (!dsn) {
    return false;
  }

  Sentry.init(buildSentryInitOptions(dsn));
  sentryInitialized = true;
  return true;
}

export function initSentryClient(): boolean {
  if (sentryClientInitialized) {
    return true;
  }

  const dsn = resolveValidSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);
  if (!dsn) {
    return false;
  }

  Sentry.init(buildSentryInitOptions(dsn));
  sentryClientInitialized = true;
  return true;
}

export function isSentryServerInitialized(): boolean {
  return sentryInitialized;
}

export function captureRequestError(...args: Parameters<typeof Sentry.captureRequestError>): void {
  if (!initSentryServer()) {
    return;
  }
  Sentry.captureRequestError(...args);
}

export interface CaptureModuleErrorContext {
  module: string;
  request_id?: string | null;
  tenant_id?: string | null;
  event?: string;
  extra?: Record<string, unknown>;
}

export function captureModuleError(error: unknown, context: CaptureModuleErrorContext): void {
  if (!initSentryServer()) {
    return;
  }

  const release = process.env.SENTRY_RELEASE?.trim() || "0.1.0";
  const environment = process.env.NODE_ENV || "development";

  Sentry.withScope((scope) => {
    scope.setTag("release", release);
    scope.setTag("environment", environment);
    scope.setTag("module", context.module);

    if (context.request_id) {
      scope.setTag("request_id", context.request_id);
    }
    if (context.tenant_id) {
      scope.setTag("tenant_id", context.tenant_id);
    }
    if (context.event) {
      scope.setTag("event", context.event);
    }
    if (context.extra) {
      scope.setExtras(redactPii(context.extra));
    }

    Sentry.captureException(error);
  });
}

export function resetSentryInitForTests(): void {
  sentryInitialized = false;
  sentryClientInitialized = false;
}
