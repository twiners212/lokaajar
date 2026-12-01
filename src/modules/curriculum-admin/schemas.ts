import { z } from "zod";
import {
  CURRICULUM_DOC_TYPES,
  CURRICULUM_INSTRUMENT_KINDS,
  CURRICULUM_PHASES,
  GRADUATE_DIMENSION_CODES,
  VISIBILITY_SCOPES,
  type CurriculumContentJson,
  type CurriculumDocType,
  type CurriculumPhase,
  type GraduateDimensionCode,
  type InstitutionType,
  type VisibilityScope,
} from "../../db/schema/types";
import { MAX_JP_PER_WEEK, MAX_EFFECTIVE_WEEKS } from "./jp-calculator";

export const curriculumScopeSchema = z.enum(["mine", "shared_library"]);
export type CurriculumListScope = z.infer<typeof curriculumScopeSchema>;

export const listCurriculumDocumentsQuerySchema = z
  .object({
    scope: curriculumScopeSchema.default("mine"),
    doc_type: z.enum(CURRICULUM_DOC_TYPES).optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    grade_phase: z.enum(CURRICULUM_PHASES).optional(),
    parent_doc_id: z.string().uuid("ID dokumen induk tidak valid.").optional(),
    q: z.string().trim().min(1).max(160).optional(),
    cursor: z.string().uuid("Cursor paginasi tidak valid.").optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type ListCurriculumDocumentsQueryInput = z.infer<typeof listCurriculumDocumentsQuerySchema>;

export const curriculumLkpdActivitySchema = z
  .object({
    nomor: z.number().int().min(1).max(50),
    judul: z.string().trim().min(1).max(200),
    instruksi: z.string().max(6000),
    hasil_yang_diharapkan: z.string().max(4000).default(""),
  })
  .strict();

export const curriculumRubrikCriterionSchema = z
  .object({
    aspek: z.string().trim().min(1).max(200),
    indikator_mahir: z.string().max(2000).default(""),
    indikator_cakap: z.string().max(2000).default(""),
    indikator_berkembang: z.string().max(2000).default(""),
    bobot_persen: z.number().int().min(0).max(100),
  })
  .strict();

export const curriculumInstrumentItemSchema = z
  .object({
    nomor: z.number().int().min(1).max(100),
    jenis: z.enum(CURRICULUM_INSTRUMENT_KINDS),
    pertanyaan: z.string().max(4000),
    kunci_atau_panduan: z.string().max(4000).default(""),
  })
  .strict();

export const curriculumProtaPromesEntrySchema = z
  .object({
    materi_pokok: z.string().trim().min(1).max(300),
    alokasi_minggu: z.number().int().min(1).max(MAX_EFFECTIVE_WEEKS),
    alokasi_jp: z
      .number()
      .int()
      .min(1)
      .max(MAX_EFFECTIVE_WEEKS * MAX_JP_PER_WEEK)
      .optional(),
    bulan_atau_pekan: z.string().trim().max(120).optional(),
    keterangan: z.string().trim().max(500).optional(),
  })
  .strict();

export const curriculumAtpEntrySchema = z
  .object({
    kode_tp: z.string().trim().min(1).max(40),
    tujuan_pembelajaran: z.string().trim().min(1).max(2000),
    materi_pokok: z.string().trim().min(1).max(300),
    estimasi_jp: z.number().int().min(1).max(1000),
    profil_lulusan_terkait: z.array(z.enum(GRADUATE_DIMENSION_CODES)).max(8).default([]),
  })
  .strict();

export const curriculumContentJsonSchema = z
  .object({
    topic: z.string().trim().max(200).optional(),
    grade_level: z.string().trim().max(32).optional(),
    cp_summary: z.string().max(6000).optional(),
    learning_objectives: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    rpm_modul_ajar: z
      .object({
        identifikasi: z.string().max(8000).default(""),
        desain_pembelajaran: z.string().max(8000).default(""),
        pengalaman_belajar: z
          .object({
            memahami: z.string().max(8000).default(""),
            mengaplikasi: z.string().max(8000).default(""),
            merefleksi: z.string().max(8000).default(""),
          })
          .strict(),
        asesmen: z.string().max(8000).default(""),
      })
      .strict(),
    lkpd: z
      .object({
        judul: z.string().trim().max(200).default(""),
        petunjuk_belajar: z.string().max(6000).default(""),
        aktivitas: z.array(curriculumLkpdActivitySchema).max(20).default([]),
      })
      .strict(),
    rubrik: z
      .object({
        skala_penilaian: z.string().trim().max(500).default("Skala 1-4 (Berkembang - Mahir)"),
        kriteria: z.array(curriculumRubrikCriterionSchema).max(20).default([]),
      })
      .strict(),
    instrumen: z
      .object({
        ringkasan: z.string().max(4000).default(""),
        daftar_pertanyaan: z.array(curriculumInstrumentItemSchema).max(30).default([]),
      })
      .strict(),
    refleksi: z
      .object({
        refleksi_guru: z.array(z.string().max(1500)).max(15).default([]),
        refleksi_peserta_didik: z.array(z.string().max(1500)).max(15).default([]),
        rencana_tindak_lanjut: z.string().max(4000).default(""),
      })
      .strict(),
    prota_promes: z
      .object({
        semester: z.enum(["1", "2", "TAHUNAN"]),
        entries: z.array(curriculumProtaPromesEntrySchema).max(52),
      })
      .strict()
      .optional(),
    atp: z
      .object({
        alur_tujuan: z.array(curriculumAtpEntrySchema).max(50),
      })
      .strict()
      .optional(),
  })
  .strict();

export type CurriculumContentJsonInput = z.infer<typeof curriculumContentJsonSchema>;

export const createCurriculumDocumentSchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    cp_reference_id: z.string().uuid("ID referensi CP tidak valid.").nullable().optional(),
    parent_doc_id: z.string().uuid("ID dokumen induk tidak valid.").nullable().optional(),
    doc_type: z.enum(CURRICULUM_DOC_TYPES),
    title: z
      .string()
      .trim()
      .min(3, "Judul dokumen minimal 3 karakter.")
      .max(200, "Judul dokumen maksimal 200 karakter."),
    grade_phase: z.enum(CURRICULUM_PHASES),
    effective_weeks: z.number().int().min(1).max(MAX_EFFECTIVE_WEEKS),
    jp_per_week: z.number().int().min(1).max(MAX_JP_PER_WEEK),
    pedagogy_model: z.string().trim().min(1, "Praktik pedagogis wajib diisi.").max(120),
    graduate_dimensions: z
      .array(z.enum(GRADUATE_DIMENSION_CODES))
      .min(1, "Pilih minimal 1 Dimensi Profil Lulusan.")
      .max(8),
    facility_context: z.string().trim().max(500).default(""),
    content_json: curriculumContentJsonSchema,
    visibility: z.enum(VISIBILITY_SCOPES).default("PRIVATE"),
    reviewed_by_teacher: z.boolean().optional(),
  })
  .strict();

