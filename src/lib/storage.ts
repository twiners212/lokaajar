import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "./env";
import { generateUuidV7, isValidUuid } from "./uuid";
import { IdentityTenantError } from "../modules/identity-tenant/session-guard";

export const MAX_SIGNED_URL_TTL_SECONDS = 120;
export const MAX_LETTERHEAD_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_STUDENT_IMPORT_XLSX_BYTES = 5 * 1024 * 1024;

export type SupportedUploadFileType = "png" | "jpg" | "webp" | "xlsx";

const ALLOWED_EXTENSIONS: Record<SupportedUploadFileType, readonly string[]> = {
  png: [".png"],
  jpg: [".jpg", ".jpeg"],
  webp: [".webp"],
  xlsx: [".xlsx"],
};

const ALLOWED_MIMES: Record<SupportedUploadFileType, readonly string[]> = {
  png: ["image/png"],
  jpg: ["image/jpeg", "image/jpg"],
  webp: ["image/webp"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
};

const CANONICAL_EXTENSION: Record<SupportedUploadFileType, string> = {
  png: "png",
  jpg: "jpg",
  webp: "webp",
  xlsx: "xlsx",
};

const CANONICAL_MIME: Record<SupportedUploadFileType, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export interface StorageListObjectItem {
  name: string;
  id: string | null;
}

export interface StorageBucketAdapter {
  upload(
    path: string,
    fileBody: Uint8Array,
    options: { contentType: string; upsert?: boolean }
  ): Promise<{ data: { path: string } | null; error: { message: string } | null }>;
  remove(paths: string[]): Promise<{ data: unknown; error: { message: string } | null }>;
  createSignedUrl(
    path: string,
    expiresIn: number
  ): Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
  list?(
    path?: string,
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: StorageListObjectItem[] | null; error: { message: string } | null }>;
}

let testStorageAdapterOverride: StorageBucketAdapter | null = null;
let cachedSupabaseAdminClient: SupabaseClient | null = null;

export function setStorageBucketAdapterForTests(adapter: StorageBucketAdapter | null): void {
  testStorageAdapterOverride = adapter;
}

export function resetStorageClientForTests(): void {
  cachedSupabaseAdminClient = null;
  testStorageAdapterOverride = null;
}

function getStorageBucketAdapter(): StorageBucketAdapter {
  if (testStorageAdapterOverride) {
    return testStorageAdapterOverride;
  }

  const env = getEnv();
  if (!cachedSupabaseAdminClient) {
    cachedSupabaseAdminClient = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }

  return cachedSupabaseAdminClient.storage.from(env.SUPABASE_STORAGE_BUCKET);
}

/**
 * Inspects leading magic bytes to verify actual binary file format regardless of filename/MIME spoofing.
 */
export function detectMagicBytesFileType(bytes: Uint8Array): SupportedUploadFileType | null {
  if (bytes.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "png";
    }
  }

  if (bytes.length >= 3) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "jpg";
    }
  }

  if (bytes.length >= 12) {
    // WebP: "RIFF" .... "WEBP"
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "webp";
    }
  }

  if (bytes.length >= 4) {
    // OOXML (.xlsx) ZIP local file header: 50 4B 03 04
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return "xlsx";
    }
  }

  return null;
}

export interface ValidatedUploadFile {
  detectedType: SupportedUploadFileType;
  extension: string;
  mimeType: string;
  bytes: Uint8Array;
}

/**
 * Validates file size, extension, optional MIME header, and binary magic bytes (`SEC-004`).
 */
