import { and, asc, desc, eq, ilike, lt, or, sql } from "drizzle-orm";
import { withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  authUsers,
  curriculumCpReferences,
  curriculumDocuments,
  subjects,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
} from "../../db/schema";
import type {
  CurriculumContentJson,
  CurriculumDocType,
  CurriculumPhase,
  GraduateDimensionCode,
} from "../../db/schema/types";
import { logger } from "../../lib/logger";
import { sanitizePlainText, sanitizeQuestionHtml } from "../../lib/sanitize";
import { createTenantSignedUrl, MAX_SIGNED_URL_TTL_SECONDS } from "../../lib/storage";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { generateCurriculumDocWithAi, refundAiQuota, type AiProviderAdapter } from "../ai-gateway";
import { IdentityTenantError, type VerifiedStaffContext } from "../identity-tenant/session-guard";
import {
  calculateTotalJp,
  isValidParentDocProgression,
  recalculateProtaPromesEntriesJp,
} from "./jp-calculator";
import type {
  CurriculumContentJsonInput,
  CurriculumCpSummaryDto,
  CurriculumDocumentDto,
  CurriculumLinkedDocRefDto,
  CurriculumSchoolHeaderDto,
  CreateCurriculumDocumentInput,
  GenerateCurriculumDocumentRequestInput,
  ListCurriculumDocumentsQueryInput,
  UpdateCurriculumDocumentInput,
} from "./schemas";

let testCurriculumAiAdapterOverride: AiProviderAdapter | null = null;

export function setCurriculumAiAdapterForTests(adapter: AiProviderAdapter | null): void {
  testCurriculumAiAdapterOverride = adapter;
}

export function resetCurriculumAiAdapterForTests(): void {
  testCurriculumAiAdapterOverride = null;
}

function assertUuidParam(value: string, field: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new IdentityTenantError("VALIDATION_ERROR", `${label} tidak valid.`, 400, [
      { field, issue: "Format UUID tidak valid" },
    ]);
  }
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function assertDocumentReadable(
  doc: { author_id: string; visibility: string },
  context: VerifiedStaffContext
): void {
  if (
    doc.author_id === context.userId ||
    doc.visibility === "SHARED_LIBRARY" ||
    context.activeRole === "SCHOOL_ADMIN"
  ) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki akses ke dokumen kurikulum pribadi ini.",
    403
  );
}

function assertDocumentWritable(doc: { author_id: string }, context: VerifiedStaffContext): void {
  if (doc.author_id === context.userId) {
    return;
  }
  throw new IdentityTenantError(
    "FORBIDDEN_ROLE",
    "Hanya pembuat dokumen yang dapat mengubah atau menghapus dokumen kurikulum ini.",
    403
  );
}

async function recordAuditLog(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    actorUserId: string | null;
    action: string;
    targetEntity: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(tenantAuditLogs).values({
    id: generateUuidV7(),
    tenant_id: params.tenantId,
    actor_user_id: params.actorUserId,
    action: params.action,
    target_entity: params.targetEntity,
    target_id: params.targetId ?? null,
    metadata: params.metadata ?? {},
  });
}

async function resolveLogoSignedUrl(
  tenantId: string,
  logoPath: string | null
): Promise<string | null> {
  if (!logoPath) {
    return null;
  }
  try {
    const { signedUrl } = await createTenantSignedUrl(
      tenantId,
      logoPath,
      MAX_SIGNED_URL_TTL_SECONDS
    );
    return signedUrl;
  } catch (error) {
    logger.warn({
      module: "curriculum-admin",
      event: "curriculum_logo_signed_url_failed",
      tenant_id: tenantId,
      error,
    });
    return null;
  }
}

/**
 * Sanitizes rich HTML & plain-text sections inside `content_json` (`SEC-004`)
 * and deterministically recalculates Prota/Promes row `alokasi_jp` values.
 */
