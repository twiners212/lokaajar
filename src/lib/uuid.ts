const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates an RFC 9562 UUIDv7 string (millisecond-ordered + cryptographic randomness).
 * Uses safe 53-bit integer arithmetic compatible with ES2017+ compilation targets.
 */
export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  const timestamp = Date.now();
  const highBits = Math.floor(timestamp / 0x100000000);
  const lowBits = timestamp >>> 0;

  bytes[0] = (highBits >>> 8) & 0xff;
  bytes[1] = highBits & 0xff;
  bytes[2] = (lowBits >>> 24) & 0xff;
  bytes[3] = (lowBits >>> 16) & 0xff;
  bytes[4] = (lowBits >>> 8) & 0xff;
  bytes[5] = lowBits & 0xff;

  // Version 7 (0111)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // RFC 9562 variant (10xx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
