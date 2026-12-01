import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({
  checkDatabaseReadiness: vi.fn(),
}));

import { GET } from "@/app/api/health/route";
import { checkDatabaseReadiness } from "@/db";

const mockedCheckDatabaseReadiness = vi.mocked(checkDatabaseReadiness);

describe("M0 health route (src/app/api/health/route.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 200 for ?probe=live and default route without calling the database", async () => {
    const liveReq = new Request("http://localhost:3000/api/health?probe=live", {
      headers: { "x-request-id": "req-live-1" },
    });
    const defaultReq = new Request("http://localhost:3000/api/health");

    const liveRes = await GET(liveReq);
    const liveBody = (await liveRes.json()) as {
      ok: boolean;
      request_id: string;
      data: { status: string };
      meta: { server_time_utc: string };
    };

    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get("cache-control")).toBe("no-store");
    expect(liveRes.headers.get("x-request-id")).toBe("req-live-1");
    expect(liveBody.ok).toBe(true);
    expect(liveBody.request_id).toBe("req-live-1");
    expect(liveBody.data).toEqual({ status: "live" });
    expect(Date.parse(liveBody.meta.server_time_utc)).not.toBeNaN();

    const defaultRes = await GET(defaultReq);
    expect(defaultRes.status).toBe(200);
    expect(mockedCheckDatabaseReadiness).not.toHaveBeenCalled();
  });

  it("returns 200 with schema metadata for ?probe=ready when database is ready", async () => {
    mockedCheckDatabaseReadiness.mockResolvedValueOnce({
      ready: true,
      schema: "lokaajar_test",
      latencyMs: 5,
    });

    const req = new Request("http://localhost:3000/api/health?probe=ready", {
      headers: { "x-request-id": "req-ready-1" },
    });

    const res = await GET(req);
    const body = (await res.json()) as {
      ok: boolean;
      request_id: string;
      data: { status: string; schema: string };
    };

    expect(mockedCheckDatabaseReadiness).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.ok).toBe(true);
    expect(body.request_id).toBe("req-ready-1");
    expect(body.data).toEqual({
      status: "ready",
      schema: "lokaajar_test",
    });
  });

  it("returns 503 without leaking details when database readiness reports not ready", async () => {
    mockedCheckDatabaseReadiness.mockResolvedValueOnce({
      ready: false,
      schema: "lokaajar_test",
      latencyMs: 15,
      reason: "DB_QUERY_FAILED",
    });

    const req = new Request("http://localhost:3000/api/health?probe=ready", {
      headers: { "x-request-id": "req-fail-1" },
    });

    const res = await GET(req);
    const rawText = await res.text();
    const body = JSON.parse(rawText) as {
      ok: boolean;
      request_id: string;
      error: { code: string; message: string };
    };

    expect(res.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.request_id).toBe("req-fail-1");
    expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(rawText).not.toContain("DB_QUERY_FAILED");
    expect(rawText).not.toContain("lokaajar_test");
  });

  it("returns 503 without leaking connection string, host, or stack when database throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockedCheckDatabaseReadiness.mockRejectedValueOnce(
      new Error(
        "connect ECONNREFUSED postgresql://lokaajar_app:secretpass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"
      )
    );

    const req = new Request("http://localhost:3000/api/health?probe=ready", {
      headers: { "x-request-id": "req-throw-1" },
    });

    const res = await GET(req);
    const rawText = await res.text();
    const body = JSON.parse(rawText) as {
      ok: boolean;
      error: { code: string; message: string };
    };

    expect(res.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(rawText).not.toContain("secretpass");
    expect(rawText).not.toContain("supabase.com");
    expect(rawText).not.toContain("ECONNREFUSED");
    expect(rawText).not.toContain("postgresql://");
  });

  it("returns 400 VALIDATION_ERROR for unsupported probe query values without calling DB", async () => {
    const req = new Request("http://localhost:3000/api/health?probe=invalid");
    const res = await GET(req);
    const body = (await res.json()) as {
      ok: boolean;
      error: { code: string };
    };

    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(mockedCheckDatabaseReadiness).not.toHaveBeenCalled();
  });
});