export function sanitizeCurriculumContent(
  input: CurriculumContentJsonInput | CurriculumContentJson,
  jpPerWeek: number
): CurriculumContentJson {
  const sanitizedProtaPromes = input.prota_promes
    ? {
        semester: input.prota_promes.semester,
        entries: recalculateProtaPromesEntriesJp(
          input.prota_promes.entries.map((entry) => ({
            materi_pokok: sanitizePlainText(entry.materi_pokok) || "Materi Pokok",
            alokasi_minggu: entry.alokasi_minggu,
            alokasi_jp: calculateTotalJp(entry.alokasi_minggu, jpPerWeek),
            ...(entry.bulan_atau_pekan
              ? { bulan_atau_pekan: sanitizePlainText(entry.bulan_atau_pekan) }
              : {}),
            ...(entry.keterangan ? { keterangan: sanitizePlainText(entry.keterangan) } : {}),
          })),
          jpPerWeek
        ),
      }
    : undefined;

  const sanitizedAtp = input.atp
    ? {
        alur_tujuan: input.atp.alur_tujuan.map((item) => ({
          kode_tp: sanitizePlainText(item.kode_tp) || "TP",
          tujuan_pembelajaran: sanitizeQuestionHtml(item.tujuan_pembelajaran),
          materi_pokok: sanitizePlainText(item.materi_pokok) || "Materi Pokok",
          estimasi_jp: item.estimasi_jp,
          profil_lulusan_terkait: [...item.profil_lulusan_terkait],
        })),
      }
    : undefined;

  return {
    ...(input.topic !== undefined ? { topic: sanitizePlainText(input.topic) } : {}),
    ...(input.grade_level !== undefined
      ? { grade_level: sanitizePlainText(input.grade_level) }
      : {}),
    ...(input.cp_summary !== undefined
      ? { cp_summary: sanitizeQuestionHtml(input.cp_summary) }
      : {}),
    ...(input.learning_objectives !== undefined
      ? {
          learning_objectives: input.learning_objectives
            .map((obj) => sanitizePlainText(obj))
            .filter((obj) => obj.length > 0),
        }
      : {}),
    rpm_modul_ajar: {
      identifikasi: sanitizeQuestionHtml(input.rpm_modul_ajar.identifikasi),
      desain_pembelajaran: sanitizeQuestionHtml(input.rpm_modul_ajar.desain_pembelajaran),
      pengalaman_belajar: {
        memahami: sanitizeQuestionHtml(input.rpm_modul_ajar.pengalaman_belajar.memahami),
        mengaplikasi: sanitizeQuestionHtml(input.rpm_modul_ajar.pengalaman_belajar.mengaplikasi),
        merefleksi: sanitizeQuestionHtml(input.rpm_modul_ajar.pengalaman_belajar.merefleksi),
      },
      asesmen: sanitizeQuestionHtml(input.rpm_modul_ajar.asesmen),
    },
    lkpd: {
      judul: sanitizePlainText(input.lkpd.judul),
      petunjuk_belajar: sanitizeQuestionHtml(input.lkpd.petunjuk_belajar),
      aktivitas: input.lkpd.aktivitas.map((act) => ({
        nomor: act.nomor,
        judul: sanitizePlainText(act.judul) || `Aktivitas ${act.nomor}`,
        instruksi: sanitizeQuestionHtml(act.instruksi),
        hasil_yang_diharapkan: sanitizeQuestionHtml(act.hasil_yang_diharapkan),
      })),
    },
    rubrik: {
      skala_penilaian: sanitizePlainText(input.rubrik.skala_penilaian),
      kriteria: input.rubrik.kriteria.map((crit) => ({
        aspek: sanitizePlainText(crit.aspek) || "Kriteria",
        indikator_mahir: sanitizeQuestionHtml(crit.indikator_mahir),
        indikator_cakap: sanitizeQuestionHtml(crit.indikator_cakap),
        indikator_berkembang: sanitizeQuestionHtml(crit.indikator_berkembang),
        bobot_persen: crit.bobot_persen,
      })),
    },
    instrumen: {
      ringkasan: sanitizeQuestionHtml(input.instrumen.ringkasan),
      daftar_pertanyaan: input.instrumen.daftar_pertanyaan.map((item) => ({
        nomor: item.nomor,
        jenis: item.jenis,
        pertanyaan: sanitizeQuestionHtml(item.pertanyaan),
        kunci_atau_panduan: sanitizeQuestionHtml(item.kunci_atau_panduan),
      })),
    },
    refleksi: {
      refleksi_guru: input.refleksi.refleksi_guru
        .map((line) => sanitizeQuestionHtml(line))
        .filter((line) => line.length > 0),
      refleksi_peserta_didik: input.refleksi.refleksi_peserta_didik
        .map((line) => sanitizeQuestionHtml(line))
        .filter((line) => line.length > 0),
      rencana_tindak_lanjut: sanitizeQuestionHtml(input.refleksi.rencana_tindak_lanjut),
    },
    ...(sanitizedProtaPromes ? { prota_promes: sanitizedProtaPromes } : {}),
    ...(sanitizedAtp ? { atp: sanitizedAtp } : {}),
  };
}

async function resolveAcademicYear(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  requestedYearId?: string
): Promise<{ id: string; label: string; active_semester: 1 | 2 }> {
  if (requestedYearId) {
    const [year] = await tx
      .select({
        id: academicYears.id,
        label: academicYears.label,
        active_semester: academicYears.active_semester,
      })
      .from(academicYears)
      .where(and(eq(academicYears.id, requestedYearId), eq(academicYears.tenant_id, tenantId)))
      .limit(1);

    if (!year) {
      throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran tidak ditemukan.", 404);
    }
    return year;
  }

  const [currentYear] = await tx
    .select({
      id: academicYears.id,
      label: academicYears.label,
      active_semester: academicYears.active_semester,
    })
    .from(academicYears)
    .where(and(eq(academicYears.tenant_id, tenantId), eq(academicYears.is_current, true)))
    .limit(1);

  if (currentYear) {
    return currentYear;
  }

  const [fallbackYear] = await tx
    .select({
      id: academicYears.id,
      label: academicYears.label,
      active_semester: academicYears.active_semester,
    })
    .from(academicYears)
    .where(eq(academicYears.tenant_id, tenantId))
    .orderBy(desc(academicYears.created_at))
    .limit(1);

  if (!fallbackYear) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Tahun ajaran aktif belum diatur untuk sekolah ini.",
      400
    );
  }
  return fallbackYear;
}

async function resolveSubject(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  subjectId: string
): Promise<{ id: string; name: string; code: string }> {
  const [subject] = await tx
    .select({
      id: subjects.id,
      name: subjects.name,
      code: subjects.code,
    })
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.tenant_id, tenantId)))
    .limit(1);

  if (!subject) {
    throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
  }
  return subject;
}