export type CreateCurriculumDocumentInput = z.infer<typeof createCurriculumDocumentSchema>;

export const updateCurriculumDocumentSchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid.").optional(),
    cp_reference_id: z.string().uuid("ID referensi CP tidak valid.").nullable().optional(),
    parent_doc_id: z.string().uuid("ID dokumen induk tidak valid.").nullable().optional(),
    doc_type: z.enum(CURRICULUM_DOC_TYPES).optional(),
    title: z
      .string()
      .trim()
      .min(3, "Judul dokumen minimal 3 karakter.")
      .max(200, "Judul dokumen maksimal 200 karakter.")
      .optional(),
    grade_phase: z.enum(CURRICULUM_PHASES).optional(),
    effective_weeks: z.number().int().min(1).max(MAX_EFFECTIVE_WEEKS).optional(),
    jp_per_week: z.number().int().min(1).max(MAX_JP_PER_WEEK).optional(),
    pedagogy_model: z.string().trim().min(1).max(120).optional(),
    graduate_dimensions: z.array(z.enum(GRADUATE_DIMENSION_CODES)).min(1).max(8).optional(),
    facility_context: z.string().trim().max(500).optional(),
    content_json: curriculumContentJsonSchema.optional(),
    reviewed_by_teacher: z.boolean().optional(),
    visibility: z.enum(VISIBILITY_SCOPES).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Minimal satu field dokumen kurikulum wajib diisi untuk diperbarui.",
  });