export function validateUploadedFile(params: {
  filename: string;
  mimeType?: string | null;
  bytes: Uint8Array;
  allowedTypes: readonly SupportedUploadFileType[];
  maxBytes: number;
}): ValidatedUploadFile {
  const { filename, mimeType, bytes, allowedTypes, maxBytes } = params;

  if (bytes.byteLength === 0) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Berkas unggahan tidak boleh kosong.", 400);
  }

  if (bytes.byteLength > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1);
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      `Ukuran berkas melebihi batas maksimal ${maxMb} MB.`,
      422
    );
  }

  const normalizedName = filename.trim().toLowerCase();
  const dotIndex = normalizedName.lastIndexOf(".");
  const ext = dotIndex >= 0 ? normalizedName.slice(dotIndex) : "";

  const extMatchedType = allowedTypes.find((t) => ALLOWED_EXTENSIONS[t].includes(ext));
  if (!extMatchedType) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Ekstensi berkas tidak didukung untuk jenis unggahan ini.",
      422
    );
  }

  const normalizedMime = mimeType?.trim().toLowerCase() ?? "";
  if (normalizedMime.length > 0 && !ALLOWED_MIMES[extMatchedType].includes(normalizedMime)) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Tipe MIME berkas tidak sesuai dengan format yang diizinkan.",
      422
    );
  }

  const detectedMagicType = detectMagicBytesFileType(bytes);
  if (
    !detectedMagicType ||
    !allowedTypes.includes(detectedMagicType) ||
    detectedMagicType !== extMatchedType
  ) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Isi berkas (magic bytes) tidak sesuai atau menyamar sebagai format lain.",
      422
    );
  }

  return {
    detectedType: detectedMagicType,
    extension: CANONICAL_EXTENSION[detectedMagicType],
    mimeType: CANONICAL_MIME[detectedMagicType],
    bytes,
  };
}

export function buildTenantStoragePath(
  tenantId: string,
  category: "letterhead" | "questions" | "exports",
  extension: string
): string {
  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tenant tidak valid.", 400);
  }
  const cleanExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (!cleanExt) {
    throw new IdentityTenantError("INVALID_FILE_TYPE", "Ekstensi berkas tidak valid.", 422);
  }
  return `tenants/${tenantId}/${category}/${generateUuidV7()}.${cleanExt}`;
}

export function assertTenantStoragePath(tenantId: string, objectPath: string): string {
  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tenant tidak valid.", 400);
  }
  const trimmed = objectPath.trim();
  const expectedPrefix = `tenants/${tenantId}/`;
  if (!trimmed.startsWith(expectedPrefix) || trimmed.includes("..")) {
    throw new IdentityTenantError(
      "FORBIDDEN_ROLE",
      "Path penyimpanan tidak berada dalam ruang tenant aktif.",
      403
    );
  }
  return trimmed;
}

/**
 * Enforces the `SEC-002` maximum Signed URL TTL of 120 seconds.
 */
export function resolveSignedUrlTtlSeconds(requestedSeconds = MAX_SIGNED_URL_TTL_SECONDS): number {
  if (!Number.isFinite(requestedSeconds) || requestedSeconds <= 0) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Durasi Signed URL harus lebih besar dari 0 detik.",
      400
    );
  }
  return Math.min(Math.floor(requestedSeconds), MAX_SIGNED_URL_TTL_SECONDS);
}

