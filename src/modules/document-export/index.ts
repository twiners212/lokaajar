import { and, eq } from "drizzle-orm";
import { createClient } from "@supabase/supabase-js";
import { withTenantContext } from "../../db";
import { authUsers, examSessions, tenantMemberships, tenants } from "../../db/schema";
import { getEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import {
  assertTenantStoragePath,
  detectMagicBytesFileType,
  MAX_LETTERHEAD_LOGO_BYTES,
} from "../../lib/storage";
import { getCurriculumDocument } from "../curriculum-admin/service";
import { getExamSessionAnalysis } from "../psychometrics-ctt/service";
import type { VerifiedStaffContext } from "../identity-tenant/session-guard";
import { exportCurriculumToDocx } from "./docx-exporter";
import {
  buildExamAnalysisExportFilename,
  EXAM_ANALYSIS_MIME_TYPES,
  generateExamAnalysisPdf,
  generateExamAnalysisXlsx,
  type ExamAnalysisExportFormat,
} from "./exam-analysis-export";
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
export {
  generateExamPrintPdf,
  type ExamPrintParticipantRow,
  type ExamPrintPdfInput,
  type ExamPrintProctorLogRow,
} from "./exam-print-pdf";
export {
  buildExamAnalysisExportFilename,
  EXAM_ANALYSIS_EXPORT_FORMATS,
  EXAM_ANALYSIS_MIME_TYPES,
  generateExamAnalysisPdf,
  generateExamAnalysisXlsx,
  type ExamAnalysisExportFormat,
  type ExamAnalysisExportInput,
  type ExamAnalysisExportSchoolMeta,
  type HydratedExamSessionAnalysis,
} from "./exam-analysis-export";
export {
  BILLING_SPJ_PDF_LABELS,
  buildBillingSpjFilename,
  formatRupiahIdr,
  generateBillingSpjPdf,
  terbilangRupiah,
  type BillingSpjPdfInput,
  type BillingSpjPdfType,
  type BillingSpjSchoolMeta,
  type BillingSpjTransactionMeta,
} from "./billing-spj-pdf";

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

export interface ExportedExamAnalysisFile {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  format: ExamAnalysisExportFormat;
}

/**
 * Exports deterministic CTT psychometrics & KKTP mastery report for an exam session
 * as an A4 letterhead `.pdf` or multi-sheet `.xlsx` (`FR-014`, `SEC-004`).
 */
export async function exportExamSessionAnalysis(
  staff: VerifiedStaffContext,
  sessionId: string,
  format: ExamAnalysisExportFormat
): Promise<ExportedExamAnalysisFile> {
  const analysisData = await getExamSessionAnalysis(staff, sessionId);

  const schoolMeta = await withTenantContext(staff.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        tenant_name: tenants.name,
        tenant_address: tenants.address,
        tenant_npsn: tenants.npsn,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
        letterhead_logo_path: tenants.letterhead_logo_path,
        teacher_name: authUsers.name,
        created_by: examSessions.created_by,
      })
      .from(examSessions)
      .innerJoin(tenants, eq(tenants.id, examSessions.tenant_id))
      .leftJoin(authUsers, eq(authUsers.id, examSessions.created_by))
      .where(and(eq(examSessions.id, sessionId), eq(examSessions.tenant_id, staff.tenantId)))
      .limit(1);

    let teacherNip: string | null = null;
    if (row?.created_by) {
      const [membership] = await tx
        .select({ nip_or_id: tenantMemberships.nip_or_id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenant_id, staff.tenantId),
            eq(tenantMemberships.user_id, row.created_by)
          )
        )
        .limit(1);
      teacherNip = membership?.nip_or_id ?? null;
    }

    return {
      name: row?.tenant_name ?? "Satuan Pendidikan",
      address: row?.tenant_address ?? null,
      npsn: row?.tenant_npsn ?? null,
      principal_name: row?.principal_name ?? null,
      principal_nip: row?.principal_nip ?? null,
      letterhead_logo_path: row?.letterhead_logo_path ?? null,
      teacher_name: row?.teacher_name ?? staff.name,
      teacher_nip: teacherNip,
    };
  });

  const logoBytes = await loadTenantLetterheadLogoBytes(
    staff.tenantId,
    schoolMeta.letterhead_logo_path
  );

  const exportInput = {
    school: {
      name: schoolMeta.name,
      address: schoolMeta.address,
      npsn: schoolMeta.npsn,
      principal_name: schoolMeta.principal_name,
      principal_nip: schoolMeta.principal_nip,
      teacher_name: schoolMeta.teacher_name,
      teacher_nip: schoolMeta.teacher_nip,
      logoBytes,
    },
    data: analysisData,
  };

  const buffer =
    format === "xlsx"
      ? await generateExamAnalysisXlsx(exportInput)
      : await generateExamAnalysisPdf(exportInput);

  return {
    buffer,
    filename: buildExamAnalysisExportFilename(analysisData.exam_session.title, format),
    mimeType: EXAM_ANALYSIS_MIME_TYPES[format],
    format,
  };
}