export type UpdateCurriculumDocumentInput = z.infer<typeof updateCurriculumDocumentSchema>;

export const generateCurriculumDocumentRequestSchema = z
  .object({
    academic_year_id: z.string().uuid("ID tahun ajaran tidak valid.").optional(),
    subject_id: z.string().uuid("ID mata pelajaran tidak valid."),
    cp_reference_id: z.string().uuid("ID referensi CP tidak valid.").nullable().optional(),
    parent_doc_id: z.string().uuid("ID dokumen induk tidak valid.").nullable().optional(),
    doc_type: z.enum(CURRICULUM_DOC_TYPES),
    title: z.string().trim().min(3).max(200).optional(),
    grade_phase: z.enum(CURRICULUM_PHASES),
    grade_level: z.string().trim().min(1).max(32).optional(),
    topic: z.string().trim().min(1, "Topik materi wajib diisi.").max(200),
    cp_text: z.string().trim().min(1).max(4000).optional(),
    effective_weeks: z.number().int().min(1).max(MAX_EFFECTIVE_WEEKS),
    jp_per_week: z.number().int().min(1).max(20),
    pedagogy_model: z.string().trim().min(1).max(120).default("Pembelajaran Mendalam (Inkuiri)"),
    graduate_dimensions: z
      .array(z.enum(GRADUATE_DIMENSION_CODES))
      .min(1, "Pilih minimal 1 Dimensi Profil Lulusan.")
      .max(8),
    facility_context: z.string().trim().max(500).default(""),
    visibility: z.enum(VISIBILITY_SCOPES).default("PRIVATE"),
  })
  .strict();

export type GenerateCurriculumDocumentRequestInput = z.infer<
  typeof generateCurriculumDocumentRequestSchema
>;

export interface CurriculumLinkedDocRefDto {
  id: string;
  doc_type: CurriculumDocType;
  title: string;
}

export interface CurriculumCpSummaryDto {
  id: string;
  regulation_code: string;
  education_level: string;
  phase: CurriculumPhase;
  subject_name: string;
  element_name: string;
  cp_text: string;
}

export interface CurriculumSchoolHeaderDto {
  tenant_id: string;
  school_name: string;
  institution_type: InstitutionType;
  npsn: string | null;
  address: string | null;
  principal_name: string | null;
  principal_nip: string | null;
  letterhead_logo_path: string | null;
  letterhead_logo_signed_url: string | null;
}

export interface CurriculumDocumentDto {
  id: string;
  tenant_id: string;
  author_id: string;
  author_name: string;
  author_nip: string | null;
  academic_year_id: string;
  academic_year_label: string;
  active_semester: 1 | 2;
  subject_id: string;
  subject_name: string;
  subject_code: string;
  cp_reference_id: string | null;
  cp_reference: CurriculumCpSummaryDto | null;
  parent_doc_id: string | null;
  parent_doc: CurriculumLinkedDocRefDto | null;
  child_docs: CurriculumLinkedDocRefDto[];
  doc_type: CurriculumDocType;
  title: string;
  grade_phase: CurriculumPhase;
  effective_weeks: number;
  jp_per_week: number;
  total_jp: number;
  pedagogy_model: string;
  graduate_dimensions: GraduateDimensionCode[];
  facility_context: string;
  content_json: CurriculumContentJson;
  is_ai_draft: boolean;
  reviewed_by_teacher: boolean;
  visibility: VisibilityScope;
  can_edit: boolean;
  created_at: string;
  updated_at: string;
}