export async function uploadTenantStorageFile(params: {
  tenantId: string;
  category: "letterhead" | "questions" | "exports";
  extension: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<{ path: string }> {
  const objectPath = buildTenantStoragePath(params.tenantId, params.category, params.extension);
  const adapter = getStorageBucketAdapter();
  const { data, error } = await adapter.upload(objectPath, params.bytes, {
    contentType: params.mimeType,
    upsert: false,
  });

  if (error || !data) {
    throw new IdentityTenantError(
      "SERVICE_UNAVAILABLE",
      "Gagal mengunggah berkas ke penyimpanan privat.",
      503
    );
  }

  return { path: data.path || objectPath };
}

export async function deleteTenantStorageFile(tenantId: string, objectPath: string): Promise<void> {
  const safePath = assertTenantStoragePath(tenantId, objectPath);
  const adapter = getStorageBucketAdapter();
  const { error } = await adapter.remove([safePath]);
  if (error) {
    throw new IdentityTenantError(
      "SERVICE_UNAVAILABLE",
      "Gagal menghapus berkas dari penyimpanan privat.",
      503
    );
  }
}

export async function createTenantSignedUrl(
  tenantId: string,
  objectPath: string,
  expiresInSeconds = MAX_SIGNED_URL_TTL_SECONDS
): Promise<{ signedUrl: string; expiresInSeconds: number }> {
  const safePath = assertTenantStoragePath(tenantId, objectPath);
  const ttl = resolveSignedUrlTtlSeconds(expiresInSeconds);
  const adapter = getStorageBucketAdapter();
  const { data, error } = await adapter.createSignedUrl(safePath, ttl);

  if (error || !data?.signedUrl) {
    throw new IdentityTenantError(
      "SERVICE_UNAVAILABLE",
      "Gagal membuat tautan akses sementara untuk berkas.",
      503
    );
  }

  return {
    signedUrl: data.signedUrl,
    expiresInSeconds: ttl,
  };
}

function isPlaceholderSupabaseConfig(): boolean {
  const env = getEnv();
  return (
    env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder.supabase.co") ||
    env.SUPABASE_SERVICE_ROLE_KEY.includes("placeholder")
  );
}

/**
 * Lists all object paths strictly inside `tenants/{tenantId}/` recursively (`SEC-006`).
 */
export async function listTenantStorageObjects(tenantId: string): Promise<string[]> {
  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tenant tidak valid.", 400);
  }

  if (!testStorageAdapterOverride && isPlaceholderSupabaseConfig()) {
    return [];
  }

  const adapter = getStorageBucketAdapter();
  if (typeof adapter.list !== "function") {
    return [];
  }

  const rootPrefix = `tenants/${tenantId}`;
  const queue: string[] = [rootPrefix];
  const visitedPrefixes = new Set<string>();
  const collected = new Set<string>();
  const pageLimit = 100;

  while (queue.length > 0) {
    const currentPrefix = queue.shift()!;
    if (visitedPrefixes.has(currentPrefix)) {
      continue;
    }
    visitedPrefixes.add(currentPrefix);

    let offset = 0;
    while (true) {
      const { data, error } = await adapter.list(currentPrefix, {
        limit: pageLimit,
        offset,
      });

      if (error) {
        throw new IdentityTenantError(
          "SERVICE_UNAVAILABLE",
          "Gagal mendaftar objek penyimpanan tenant untuk penghapusan.",
          503
        );
      }

      const items = data ?? [];
      for (const item of items) {
        if (!item?.name || item.name === ".emptyFolderPlaceholder") {
          continue;
        }
        const fullPath = `${currentPrefix}/${item.name}`;
        if (item.id === null) {
          queue.push(fullPath);
        } else {
          collected.add(assertTenantStoragePath(tenantId, fullPath));
        }
      }

      if (items.length < pageLimit) {
        break;
      }
      offset += pageLimit;
    }
  }

  return Array.from(collected).sort();
}

/**
 * Removes ALL storage objects strictly belonging to `tenants/{tenantId}/` during
 * Right to Erasure (`SEC-006`). Never touches any other tenant prefix.
 */
export async function deleteAllTenantStorageObjects(
  tenantId: string,
  knownPaths: readonly string[] = []
): Promise<{ removedPaths: string[] }> {
  if (!isValidUuid(tenantId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tenant tidak valid.", 400);
  }

  const pathsToRemove = new Set<string>();
  for (const rawPath of knownPaths) {
    if (typeof rawPath === "string" && rawPath.trim().length > 0) {
      pathsToRemove.add(assertTenantStoragePath(tenantId, rawPath));
    }
  }

  const listed = await listTenantStorageObjects(tenantId);
  for (const listedPath of listed) {
    pathsToRemove.add(assertTenantStoragePath(tenantId, listedPath));
  }

  const allPaths = Array.from(pathsToRemove).sort();
  if (allPaths.length === 0) {
    return { removedPaths: [] };
  }

  if (!testStorageAdapterOverride && isPlaceholderSupabaseConfig()) {
    return { removedPaths: [] };
  }

  const adapter = getStorageBucketAdapter();
  const batchSize = 100;
  for (let i = 0; i < allPaths.length; i += batchSize) {
    const batch = allPaths.slice(i, i + batchSize).map((p) => assertTenantStoragePath(tenantId, p));
    const { error } = await adapter.remove(batch);
    if (error) {
      throw new IdentityTenantError(
        "SERVICE_UNAVAILABLE",
        "Gagal menghapus berkas tenant dari penyimpanan privat.",
        503
      );
    }
  }

  return { removedPaths: allPaths };
}
