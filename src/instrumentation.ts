import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { initSentryServer, isSentryServerInitialized } from "@/lib/sentry";

export function register(): void {
  if (
    process.env.NEXT_RUNTIME === "nodejs" ||
    process.env.NEXT_RUNTIME === "edge" ||
    !process.env.NEXT_RUNTIME
  ) {
    initSentryServer();
  }
}

export const onRequestError: Instrumentation.onRequestError = (error, request, errorContext) => {
  if (!isSentryServerInitialized() && !initSentryServer()) {
    return;
  }
  Sentry.captureRequestError(error, request, errorContext);
};