async function resolveParentDocument(
  tx: LokaAjarDbTransaction,
  context: VerifiedStaffContext,
  parentDocId: string,
  childDocType: CurriculumDocType,
  currentDocId?: string
): Promise<{ id: string; doc_type: CurriculumDocType; title: string; topic: string | undefined }> {
  if (currentDocId && parentDocId === currentDocId) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Dokumen tidak dapat merujuk dirinya sendiri sebagai dokumen induk.",
      400,
      [{ field: "parent_doc_id", issue: "Self-reference tidak diperbolehkan" }]
    );
  }

  const [parent] = await tx
    .select({
      id: curriculumDocuments.id,
      author_id: curriculumDocuments.author_id,
      visibility: curriculumDocuments.visibility,
      doc_type: curriculumDocuments.doc_type,
      title: curriculumDocuments.title,
      content_json: curriculumDocuments.content_json,
    })
    .from(curriculumDocuments)
    .where(
      and(
        eq(curriculumDocuments.id, parentDocId),
        eq(curriculumDocuments.tenant_id, context.tenantId)
      )
    )
    .limit(1);

  if (!parent) {
    throw new IdentityTenantError("NOT_FOUND", "Dokumen induk tidak ditemukan.", 404);
  }

  assertDocumentReadable(parent, context);

  if (!isValidParentDocProgression(parent.doc_type, childDocType)) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      `Relasi dokumen induk tidak valid: ${parent.doc_type} tidak dapat menjadi induk dari ${childDocType}. Urutan resmi: PROTA -> PROMES -> ATP -> RPM/MODUL_AJAR -> LKPD.`,
      400,
      [{ field: "parent_doc_id", issue: "Urutan hierarki dokumen kurikulum tidak sesuai" }]
    );
  }

  return {
    id: parent.id,
    doc_type: parent.doc_type,
    title: parent.title,
    topic: parent.content_json?.topic,
  };
}

async function resolveCpReferenceById(
  tx: LokaAjarDbTransaction,
  cpReferenceId: string
): Promise<CurriculumCpSummaryDto> {
  const [cp] = await tx
    .select({
      id: curriculumCpReferences.id,
      regulation_code: curriculumCpReferences.regulation_code,
      education_level: curriculumCpReferences.education_level,
      phase: curriculumCpReferences.phase,
      subject_name: curriculumCpReferences.subject_name,
      element_name: curriculumCpReferences.element_name,
      cp_text: curriculumCpReferences.cp_text,
    })
    .from(curriculumCpReferences)
    .where(eq(curriculumCpReferences.id, cpReferenceId))
    .limit(1);

  if (!cp) {
    throw new IdentityTenantError("NOT_FOUND", "Referensi CP 13/2025 tidak ditemukan.", 404);
  }
  return cp;
}

