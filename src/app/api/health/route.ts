import { checkDatabaseReadiness, type DatabaseReadinessResult } from "@/db";
import { apiError, apiSuccess, getRequestId } from "@/lib/api-response";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

type ReadinessChecker = () => Promise<DatabaseReadinessResult>;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

/**
 * Creates the GET handler for `/api/health` supporting `?probe=live` and `?probe=ready`.
 */
function createHealthHandler(readinessChecker?: ReadinessChecker) {
  return async function handleHealthGet(request: Request) {
    const requestId = getRequestId(request);
    const { searchParams } = new URL(request.url);
    const probe = searchParams.get("probe") ?? "live";

    if (probe === "live") {
      return apiSuccess({ status: "live" as const }, { requestId, headers: NO_STORE_HEADERS });
    }

    if (probe !== "ready") {
      return apiError(
        "VALIDATION_ERROR",
        "Parameter probe harus bernilai 'live' atau 'ready'.",
        400,
        { requestId, headers: NO_STORE_HEADERS }
      );
    }

    const startedAt = Date.now();
    try {
      const check = readinessChecker ?? checkDatabaseReadiness;
      const result = await check();

      if (!result.ready) {
        return apiError("SERVICE_UNAVAILABLE", "Layanan database belum siap.", 503, {
          requestId,
          headers: NO_STORE_HEADERS,
        });
      }

      return apiSuccess(
        {
          status: "ready" as const,
          schema: result.schema,
        },
        { requestId, headers: NO_STORE_HEADERS }
      );
    } catch {
      logger.error({
        module: "observability-health",
        event: "health_ready_probe_exception",
        request_id: requestId,
        duration_ms: Date.now() - startedAt,
        status_code: 503,
      });

      return apiError("SERVICE_UNAVAILABLE", "Layanan database belum siap.", 503, {
        requestId,
        headers: NO_STORE_HEADERS,
      });
    }
  };
}

export const GET = createHealthHandler();
