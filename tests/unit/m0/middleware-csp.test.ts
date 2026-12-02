import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { middleware } from "@/middleware";

describe("M0 middleware CSP policy (src/middleware.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows 'unsafe-eval' in script-src only when NODE_ENV !== 'production'", () => {
    vi.stubEnv("NODE_ENV", "development");
    const response = middleware(new NextRequest("http://localhost:3000/"));
    const csp = response.headers.get("Content-Security-Policy") ?? "";

    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("strictly omits 'unsafe-eval' from script-src when NODE_ENV === 'production'", () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = middleware(new NextRequest("https://lokaajar.id/"));
    const csp = response.headers.get("Content-Security-Policy") ?? "";

    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
});
