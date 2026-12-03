import type { ErrorEvent } from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";

const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureRequestError: vi.fn(),
  captureException: vi.fn(),
  withScope: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  init: sentryMocks.init,
  captureRequestError: sentryMocks.captureRequestError,
  captureException: sentryMocks.captureException,
  withScope: sentryMocks.withScope,
}));

import { createModuleLogger, logger, redactPii, scrubSensitiveText } from "@/lib/logger";
import {
  captureRequestError,
  initSentryClient,
  initSentryServer,
  redactSentryEvent,
  resetSentryInitForTests,
  resolveValidSentryDsn,
} from "@/lib/sentry";

describe("M0 structured logger & Sentry redaction (SEC-007)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emits valid JSON structure with required observability fields", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const record = logger.info({
      module: "health",
      event: "probe_ready",
      request_id: "req-123",
      tenant_id: "tenant-456",
      duration_ms: 12,
      status_code: 200,
      metadata: { probe: "ready" },
    });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const printedLine = logSpy.mock.calls[0]?.[0];
    expect(typeof printedLine).toBe("string");

    const parsed = JSON.parse(printedLine as string) as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.module).toBe("health");
    expect(parsed.event).toBe("probe_ready");
    expect(parsed.request_id).toBe("req-123");
    expect(parsed.tenant_id).toBe("tenant-456");
    expect(parsed.duration_ms).toBe(12);
    expect(parsed.status_code).toBe(200);
    expect(parsed.timestamp_utc).toBe(record.timestamp_utc);
    expect(Date.parse(parsed.timestamp_utc as string)).not.toBeNaN();
  });

  it("redacts sensitive PII and credential keys recursively", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    logger.error({
      module: "auth",
      event: "login_failed",
      metadata: {
        password: "user-secret-password",
        token: "session-token-value",
        cookie: "better-auth.session=abc",
        authorization: "Bearer secret-jwt",
        pin: "482910",
        email: "guru@sekolah.sch.id",
        full_name: "Budi Santoso",
        student_number: "20260001",
        nested: {
          password_hash: "argon2-hash",
          safe_flag: true,
        },
        items: [{ full_name: "Ani Wijaya", student_number: "20260002", grade: "7A" }],
      },
    });

    const raw = errorSpy.mock.calls[0]?.[0] as string;
    const parsed = JSON.parse(raw) as { metadata: Record<string, unknown> };

    expect(parsed.metadata.password).toBe("[REDACTED]");
    expect(parsed.metadata.token).toBe("[REDACTED]");
    expect(parsed.metadata.cookie).toBe("[REDACTED]");
    expect(parsed.metadata.authorization).toBe("[REDACTED]");
    expect(parsed.metadata.pin).toBe("[REDACTED]");
    expect(parsed.metadata.email).toBe("[REDACTED]");
    expect(parsed.metadata.full_name).toBe("[REDACTED]");
    expect(parsed.metadata.student_number).toBe("[REDACTED]");

    const nested = parsed.metadata.nested as Record<string, unknown>;
    expect(nested.password_hash).toBe("[REDACTED]");
    expect(nested.safe_flag).toBe(true);

    const items = parsed.metadata.items as Array<Record<string, unknown>>;
    expect(items[0]?.full_name).toBe("[REDACTED]");
    expect(items[0]?.student_number).toBe("[REDACTED]");
    expect(items[0]?.grade).toBe("7A");

    expect(raw).not.toContain("user-secret-password");
    expect(raw).not.toContain("482910");
    expect(raw).not.toContain("guru@sekolah.sch.id");
    expect(raw).not.toContain("Budi Santoso");
    expect(raw).not.toContain("20260001");
  });

  it("scrubs Bearer tokens, PostgreSQL URLs, JWTs, and emails from text & errors", () => {
    const err = new Error(
      "Failed connecting postgresql://app:superpass@db.example:5432/postgres for siswa@sekolah.id with Bearer abc.def.ghi"
    );

    const redacted = redactPii(err) as { message: string };

    expect(redacted.message).not.toContain("superpass");
    expect(redacted.message).not.toContain("siswa@sekolah.id");
    expect(redacted.message).not.toContain("abc.def.ghi");
    expect(redacted.message).toContain("[REDACTED_DATABASE_URL]");
    expect(redacted.message).toContain("[REDACTED_EMAIL]");
    expect(redacted.message).toContain("Bearer [REDACTED]");

    const jwtSample = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturePart";
    expect(scrubSensitiveText(`Token: ${jwtSample}`)).toBe("Token: [REDACTED_TOKEN]");
  });

  it("handles circular references safely and injects module defaults", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const circular: Record<string, unknown> = { email: "test@example.com" };
    circular.self = circular;

    const modLogger = createModuleLogger("exam-sync", {
      request_id: "req-999",
      tenant_id: "tenant-999",
    });

    const record = modLogger.warn({
      event: "retry_sync",
      metadata: circular,
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(record.module).toBe("exam-sync");
    expect(record.request_id).toBe("req-999");
    expect(record.tenant_id).toBe("tenant-999");
    expect(record.metadata?.email).toBe("[REDACTED]");
    expect(record.metadata?.self).toBe("[Circular]");
  });

  it("redacts headers, cookies, body PII, and user PII in Sentry beforeSend hook", () => {
    const mockEvent: ErrorEvent = {
      type: undefined,
      message: "Auth failed for siswa@sekolah.sch.id using Bearer secret-token-123",
      request: {
        url: "https://lokaajar.example/api/v1/student/exam/join",
        headers: {
          authorization: "Bearer very-secret-jwt",
          cookie: "session=secret-cookie",
          "set-cookie": "session=new-cookie",
          "x-request-id": "req-abc",
        },
        cookies: { session: "secret-cookie" },
        query_string: "email=siswa@sekolah.sch.id",
        data: {
          pin: "123456",
          full_name: "Siti Aminah",
          student_number: "20269999",
          email: "siswa@sekolah.sch.id",
          token: "device-token-secret",
          password: "plain-password",
          room_code: "RUANG-A",
        },
      },
      user: {
        id: "user-uuid-1",
        email: "guru@sekolah.sch.id",
        username: "guru_ipa",
        ip_address: "203.0.113.10",
      },
      extra: {
        authorization: "Bearer leaked",
        student_number: "20269999",
      },
      breadcrumbs: [
        {
          message: "Called with guru@sekolah.sch.id",
          data: { token: "crumb-secret", step: "join" },
        },
      ],
      exception: {
        values: [
          {
            type: "Error",
            value: "postgresql://user:pass@host:5432/db crashed for admin@sekolah.sch.id",
          },
        ],
      },
    };

    const sanitized = redactSentryEvent(mockEvent);
    expect(sanitized).not.toBeNull();

    expect(sanitized?.message).not.toContain("siswa@sekolah.sch.id");
    expect(sanitized?.message).not.toContain("secret-token-123");

    expect(sanitized?.request?.headers?.authorization).toBe("[REDACTED]");
    expect(sanitized?.request?.headers?.cookie).toBe("[REDACTED]");
    expect(sanitized?.request?.headers?.["set-cookie"]).toBe("[REDACTED]");
    expect(sanitized?.request?.headers?.["x-request-id"]).toBe("req-abc");
    expect(sanitized?.request?.cookies).toEqual({ redacted: "[REDACTED]" });
    expect(sanitized?.request?.query_string).toBe("email=[REDACTED_EMAIL]");

    const bodyData = sanitized?.request?.data as Record<string, unknown>;
    expect(bodyData.pin).toBe("[REDACTED]");
    expect(bodyData.full_name).toBe("[REDACTED]");
    expect(bodyData.student_number).toBe("[REDACTED]");
    expect(bodyData.email).toBe("[REDACTED]");
    expect(bodyData.token).toBe("[REDACTED]");
    expect(bodyData.password).toBe("[REDACTED]");
    expect(bodyData.room_code).toBe("RUANG-A");

    expect(sanitized?.user?.id).toBe("user-uuid-1");
    expect(sanitized?.user?.email).toBe("[REDACTED]");
    expect(sanitized?.user?.username).toBe("[REDACTED]");
    expect(sanitized?.user?.ip_address).toBe("[REDACTED]");

    expect(sanitized?.extra?.authorization).toBe("[REDACTED]");
    expect(sanitized?.extra?.student_number).toBe("[REDACTED]");
    expect(sanitized?.breadcrumbs?.[0]?.message).toBe("Called with [REDACTED_EMAIL]");
    expect(sanitized?.breadcrumbs?.[0]?.data?.token).toBe("[REDACTED]");
    expect(sanitized?.breadcrumbs?.[0]?.data?.step).toBe("join");

    const exVal = sanitized?.exception?.values?.[0]?.value ?? "";
    expect(exVal).not.toContain("pass@host");
    expect(exVal).not.toContain("admin@sekolah.sch.id");
  });

  it("ignores empty, placeholder, and invalid Sentry DSNs for server and client init", () => {
    resetSentryInitForTests();
    sentryMocks.init.mockReset();

    try {
      const invalidDsns = [
        "",
        "   ",
        "<sentry-dsn-placeholder>",
        "<next-public-sentry-dsn>",
        "https://placeholder.sentry.io/123",
        "https://key@o1.ingest.sentry.io/placeholder",
        "not-a-valid-url",
        "ftp://key@o1.ingest.sentry.io/123",
      ];

      for (const candidate of invalidDsns) {
        expect(resolveValidSentryDsn(candidate)).toBeNull();

        resetSentryInitForTests();
        vi.stubEnv("SENTRY_DSN", candidate);
        vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", candidate);
        expect(initSentryServer()).toBe(false);
        expect(initSentryClient()).toBe(false);
      }

      expect(sentryMocks.init).not.toHaveBeenCalled();
    } finally {
      resetSentryInitForTests();
      vi.unstubAllEnvs();
    }
  });

  it("initializes Sentry server and client idempotently with sendDefaultPii=false and redaction hook", () => {
    resetSentryInitForTests();
    sentryMocks.init.mockReset();
    sentryMocks.captureRequestError.mockReset();

    try {
      const serverDsn = "https://publicServerKey@o12345.ingest.sentry.io/1001";
      const clientDsn = "https://publicClientKey@o12345.ingest.sentry.io/1002";

      vi.stubEnv("SENTRY_DSN", "");
      captureRequestError(
        new Error("uninitialized"),
        { path: "/api/test", method: "GET", headers: {} },
        { routerKind: "App Router", routePath: "/api/test", routeType: "route" }
      );
      expect(sentryMocks.captureRequestError).not.toHaveBeenCalled();

      vi.stubEnv("SENTRY_DSN", serverDsn);
      vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", clientDsn);

      expect(initSentryServer()).toBe(true);
      expect(initSentryServer()).toBe(true);
      expect(initSentryClient()).toBe(true);
      expect(initSentryClient()).toBe(true);

      expect(sentryMocks.init).toHaveBeenCalledTimes(2);
      expect(sentryMocks.init).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          dsn: serverDsn,
          sendDefaultPii: false,
          beforeSend: redactSentryEvent,
        })
      );
      expect(sentryMocks.init).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          dsn: clientDsn,
          sendDefaultPii: false,
          beforeSend: redactSentryEvent,
        })
      );

      const err = new Error("initialized request error");
      captureRequestError(
        err,
        { path: "/api/test", method: "GET", headers: {} },
        { routerKind: "App Router", routePath: "/api/test", routeType: "route" }
      );
      expect(sentryMocks.captureRequestError).toHaveBeenCalledTimes(1);
    } finally {
      resetSentryInitForTests();
      vi.unstubAllEnvs();
    }
  });
});