async function fetchHydratedDocument(
  tx: LokaAjarDbTransaction,
  context: VerifiedStaffContext,
  docId: string
): Promise<{ document: CurriculumDocumentDto; school: CurriculumSchoolHeaderDto }> {
  const [row] = await tx
    .select({
      id: curriculumDocuments.id,
      tenant_id: curriculumDocuments.tenant_id,
      author_id: curriculumDocuments.author_id,
      author_name: authUsers.name,
      author_nip: tenantMemberships.nip_or_id,
      academic_year_id: curriculumDocuments.academic_year_id,
      academic_year_label: academicYears.label,
      active_semester: academicYears.active_semester,
      subject_id: curriculumDocuments.subject_id,
      subject_name: subjects.name,
      subject_code: subjects.code,
      cp_reference_id: curriculumDocuments.cp_reference_id,
      parent_doc_id: curriculumDocuments.parent_doc_id,
      doc_type: curriculumDocuments.doc_type,
      title: curriculumDocuments.title,
      grade_phase: curriculumDocuments.grade_phase,
      effective_weeks: curriculumDocuments.effective_weeks,
      jp_per_week: curriculumDocuments.jp_per_week,
      total_jp: curriculumDocuments.total_jp,
      pedagogy_model: curriculumDocuments.pedagogy_model,
      graduate_dimensions: curriculumDocuments.graduate_dimensions,
      facility_context: curriculumDocuments.facility_context,
      content_json: curriculumDocuments.content_json,
      is_ai_draft: curriculumDocuments.is_ai_draft,
      reviewed_by_teacher: curriculumDocuments.reviewed_by_teacher,
      visibility: curriculumDocuments.visibility,
      created_at: curriculumDocuments.created_at,
      updated_at: curriculumDocuments.updated_at,
      school_name: tenants.name,
      institution_type: tenants.institution_type,
      npsn: tenants.npsn,
      address: tenants.address,
      principal_name: tenants.principal_name,
      principal_nip: tenants.principal_nip,
      letterhead_logo_path: tenants.letterhead_logo_path,
    })
    .from(curriculumDocuments)
    .innerJoin(tenants, eq(tenants.id, curriculumDocuments.tenant_id))
    .innerJoin(authUsers, eq(authUsers.id, curriculumDocuments.author_id))
    .innerJoin(academicYears, eq(academicYears.id, curriculumDocuments.academic_year_id))
    .innerJoin(subjects, eq(subjects.id, curriculumDocuments.subject_id))
    .leftJoin(
      tenantMemberships,
      and(
        eq(tenantMemberships.tenant_id, curriculumDocuments.tenant_id),
        eq(tenantMemberships.user_id, curriculumDocuments.author_id)
      )
    )
    .where(
      and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
    )
    .limit(1);

  if (!row) {
    throw new IdentityTenantError("NOT_FOUND", "Dokumen kurikulum tidak ditemukan.", 404);
  }

  assertDocumentReadable(row, context);

  let cpReference: CurriculumCpSummaryDto | null = null;
  if (row.cp_reference_id) {
    const [cpRow] = await tx
      .select({
        id: curriculumCpReferences.id,
        regulation_code: curriculumCpReferences.regulation_code,
        education_level: curriculumCpReferences.education_level,
        phase: curriculumCpReferences.phase,
        subject_name: curriculumCpReferences.subject_name,
        element_name: curriculumCpReferences.element_name,
        cp_text: curriculumCpReferences.cp_text,
      })
      .from(curriculumCpReferences)
      .where(eq(curriculumCpReferences.id, row.cp_reference_id))
      .limit(1);
    cpReference = cpRow ?? null;
  }

  let parentDoc: CurriculumLinkedDocRefDto | null = null;
  if (row.parent_doc_id) {
    const [parentRow] = await tx
      .select({
        id: curriculumDocuments.id,
        doc_type: curriculumDocuments.doc_type,
        title: curriculumDocuments.title,
        author_id: curriculumDocuments.author_id,
        visibility: curriculumDocuments.visibility,
      })
      .from(curriculumDocuments)
      .where(
        and(
          eq(curriculumDocuments.id, row.parent_doc_id),
          eq(curriculumDocuments.tenant_id, context.tenantId)
        )
      )
      .limit(1);

    if (
      parentRow &&
      (parentRow.author_id === context.userId ||
        parentRow.visibility === "SHARED_LIBRARY" ||
        context.activeRole === "SCHOOL_ADMIN")
    ) {
      parentDoc = {
        id: parentRow.id,
        doc_type: parentRow.doc_type,
        title: parentRow.title,
      };
    }
  }

  const childRows = await tx
    .select({
      id: curriculumDocuments.id,
      doc_type: curriculumDocuments.doc_type,
      title: curriculumDocuments.title,
    })
    .from(curriculumDocuments)
    .where(
      and(
        eq(curriculumDocuments.tenant_id, context.tenantId),
        eq(curriculumDocuments.parent_doc_id, row.id),
        context.activeRole === "SCHOOL_ADMIN"
          ? sql`true`
          : or(
              eq(curriculumDocuments.author_id, context.userId),
              eq(curriculumDocuments.visibility, "SHARED_LIBRARY")
            )!
      )
    )
    .orderBy(asc(curriculumDocuments.created_at));

  const signedLogoUrl = await resolveLogoSignedUrl(context.tenantId, row.letterhead_logo_path);

  return {
    document: {
      id: row.id,
      tenant_id: row.tenant_id,
      author_id: row.author_id,
      author_name: row.author_name,
      author_nip: row.author_nip ?? null,
      academic_year_id: row.academic_year_id,
      academic_year_label: row.academic_year_label,
      active_semester: row.active_semester,
      subject_id: row.subject_id,
      subject_name: row.subject_name,
      subject_code: row.subject_code,
      cp_reference_id: row.cp_reference_id,
      cp_reference: cpReference,
      parent_doc_id: row.parent_doc_id,
      parent_doc: parentDoc,
      child_docs: childRows,
      doc_type: row.doc_type,
      title: row.title,
      grade_phase: row.grade_phase,
      effective_weeks: row.effective_weeks,
      jp_per_week: row.jp_per_week,
      total_jp: row.total_jp,
      pedagogy_model: row.pedagogy_model,
      graduate_dimensions: row.graduate_dimensions,
      facility_context: row.facility_context,
      content_json: row.content_json,
      is_ai_draft: row.is_ai_draft,
      reviewed_by_teacher: row.reviewed_by_teacher,
      visibility: row.visibility,
      can_edit: row.author_id === context.userId,
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
    },
    school: {
      tenant_id: row.tenant_id,
      school_name: row.school_name,
      institution_type: row.institution_type,
      npsn: row.npsn ?? null,
      address: row.address ?? null,
      principal_name: row.principal_name ?? null,
      principal_nip: row.principal_nip ?? null,
      letterhead_logo_path: row.letterhead_logo_path ?? null,
      letterhead_logo_signed_url: signedLogoUrl,
    },
  };
}

