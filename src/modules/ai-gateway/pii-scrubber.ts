export type PiiEntityType = "EMAIL" | "PHONE" | "ID_NUMBER";

export interface PiiScrubResult {
  sanitizedText: string;
  scrubbedCount: number;
  detectedTypes: PiiEntityType[];
}

export interface PayloadScrubResult<T> {
  scrubbed: T;
  totalScrubbed: number;
  detectedTypes: PiiEntityType[];
}

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const INDONESIAN_PHONE_PATTERN =
  /(?:\+62|(?<![0-9])62|(?<![0-9])0)[\s.-]?8[1-9](?:[\s.-]?\d){7,11}(?!\d)/g;
const FORMATTED_NIK_PATTERN = /(?<!\d)\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}(?!\d)/g;
const LONG_NUMERIC_ID_PATTERN = /(?<!\d)\d{10,16}(?!\d)/g;

/**
 * Scrubs emails, Indonesian phone numbers (+62 / 628 / 08...), and 10-16 digit
 * NIK/NISN numbers from free-text curriculum inputs before any LLM call (`SEC-005`).
 */
export function scrubPiiText(input: string): PiiScrubResult {
  if (!input) {
    return { sanitizedText: input, scrubbedCount: 0, detectedTypes: [] };
  }

  let scrubbedCount = 0;
  const detectedSet = new Set<PiiEntityType>();

  const replaceWithTracking = (
    text: string,
    pattern: RegExp,
    replacement: string,
    entityType: PiiEntityType
  ): string => {
    const regex = new RegExp(pattern.source, pattern.flags);
    return text.replace(regex, () => {
      scrubbedCount += 1;
      detectedSet.add(entityType);
      return replacement;
    });
  };

  let sanitized = input;
  sanitized = replaceWithTracking(sanitized, EMAIL_PATTERN, "[REDACTED_EMAIL]", "EMAIL");
  sanitized = replaceWithTracking(sanitized, INDONESIAN_PHONE_PATTERN, "[REDACTED_PHONE]", "PHONE");
  sanitized = replaceWithTracking(sanitized, FORMATTED_NIK_PATTERN, "[REDACTED_ID]", "ID_NUMBER");
  sanitized = replaceWithTracking(sanitized, LONG_NUMERIC_ID_PATTERN, "[REDACTED_ID]", "ID_NUMBER");

  return {
    sanitizedText: sanitized,
    scrubbedCount,
    detectedTypes: Array.from(detectedSet),
  };
}

function scrubValueRecursive(
  value: unknown,
  detectedSet: Set<PiiEntityType>,
  counter: { count: number }
): unknown {
  if (typeof value === "string") {
    const result = scrubPiiText(value);
    counter.count += result.scrubbedCount;
    for (const type of result.detectedTypes) {
      detectedSet.add(type);
    }
    return result.sanitizedText;
  }

  if (Array.isArray(value)) {
    return value.map((item) => scrubValueRecursive(item, detectedSet, counter));
  }

  if (value !== null && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, fieldValue] of Object.entries(value as Record<string, unknown>)) {
      output[key] = scrubValueRecursive(fieldValue, detectedSet, counter);
    }
    return output;
  }

  return value;
}

/**
 * Deeply scrubs all string fields within an already-allowlisted curriculum payload.
 */
export function scrubAllowlistedPayload<T extends Record<string, unknown>>(
  payload: T
): PayloadScrubResult<T> {
  const detectedSet = new Set<PiiEntityType>();
  const counter = { count: 0 };
  const scrubbed = scrubValueRecursive(payload, detectedSet, counter) as T;

  return {
    scrubbed,
    totalScrubbed: counter.count,
    detectedTypes: Array.from(detectedSet),
  };
}
