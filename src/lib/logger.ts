export type LogLevel = "debug" | "info" | "warn" | "error";

export interface StructuredLogInput {
  level?: LogLevel;
  module: string;
  event: string;
  request_id?: string | null;
  tenant_id?: string | null;
  duration_ms?: number | null;
  status_code?: number | null;
  metadata?: Record<string, unknown>;
  error?: unknown;
}

export interface StructuredLogRecord {
  timestamp_utc: string;
  level: LogLevel;
  request_id: string | null;
  tenant_id: string | null;
  module: string;
  event: string;
  duration_ms: number | null;
  status_code: number | null;
  metadata?: Record<string, unknown>;
  error?: unknown;
}

const REDACTED_VALUE = "[REDACTED]";

const EXACT_SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "tokenhash",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "sessiontoken",
  "devicetoken",
  "devicetokenhash",
  "activetoken",
  "cookie",
  "cookies",
  "authorization",
  "setcookie",
  "pin",
  "pinhash",
  "email",
  "fullname",
  "studentname",
  "nis",
  "nisn",
  "studentnumber",
  "secret",
  "apikey",
  "databaseurl",
  "databasemigrationurl",
  "servicerolekey",
  "anonkey",
]);

const SUBSTRING_SENSITIVE_KEYS = [
  "password",
  "secret",
  "cookie",
  "authorization",
  "apikey",
  "databaseurl",
  "tokenhash",
  "pinhash",
];

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, "");
}

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (EXACT_SENSITIVE_KEYS.has(normalized)) {
    return true;
  }
  return SUBSTRING_SENSITIVE_KEYS.some((fragment) => normalized.includes(fragment));
}

export function scrubSensitiveText(input: string): string {
  return input
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^\s]+/gi, "[REDACTED_DATABASE_URL]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_TOKEN]")
    .replace(
      /\b(lokaajar(?:_exam_session|\.session_token|\.session_data)=)([^\s;,'"]+)/gi,
      "$1[REDACTED]"
    )
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]");
}

function redactRecursive(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return scrubSensitiveText(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubSensitiveText(value.message),
      ...(value.stack ? { stack: scrubSensitiveText(value.stack) } : {}),
    };
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    return value.map((item) => redactRecursive(item, seen));
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);

    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        output[key] = REDACTED_VALUE;
      } else {
        output[key] = redactRecursive(val, seen);
      }
    }
    return output;
  }

  return String(value);
}

/**
 * Recursively redacts PII, credentials, cookies, tokens, and connection strings.
 */
export function redactPii<T>(obj: T): T {
  return redactRecursive(obj, new WeakSet<object>()) as T;
}

export function buildLogRecord(input: StructuredLogInput): StructuredLogRecord {
  const record: StructuredLogRecord = {
    timestamp_utc: new Date().toISOString(),
    level: input.level ?? "info",
    request_id: input.request_id ?? null,
    tenant_id: input.tenant_id ?? null,
    module: input.module,
    event: input.event,
    duration_ms: input.duration_ms ?? null,
    status_code: input.status_code ?? null,
  };

  if (input.metadata !== undefined) {
    record.metadata = redactPii(input.metadata);
  }

  if (input.error !== undefined) {
    record.error = redactPii(input.error);
  }

  return record;
}

function emitLog(level: LogLevel, input: Omit<StructuredLogInput, "level">): StructuredLogRecord {
  const record = buildLogRecord({ ...input, level });
  const serialized = JSON.stringify(record);

  if (level === "error") {
    console.error(serialized);
  } else if (level === "warn") {
    console.warn(serialized);
  } else {
    console.log(serialized);
  }

  return record;
}

export const logger = {
  debug: (input: Omit<StructuredLogInput, "level">) => emitLog("debug", input),
  info: (input: Omit<StructuredLogInput, "level">) => emitLog("info", input),
  warn: (input: Omit<StructuredLogInput, "level">) => emitLog("warn", input),
  error: (input: Omit<StructuredLogInput, "level">) => emitLog("error", input),
};

export function createModuleLogger(
  module: string,
  defaults?: { request_id?: string | null; tenant_id?: string | null }
) {
  const withDefaults = (input: Omit<StructuredLogInput, "level" | "module">) => ({
    module,
    request_id: input.request_id ?? defaults?.request_id ?? null,
    tenant_id: input.tenant_id ?? defaults?.tenant_id ?? null,
    ...input,
  });

  return {
    debug: (input: Omit<StructuredLogInput, "level" | "module">) =>
      emitLog("debug", withDefaults(input)),
    info: (input: Omit<StructuredLogInput, "level" | "module">) =>
      emitLog("info", withDefaults(input)),
    warn: (input: Omit<StructuredLogInput, "level" | "module">) =>
      emitLog("warn", withDefaults(input)),
    error: (input: Omit<StructuredLogInput, "level" | "module">) =>
      emitLog("error", withDefaults(input)),
  };
}