export async function listCurriculumDocuments(
  context: VerifiedStaffContext,
  query: ListCurriculumDocumentsQueryInput
) {
  return withTenantContext(context.tenantId, async (tx) => {
    const baseConditions = [eq(curriculumDocuments.tenant_id, context.tenantId)];

    if (query.scope === "shared_library") {
      baseConditions.push(eq(curriculumDocuments.visibility, "SHARED_LIBRARY"));
    } else {
      baseConditions.push(eq(curriculumDocuments.author_id, context.userId));
    }

    if (query.doc_type) {
      baseConditions.push(eq(curriculumDocuments.doc_type, query.doc_type));
    }
    if (query.subject_id) {
      baseConditions.push(eq(curriculumDocuments.subject_id, query.subject_id));
    }
    if (query.grade_phase) {
      baseConditions.push(eq(curriculumDocuments.grade_phase, query.grade_phase));
    }
    if (query.parent_doc_id) {
      baseConditions.push(eq(curriculumDocuments.parent_doc_id, query.parent_doc_id));
    }
    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      baseConditions.push(ilike(curriculumDocuments.title, pattern));
    }

    const [countRow] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(curriculumDocuments)
      .where(and(...baseConditions));

    const pagedConditions = [...baseConditions];
    if (query.cursor) {
      const [cursorRow] = await tx
        .select({
          id: curriculumDocuments.id,
          updated_at: curriculumDocuments.updated_at,
        })
        .from(curriculumDocuments)
        .where(
          and(
            eq(curriculumDocuments.id, query.cursor),
            eq(curriculumDocuments.tenant_id, context.tenantId)
          )
        )
        .limit(1);

      if (cursorRow) {
        pagedConditions.push(
          or(
            lt(curriculumDocuments.updated_at, cursorRow.updated_at),
            and(
              eq(curriculumDocuments.updated_at, cursorRow.updated_at),
              lt(curriculumDocuments.id, cursorRow.id)
            )
          )!
        );
      }
    }

    const rows = await tx
      .select({
        id: curriculumDocuments.id,
        author_id: curriculumDocuments.author_id,
        author_name: authUsers.name,
        academic_year_id: curriculumDocuments.academic_year_id,
        academic_year_label: academicYears.label,
        subject_id: curriculumDocuments.subject_id,
        subject_name: subjects.name,
        subject_code: subjects.code,
        cp_reference_id: curriculumDocuments.cp_reference_id,
        parent_doc_id: curriculumDocuments.parent_doc_id,
        doc_type: curriculumDocuments.doc_type,
        title: curriculumDocuments.title,
        grade_phase: curriculumDocuments.grade_phase,
        effective_weeks: curriculumDocuments.effective_weeks,
        jp_per_week: curriculumDocuments.jp_per_week,
        total_jp: curriculumDocuments.total_jp,
        pedagogy_model: curriculumDocuments.pedagogy_model,
        graduate_dimensions: curriculumDocuments.graduate_dimensions,
        facility_context: curriculumDocuments.facility_context,
        is_ai_draft: curriculumDocuments.is_ai_draft,
        reviewed_by_teacher: curriculumDocuments.reviewed_by_teacher,
        visibility: curriculumDocuments.visibility,
        created_at: curriculumDocuments.created_at,
        updated_at: curriculumDocuments.updated_at,
      })
      .from(curriculumDocuments)
      .innerJoin(authUsers, eq(authUsers.id, curriculumDocuments.author_id))
      .innerJoin(academicYears, eq(academicYears.id, curriculumDocuments.academic_year_id))
      .innerJoin(subjects, eq(subjects.id, curriculumDocuments.subject_id))
      .where(and(...pagedConditions))
      .orderBy(desc(curriculumDocuments.updated_at), desc(curriculumDocuments.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (sliced[sliced.length - 1]?.id ?? null) : null;

    return {
      documents: sliced.map((row) => ({
        id: row.id,
        author_id: row.author_id,
        author_name: row.author_name,
        academic_year_id: row.academic_year_id,
        academic_year_label: row.academic_year_label,
        subject_id: row.subject_id,
        subject_name: row.subject_name,
        subject_code: row.subject_code,
        cp_reference_id: row.cp_reference_id,
        parent_doc_id: row.parent_doc_id,
        doc_type: row.doc_type,
        title: row.title,
        grade_phase: row.grade_phase,
        effective_weeks: row.effective_weeks,
        jp_per_week: row.jp_per_week,
        total_jp: row.total_jp,
        pedagogy_model: row.pedagogy_model,
        graduate_dimensions: row.graduate_dimensions,
        facility_context: row.facility_context,
        is_ai_draft: row.is_ai_draft,
        reviewed_by_teacher: row.reviewed_by_teacher,
        visibility: row.visibility,
        can_edit: row.author_id === context.userId,
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
      })),
      total: countRow?.total ?? 0,
      next_cursor: nextCursor,
    };
  });
}

export async function getCurriculumDocument(context: VerifiedStaffContext, docId: string) {
  assertUuidParam(docId, "id", "ID dokumen kurikulum");

  return withTenantContext(context.tenantId, async (tx) => {
    return fetchHydratedDocument(tx, context, docId);
  });
}

export async function createCurriculumDocument(
  context: VerifiedStaffContext,
  input: CreateCurriculumDocumentInput
) {
  const cleanTitle = sanitizePlainText(input.title);
  if (cleanTitle.length < 3) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Judul dokumen minimal 3 karakter.", 400, [
      { field: "title", issue: "Judul terlalu pendek" },
    ]);
  }

  const totalJp = calculateTotalJp(input.effective_weeks, input.jp_per_week);
  const sanitizedContent = sanitizeCurriculumContent(input.content_json, input.jp_per_week);
  const cleanPedagogy = sanitizePlainText(input.pedagogy_model) || "Pembelajaran Mendalam";
  const cleanFacility = sanitizePlainText(input.facility_context);
  const uniqueDimensions = Array.from(
    new Set(input.graduate_dimensions)
  ) as GraduateDimensionCode[];

  return withTenantContext(context.tenantId, async (tx) => {
    const subject = await resolveSubject(tx, context.tenantId, input.subject_id);
    const academicYear = await resolveAcademicYear(tx, context.tenantId, input.academic_year_id);

    if (input.cp_reference_id) {
      await resolveCpReferenceById(tx, input.cp_reference_id);
    }

    if (input.parent_doc_id) {
      await resolveParentDocument(tx, context, input.parent_doc_id, input.doc_type);
    }

    const docId = generateUuidV7();
    await tx.insert(curriculumDocuments).values({
      id: docId,
      tenant_id: context.tenantId,
      author_id: context.userId,
      academic_year_id: academicYear.id,
      subject_id: subject.id,
      cp_reference_id: input.cp_reference_id ?? null,
      parent_doc_id: input.parent_doc_id ?? null,
      doc_type: input.doc_type,
      title: cleanTitle,
      grade_phase: input.grade_phase,
      effective_weeks: input.effective_weeks,
      jp_per_week: input.jp_per_week,
      total_jp: totalJp,
      pedagogy_model: cleanPedagogy,
      graduate_dimensions: uniqueDimensions,
      facility_context: cleanFacility,
      content_json: sanitizedContent,
      is_ai_draft: false,
      reviewed_by_teacher: input.reviewed_by_teacher ?? true,
      visibility: input.visibility,
    });

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CURRICULUM_DOC_CREATED",
      targetEntity: "curriculum_documents",
      targetId: docId,
      metadata: {
        doc_type: input.doc_type,
        total_jp: totalJp,
        visibility: input.visibility,
      },
    });

    return fetchHydratedDocument(tx, context, docId);
  });
}

