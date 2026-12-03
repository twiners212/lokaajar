import { createHash, timingSafeEqual } from "node:crypto";
import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { getEnv, type Env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { captureModuleError } from "@/lib/sentry";
import { executeDueTenantDeletions } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_CRON_SECRET_LENGTH = 32;
const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

function resolveConfiguredCronSecret(): string {
  const fromProcess = (process.env.CRON_SECRET || "").trim();
  let fromEnv = "";

  try {
    const env = getEnv() as Env & { CRON_SECRET?: string };
    if (typeof env.CRON_SECRET === "string") {
      fromEnv = env.CRON_SECRET.trim();
    }
  } catch {
    // Fail closed below if environment validation fails or CRON_SECRET is missing.
  }

  return process.env.CRON_SECRET !== undefined ? fromProcess : fromEnv;
}

function timingSafeSecretMatch(expectedSecret: string, providedToken: string): boolean {
  const expectedDigest = createHash("sha256").update(expectedSecret, "utf8").digest();
  const providedDigest = createHash("sha256").update(providedToken, "utf8").digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

async function handleTenantDeletionsCron(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  const configuredSecret = resolveConfiguredCronSecret();

  if (!configuredSecret || configuredSecret.length < MIN_CRON_SECRET_LENGTH) {
    logger.error({
      module: "privacy-cron",
      event: "cron_secret_not_configured",
      request_id: requestId,
      status_code: 503,
    });
    return apiError(
      "SERVICE_UNAVAILABLE",
      "Konfigurasi otorisasi cron penghapusan tenant belum tersedia.",
      503,
      { requestId, headers: NO_STORE_HEADERS }
    );
  }

  const authHeader = request.headers.get("authorization");
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
  const providedToken = bearerMatch?.[1]?.trim() ?? "";

  if (!providedToken || !timingSafeSecretMatch(configuredSecret, providedToken)) {
    logger.warn({
      module: "privacy-cron",
      event: "cron_unauthorized",
      request_id: requestId,
      status_code: 401,
    });
    return apiError("UNAUTHORIZED", "Token otorisasi cron tidak valid.", 401, {
      requestId,
      headers: NO_STORE_HEADERS,
    });
  }

  const startedAt = Date.now();
  try {
    const summary = await executeDueTenantDeletions();
    const executedTenantIds = summary.executed.map((item) => item.deleted_tenant_id);

    logger.info({
      module: "privacy-cron",
      event: "tenant_deletions_cron_completed",
      request_id: requestId,
      duration_ms: Date.now() - startedAt,
      status_code: 200,
      metadata: {
        due_count: summary.due_count,
        executed_count: executedTenantIds.length,
        executed_tenant_ids: executedTenantIds,
      },
    });

    return apiSuccess(
      {
        due_count: summary.due_count,
        executed_count: executedTenantIds.length,
        executed_tenant_ids: executedTenantIds,
      },
      { requestId, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error({
      module: "privacy-cron",
      event: "tenant_deletions_cron_failed",
      request_id: requestId,
      duration_ms: Date.now() - startedAt,
      status_code: 500,
      error,
    });

    captureModuleError(error, {
      module: "privacy-cron",
      request_id: requestId,
      event: "tenant_deletions_cron_failed",
    });

    return apiError("INTERNAL_ERROR", "Gagal mengeksekusi jadwal penghapusan tenant.", 500, {
      requestId,
      headers: NO_STORE_HEADERS,
    });
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleTenantDeletionsCron(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleTenantDeletionsCron(request);
}
