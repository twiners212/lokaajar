import { createClient } from "@supabase/supabase-js";
import { getEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import {
  assertTenantStoragePath,
  detectMagicBytesFileType,
  MAX_LETTERHEAD_LOGO_BYTES,
} from "../../lib/storage";
import { getCurriculumDocument } from "../curriculum-admin/service";
import type { VerifiedStaffContext } from "../identity-tenant/session-guard";
import { exportCurriculumToDocx } from "./docx-exporter";
import { exportCurriculumToPdf } from "./pdf-exporter";
import {
  buildSafeExportFilename,
  DOCUMENT_EXPORT_MIME_TYPES,
  normalizeCurriculumExportData,
  type DocumentExportFormat,
  type DocumentExportOptions,
  type ExportedDocumentFile,
} from "./types";

export * from "./types";
export { exportCurriculumToDocx } from "./docx-exporter";
export { exportCurriculumToPdf, PDF_MARGIN_20MM_PT } from "./pdf-exporter";

export type DocumentLogoLoader = (
  tenantId: string,
  objectPath: string
) => Promise<Uint8Array | null>;

let testLogoLoaderOverride: DocumentLogoLoader | null = null;

export function setDocumentLogoLoaderForTests(loader: DocumentLogoLoader | null): void {
  testLogoLoaderOverride = loader;
}

export function resetDocumentLogoLoaderForTests(): void {
  testLogoLoaderOverride = null;
}

async function downloadLogoFromPrivateBucket(
  tenantId: string,
  logoPath: string
): Promise<Uint8Array | null> {
  const safePath = assertTenantStoragePath(tenantId, logoPath);
  const env = getEnv();

  if (
    env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder.supabase.co") ||
    env.SUPABASE_SERVICE_ROLE_KEY.includes("placeholder")
  ) {
    return null;
  }

  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await client.storage.from(env.SUPABASE_STORAGE_BUCKET).download(safePath);

  if (error || !data) {
    return null;
  }

  const arrayBuffer = await data.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

/**
 * Loads school letterhead logo bytes from private bucket `lokaajar-files`,
 * falling back gracefully to `null` (text-only letterhead) if missing, unsupported, or unreachable.
 */
export async function loadTenantLetterheadLogoBytes(
  tenantId: string,
  logoPath: string | null
): Promise<Uint8Array | null> {
  if (!logoPath) {
    return null;
  }

  try {
    const safePath = assertTenantStoragePath(tenantId, logoPath);
    const bytes = testLogoLoaderOverride
      ? await testLogoLoaderOverride(tenantId, safePath)
      : await downloadLogoFromPrivateBucket(tenantId, safePath);

    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_LETTERHEAD_LOGO_BYTES) {
      return null;
    }

    const detected = detectMagicBytesFileType(bytes);
    if (detected !== "png" && detected !== "jpg") {
      return null;
    }

    return bytes;
  } catch (error) {
    logger.warn({
      module: "document-export",
      event: "letterhead_logo_load_fallback",
      tenant_id: tenantId,
      error,
    });
    return null;
  }
}

/**
 * Loads a curriculum document inside `withTenantContext` (`404` if missing or cross-tenant)
 * and renders it as an editable `.docx` or A4 `.pdf` with school letterhead & signatures (`FR-007`).
 */
export async function exportCurriculumDocumentById(
  staff: VerifiedStaffContext,
  docId: string,
  format: DocumentExportFormat,
  options: DocumentExportOptions = {}
): Promise<ExportedDocumentFile> {
  const { document, school } = await getCurriculumDocument(staff, docId);
  const logoBytes = await loadTenantLetterheadLogoBytes(
    school.tenant_id,
    school.letterhead_logo_path
  );

  const normalized = normalizeCurriculumExportData(
    {
      document,
      school,
      logoBytes,
    },
    options
  );

  const buffer =
    format === "docx"
      ? await exportCurriculumToDocx(normalized)
      : await exportCurriculumToPdf(normalized);

  return {
    buffer,
    filename: buildSafeExportFilename(document, format),
    mimeType: DOCUMENT_EXPORT_MIME_TYPES[format],
    format,
  };
}