export async function updateCurriculumDocument(
  context: VerifiedStaffContext,
  docId: string,
  input: UpdateCurriculumDocumentInput
) {
  assertUuidParam(docId, "id", "ID dokumen kurikulum");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(curriculumDocuments)
      .where(
        and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Dokumen kurikulum tidak ditemukan.", 404);
    }

    assertDocumentWritable(existing, context);

    const nextDocType = input.doc_type ?? existing.doc_type;
    const nextEffectiveWeeks = input.effective_weeks ?? existing.effective_weeks;
    const nextJpPerWeek = input.jp_per_week ?? existing.jp_per_week;
    const nextTotalJp = calculateTotalJp(nextEffectiveWeeks, nextJpPerWeek);

    if (input.subject_id) {
      await resolveSubject(tx, context.tenantId, input.subject_id);
    }
    if (input.academic_year_id) {
      await resolveAcademicYear(tx, context.tenantId, input.academic_year_id);
    }
    if (input.cp_reference_id) {
      await resolveCpReferenceById(tx, input.cp_reference_id);
    }

    const nextParentId =
      input.parent_doc_id !== undefined ? input.parent_doc_id : existing.parent_doc_id;
    if (nextParentId) {
      await resolveParentDocument(tx, context, nextParentId, nextDocType, docId);
    }

    const patch: Partial<typeof curriculumDocuments.$inferInsert> = {
      effective_weeks: nextEffectiveWeeks,
      jp_per_week: nextJpPerWeek,
      total_jp: nextTotalJp,
      updated_at: new Date(),
    };

    if (input.academic_year_id !== undefined) patch.academic_year_id = input.academic_year_id;
    if (input.subject_id !== undefined) patch.subject_id = input.subject_id;
    if (input.cp_reference_id !== undefined) patch.cp_reference_id = input.cp_reference_id;
    if (input.parent_doc_id !== undefined) patch.parent_doc_id = input.parent_doc_id;
    if (input.doc_type !== undefined) patch.doc_type = input.doc_type;
    if (input.grade_phase !== undefined) patch.grade_phase = input.grade_phase;
    if (input.reviewed_by_teacher !== undefined) {
      patch.reviewed_by_teacher = input.reviewed_by_teacher;
    }
    if (input.visibility !== undefined) patch.visibility = input.visibility;

    if (input.title !== undefined) {
      const cleanTitle = sanitizePlainText(input.title);
      if (cleanTitle.length < 3) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Judul dokumen minimal 3 karakter.",
          400,
          [{ field: "title", issue: "Judul terlalu pendek" }]
        );
      }
      patch.title = cleanTitle;
    }

    if (input.pedagogy_model !== undefined) {
      patch.pedagogy_model = sanitizePlainText(input.pedagogy_model) || existing.pedagogy_model;
    }
    if (input.facility_context !== undefined) {
      patch.facility_context = sanitizePlainText(input.facility_context);
    }
    if (input.graduate_dimensions !== undefined) {
      patch.graduate_dimensions = Array.from(
        new Set(input.graduate_dimensions)
      ) as GraduateDimensionCode[];
    }

    const baseContent = input.content_json ?? existing.content_json;
    patch.content_json = sanitizeCurriculumContent(baseContent, nextJpPerWeek);

    await tx
      .update(curriculumDocuments)
      .set(patch)
      .where(
        and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
      );

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CURRICULUM_DOC_UPDATED",
      targetEntity: "curriculum_documents",
      targetId: docId,
      metadata: {
        doc_type: nextDocType,
        total_jp: nextTotalJp,
        visibility: input.visibility ?? existing.visibility,
        reviewed_by_teacher: input.reviewed_by_teacher ?? existing.reviewed_by_teacher,
      },
    });

    return fetchHydratedDocument(tx, context, docId);
  });
}

