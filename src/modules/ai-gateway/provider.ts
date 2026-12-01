import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateObject } from "ai";
import { z } from "zod";
import { getEnv } from "../../lib/env";

export interface AiGenerateStructuredRequest<TSchema extends z.ZodTypeAny> {
  schema: TSchema;
  schemaName: string;
  schemaDescription: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  abortSignal?: AbortSignal;
}

export interface AiProviderAdapter {
  readonly providerName: string;
  readonly modelName: string;
  generateStructured<TSchema extends z.ZodTypeAny>(
    request: AiGenerateStructuredRequest<TSchema>
  ): Promise<z.infer<TSchema>>;
}

export class AiProviderTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Permintaan penyedia AI melebihi batas waktu ${timeoutMs} ms.`);
    this.name = "AiProviderTimeoutError";
  }
}

export interface VercelAiProviderOptions {
  provider?: "google" | "anthropic";
  model?: string;
  apiKey?: string;
}

function createCombinedAbortController(
  timeoutMs: number,
  parentSignal?: AbortSignal
): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new AiProviderTimeoutError(timeoutMs));
  }, timeoutMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason ?? new Error("Permintaan AI dibatalkan."));
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener("abort", onParentAbort);
      }
    },
  };
}

/**
 * Executes an async AI operation with a hard timeout guard and AbortSignal propagation.
 */
export async function withAiTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
  parentSignal?: AbortSignal
): Promise<T> {
  const safeTimeoutMs = Math.max(10, timeoutMs);
  const { controller, cleanup } = createCombinedAbortController(safeTimeoutMs, parentSignal);

  let rejectTimer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    rejectTimer = setTimeout(() => {
      reject(new AiProviderTimeoutError(safeTimeoutMs));
    }, safeTimeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (rejectTimer) {
      clearTimeout(rejectTimer);
    }
    cleanup();
  }
}

/**
 * Provider-agnostic Vercel AI SDK adapter (`@ai-sdk/google` or `@ai-sdk/anthropic`).
 */
export function createVercelAiProvider(options: VercelAiProviderOptions = {}): AiProviderAdapter {
  const env = getEnv();
  const providerName = options.provider ?? env.AI_PROVIDER;
  const modelName = options.model ?? env.AI_MODEL;
  const apiKey = options.apiKey ?? env.AI_API_KEY;

  const languageModel =
    providerName === "anthropic"
      ? createAnthropic({ apiKey })(modelName)
      : createGoogleGenerativeAI({ apiKey })(modelName);

  return {
    providerName,
    modelName,
    async generateStructured<TSchema extends z.ZodTypeAny>(
      request: AiGenerateStructuredRequest<TSchema>
    ): Promise<z.infer<TSchema>> {
      return withAiTimeout(
        request.timeoutMs,
        async (signal) => {
          const result = await generateObject({
            model: languageModel,
            schema: request.schema,
            schemaName: request.schemaName,
            schemaDescription: request.schemaDescription,
            system: request.system,
            prompt: request.prompt,
            abortSignal: signal,
            maxRetries: 0,
          });
          return result.object as z.infer<TSchema>;
        },
        request.abortSignal
      );
    },
  };
}

export type MockAiHandler = (request: {
  schemaName: string;
  schemaDescription: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  abortSignal: AbortSignal;
}) => Promise<unknown>;

/**
 * Deterministic mock/stub provider for automated unit & integration tests (zero external LLM calls).
 */
export function createMockAiProvider(
  handler: MockAiHandler,
  meta: { providerName?: string; modelName?: string } = {}
): AiProviderAdapter {
  return {
    providerName: meta.providerName ?? "mock",
    modelName: meta.modelName ?? "mock-deterministic-v1",
    async generateStructured<TSchema extends z.ZodTypeAny>(
      request: AiGenerateStructuredRequest<TSchema>
    ): Promise<z.infer<TSchema>> {
      return withAiTimeout(
        request.timeoutMs,
        async (signal) => {
          const rawOutput = await handler({
            schemaName: request.schemaName,
            schemaDescription: request.schemaDescription,
            system: request.system,
            prompt: request.prompt,
            timeoutMs: request.timeoutMs,
            abortSignal: signal,
          });
          return request.schema.parse(rawOutput);
        },
        request.abortSignal
      );
    },
  };
}