export async function deleteCurriculumDocument(context: VerifiedStaffContext, docId: string) {
  assertUuidParam(docId, "id", "ID dokumen kurikulum");

  return withTenantContext(context.tenantId, async (tx) => {
    const [existing] = await tx
      .select({
        id: curriculumDocuments.id,
        author_id: curriculumDocuments.author_id,
      })
      .from(curriculumDocuments)
      .where(
        and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!existing) {
      throw new IdentityTenantError("NOT_FOUND", "Dokumen kurikulum tidak ditemukan.", 404);
    }

    assertDocumentWritable(existing, context);

    await tx
      .delete(curriculumDocuments)
      .where(
        and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
      );

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CURRICULUM_DOC_DELETED",
      targetEntity: "curriculum_documents",
      targetId: docId,
    });

    return { deleted_id: docId };
  });
}

export async function generateCurriculumDocumentWithAi(
  context: VerifiedStaffContext,
  input: GenerateCurriculumDocumentRequestInput,
  idempotencyKey?: string | null,
  options?: { adapter?: AiProviderAdapter; timeoutMs?: number }
) {
  const preContext = await withTenantContext(context.tenantId, async (tx) => {
    const subject = await resolveSubject(tx, context.tenantId, input.subject_id);
    const academicYear = await resolveAcademicYear(tx, context.tenantId, input.academic_year_id);

    let cpReferenceId: string | null = input.cp_reference_id ?? null;
    let resolvedCpText = input.cp_text?.trim() ?? "";

    if (cpReferenceId) {
      const cp = await resolveCpReferenceById(tx, cpReferenceId);
      if (!resolvedCpText) {
        resolvedCpText = cp.cp_text;
      }
    } else if (!resolvedCpText) {
      const [matchedCp] = await tx
        .select({
          id: curriculumCpReferences.id,
          cp_text: curriculumCpReferences.cp_text,
        })
        .from(curriculumCpReferences)
        .where(
          and(
            eq(curriculumCpReferences.phase, input.grade_phase as CurriculumPhase),
            ilike(curriculumCpReferences.subject_name, `%${escapeLikePattern(subject.name)}%`)
          )
        )
        .limit(1);

      if (matchedCp) {
        cpReferenceId = matchedCp.id;
        resolvedCpText = matchedCp.cp_text;
      }
    }

    if (!resolvedCpText) {
      resolvedCpText = `Capaian Pembelajaran Fase ${input.grade_phase} mata pelajaran ${subject.name} pada topik ${input.topic}.`;
    }

    let parentSummary: string | undefined;
    if (input.parent_doc_id) {
      const parent = await resolveParentDocument(tx, context, input.parent_doc_id, input.doc_type);
      parentSummary = `${parent.doc_type}: ${parent.title}${parent.topic ? ` (Topik: ${parent.topic})` : ""}`;
    }

    return {
      subject,
      academicYear,
      cpReferenceId,
      resolvedCpText,
      parentSummary,
    };
  });

  const newDocId = generateUuidV7();
  const uniqueDimensions = Array.from(
    new Set(input.graduate_dimensions)
  ) as GraduateDimensionCode[];

  const aiResult = await generateCurriculumDocWithAi({
    tenantId: context.tenantId,
    userId: context.userId,
    referenceId: newDocId,
    idempotencyKey: idempotencyKey ?? null,
    adapter: options?.adapter ?? testCurriculumAiAdapterOverride ?? undefined,
    timeoutMs: options?.timeoutMs,
    input: {
      doc_type: input.doc_type,
      subject_name: preContext.subject.name,
      phase: input.grade_phase,
      cp_text: preContext.resolvedCpText,
      topic: input.topic,
      effective_weeks: input.effective_weeks,
      jp_per_week: input.jp_per_week,
      pedagogy_model: input.pedagogy_model,
      facility_context: input.facility_context || undefined,
      graduate_dimensions: uniqueDimensions,
      ...(input.grade_level ? { grade_level: input.grade_level } : {}),
      academic_year_label: preContext.academicYear.label,
      ...(preContext.parentSummary ? { parent_doc_summary: preContext.parentSummary } : {}),
    },
  });

  if (aiResult.deduplicated || !aiResult.contentJson) {
    return {
      deduplicated: true,
      ledger_id: aiResult.ledgerId,
      remaining_ai_units: aiResult.remainingAiUnits,
      ai_units_consumed: 0,
      pii_scrubbed_count: aiResult.piiScrubbedCount,
      detected_pii_types: aiResult.detectedPiiTypes,
      document: null,
    };
  }

  try {
    const deterministicTotalJp = calculateTotalJp(input.effective_weeks, input.jp_per_week);
    const rawTitle = input.title?.trim() || aiResult.title || `${input.doc_type} - ${input.topic}`;
    const cleanTitle =
      sanitizePlainText(rawTitle).slice(0, 200) || `${input.doc_type} ${input.topic}`;
    const cleanPedagogy = sanitizePlainText(input.pedagogy_model) || "Pembelajaran Mendalam";
    const cleanFacility = sanitizePlainText(input.facility_context);
    const sanitizedContent = sanitizeCurriculumContent(aiResult.contentJson, input.jp_per_week);

    const hydrated = await withTenantContext(context.tenantId, async (tx) => {
      await tx.insert(curriculumDocuments).values({
        id: newDocId,
        tenant_id: context.tenantId,
        author_id: context.userId,
        academic_year_id: preContext.academicYear.id,
        subject_id: preContext.subject.id,
        cp_reference_id: preContext.cpReferenceId,
        parent_doc_id: input.parent_doc_id ?? null,
        doc_type: input.doc_type,
        title: cleanTitle,
        grade_phase: input.grade_phase,
        effective_weeks: input.effective_weeks,
        jp_per_week: input.jp_per_week,
        total_jp: deterministicTotalJp,
        pedagogy_model: cleanPedagogy,
        graduate_dimensions: uniqueDimensions,
        facility_context: cleanFacility,
        content_json: sanitizedContent,
        is_ai_draft: true,
        reviewed_by_teacher: false,
        visibility: input.visibility,
      });

      await recordAuditLog(tx, {
        tenantId: context.tenantId,
        actorUserId: context.userId,
        action: "CURRICULUM_DOC_AI_GENERATED",
        targetEntity: "curriculum_documents",
        targetId: newDocId,
        metadata: {
          doc_type: input.doc_type,
          total_jp: deterministicTotalJp,
          ledger_id: aiResult.ledgerId,
          ai_units_consumed: 1,
        },
      });

      return fetchHydratedDocument(tx, context, newDocId);
    });

    return {
      deduplicated: false,
      ledger_id: aiResult.ledgerId,
      remaining_ai_units: aiResult.remainingAiUnits,
      ai_units_consumed: 1,
      pii_scrubbed_count: aiResult.piiScrubbedCount,
      detected_pii_types: aiResult.detectedPiiTypes,
      document: hydrated.document,
      school: hydrated.school,
    };
  } catch (error) {
    await refundAiQuota({
      tenantId: context.tenantId,
      userId: context.userId,
      reservationLedgerId: aiResult.ledgerId,
    }).catch((refundError) => {
      logger.warn({
        module: "curriculum-admin",
        event: "ai_quota_refund_failed",
        tenant_id: context.tenantId,
        metadata: {
          doc_id: newDocId,
          ledger_id: aiResult.ledgerId,
        },
        error: refundError,
      });
    });
    throw error;
  }
}

export async function cloneSharedCurriculumDocument(context: VerifiedStaffContext, docId: string) {
  assertUuidParam(docId, "id", "ID dokumen kurikulum");

  return withTenantContext(context.tenantId, async (tx) => {
    const [source] = await tx
      .select()
      .from(curriculumDocuments)
      .where(
        and(eq(curriculumDocuments.id, docId), eq(curriculumDocuments.tenant_id, context.tenantId))
      )
      .limit(1);

    if (!source) {
      throw new IdentityTenantError("NOT_FOUND", "Dokumen kurikulum tidak ditemukan.", 404);
    }

    if (source.visibility !== "SHARED_LIBRARY" && source.author_id !== context.userId) {
      throw new IdentityTenantError(
        "FORBIDDEN_ROLE",
        "Dokumen pribadi milik guru lain tidak dapat disalin.",
        403
      );
    }

    let safeParentDocId: string | null = null;
    if (source.parent_doc_id) {
      const [parentRow] = await tx
        .select({
          id: curriculumDocuments.id,
          author_id: curriculumDocuments.author_id,
          visibility: curriculumDocuments.visibility,
        })
        .from(curriculumDocuments)
        .where(
          and(
            eq(curriculumDocuments.id, source.parent_doc_id),
            eq(curriculumDocuments.tenant_id, context.tenantId)
          )
        )
        .limit(1);

      if (
        parentRow &&
        (parentRow.visibility === "SHARED_LIBRARY" || parentRow.author_id === context.userId)
      ) {
        safeParentDocId = parentRow.id;
      }
    }

    const clonedId = generateUuidV7();
    const clonedTitle = `${source.title} (Salinan)`.slice(0, 200);
    const totalJp = calculateTotalJp(source.effective_weeks, source.jp_per_week);
    const clonedContent = sanitizeCurriculumContent(
      structuredClone(source.content_json),
      source.jp_per_week
    );

    await tx.insert(curriculumDocuments).values({
      id: clonedId,
      tenant_id: context.tenantId,
      author_id: context.userId,
      academic_year_id: source.academic_year_id,
      subject_id: source.subject_id,
      cp_reference_id: source.cp_reference_id,
      parent_doc_id: safeParentDocId,
      doc_type: source.doc_type,
      title: clonedTitle,
      grade_phase: source.grade_phase,
      effective_weeks: source.effective_weeks,
      jp_per_week: source.jp_per_week,
      total_jp: totalJp,
      pedagogy_model: source.pedagogy_model,
      graduate_dimensions: [...source.graduate_dimensions],
      facility_context: source.facility_context,
      content_json: clonedContent,
      is_ai_draft: source.is_ai_draft,
      reviewed_by_teacher: false,
      visibility: "PRIVATE",
    });

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CURRICULUM_DOC_CLONED",
      targetEntity: "curriculum_documents",
      targetId: clonedId,
      metadata: {
        source_doc_id: source.id,
        doc_type: source.doc_type,
      },
    });

    return fetchHydratedDocument(tx, context, clonedId);
  });
}
