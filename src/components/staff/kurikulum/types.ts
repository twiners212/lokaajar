import type {
  CurriculumContentJson,
  CurriculumDocType,
  CurriculumGraduateDimensionsJson,
  CurriculumPhase,
  EducationLevel,
  GraduateDimensionCode,
  InstitutionType,
  VisibilityScope,
} from "@/db/schema/types";
import { ApiClientError } from "../providers";

export interface SubjectOption {
  id: string;
  code: string;
  name: string;
  default_kktp: string;
}

export interface CpReferenceItem {
  id: string;
  regulation_code: string;
  education_level: EducationLevel;
  phase: CurriculumPhase;
  subject_name: string;
  element_name: string;
  cp_text: string;
  graduate_dimensions: CurriculumGraduateDimensionsJson;
  version: string;
}

export interface CpReferencesResponse {
  items: CpReferenceItem[];
}

export interface CurriculumLinkedDocRef {
  id: string;
  doc_type: CurriculumDocType;
  title: string;
}

export interface CurriculumCpSummary {
  id: string;
  regulation_code: string;
  education_level: string;
  phase: CurriculumPhase;
  subject_name: string;
  element_name: string;
  cp_text: string;
}

export interface CurriculumSchoolHeader {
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

export interface CurriculumDocumentSummary {
  id: string;
  author_id: string;
  author_name: string;
  academic_year_id: string;
  academic_year_label: string;
  subject_id: string;
  subject_name: string;
  subject_code: string;
  cp_reference_id: string | null;
  parent_doc_id: string | null;
  doc_type: CurriculumDocType;
  title: string;
  grade_phase: CurriculumPhase;
  effective_weeks: number;
  jp_per_week: number;
  total_jp: number;
  pedagogy_model: string;
  graduate_dimensions: GraduateDimensionCode[];
  facility_context: string;
  is_ai_draft: boolean;
  reviewed_by_teacher: boolean;
  visibility: VisibilityScope;
  can_edit: boolean;
  created_at: string;
  updated_at: string;
}

export interface CurriculumDocumentDetail extends CurriculumDocumentSummary {
  tenant_id: string;
  author_nip: string | null;
  active_semester: 1 | 2;
  cp_reference: CurriculumCpSummary | null;
  parent_doc: CurriculumLinkedDocRef | null;
  child_docs: CurriculumLinkedDocRef[];
  content_json: CurriculumContentJson;
}

export interface CurriculumDocumentListResponse {
  documents: CurriculumDocumentSummary[];
  total: number;
  next_cursor: string | null;
}

export interface CurriculumDocumentDetailResponse {
  document: CurriculumDocumentDetail;
  school: CurriculumSchoolHeader;
}

export interface GenerateCurriculumAiResponse {
  deduplicated: boolean;
  ledger_id: string;
  remaining_ai_units: number;
  ai_units_consumed: number;
  pii_scrubbed_count: number;
  detected_pii_types: string[];
  document: CurriculumDocumentDetail | null;
  school?: CurriculumSchoolHeader;
}

export const DOC_TYPE_LABELS: Record<CurriculumDocType, string> = {
  PROTA: "Prota (Program Tahunan)",
  PROMES: "Promes (Program Semester)",
  ATP: "ATP (Alur Tujuan Pembelajaran)",
  RPM: "RPM (Pembelajaran Mendalam)",
  MODUL_AJAR: "Modul Ajar",
  LKPD: "LKPD (Lembar Kerja Peserta Didik)",
};

export const DOC_TYPE_SHORT_LABELS: Record<CurriculumDocType, string> = {
  PROTA: "Prota",
  PROMES: "Promes",
  ATP: "ATP",
  RPM: "RPM",
  MODUL_AJAR: "Modul Ajar",
  LKPD: "LKPD",
};

export const PHASE_LABELS: Record<CurriculumPhase, string> = {
  A: "Fase A (SD Kelas 1–2)",
  B: "Fase B (SD Kelas 3–4)",
  C: "Fase C (SD Kelas 5–6)",
  D: "Fase D (SMP Kelas 7–9)",
  E: "Fase E (SMA/SMK Kelas 10)",
  F: "Fase F (SMA/SMK Kelas 11–12)",
};

export const DOC_HIERARCHY_RANK: Record<CurriculumDocType, number> = {
  PROTA: 1,
  PROMES: 2,
  ATP: 3,
  RPM: 4,
  MODUL_AJAR: 4,
  LKPD: 5,
};

export function isValidParentDocCandidate(
  parentDocType: CurriculumDocType,
  childDocType: CurriculumDocType
): boolean {
  return DOC_HIERARCHY_RANK[parentDocType] < DOC_HIERARCHY_RANK[childDocType];
}

export const PEDAGOGY_PRESETS = [
  "Pembelajaran Mendalam (Inkuiri)",
  "Pembelajaran Berbasis Proyek (PjBL)",
  "Pembelajaran Berbasis Masalah (PBL)",
  "Discovery Learning",
  "Pembelajaran Terdiferensiasi",
] as const;

export const FACILITY_PRESETS = [
  "Tanpa proyektor",
  "Tanpa laboratorium lengkap",
  "Koneksi internet terbatas",
  "Kelas besar (>36 siswa)",
] as const;

export const MANDATORY_AI_DRAFT_BANNER_TEXT =
  "Hasil AI adalah draf awal — wajib ditinjau dan disesuaikan oleh guru sebelum digunakan.";

/**
 * Strips simple HTML markup to safe plain text for textarea editing and modal previews.
 */
export function stripHtmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/li>\s*<li[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Builds an empty, schema-valid `CurriculumContentJson` structure for manual authoring.
 */
export function createEmptyCurriculumContent(
  docType: CurriculumDocType,
  topic = "",
  cpSummary = ""
): CurriculumContentJson {
  return {
    ...(topic.trim() ? { topic: topic.trim() } : {}),
    ...(cpSummary.trim() ? { cp_summary: cpSummary.trim() } : {}),
    rpm_modul_ajar: {
      identifikasi: "",
      desain_pembelajaran: "",
      pengalaman_belajar: {
        memahami: "",
        mengaplikasi: "",
        merefleksi: "",
      },
      asesmen: "",
    },
    lkpd: {
      judul: topic.trim() ? `LKPD: ${topic.trim()}` : "",
      petunjuk_belajar: "",
      aktivitas: [],
    },
    rubrik: {
      skala_penilaian: "Skala 1–4 (Berkembang - Mahir)",
      kriteria: [],
    },
    instrumen: {
      ringkasan: "",
      daftar_pertanyaan: [],
    },
    refleksi: {
      refleksi_guru: [],
      refleksi_peserta_didik: [],
      rencana_tindak_lanjut: "",
    },
    ...(docType === "PROTA" || docType === "PROMES"
      ? {
          prota_promes: {
            semester: docType === "PROTA" ? "TAHUNAN" : "1",
            entries: [
              {
                materi_pokok: topic.trim() || "Materi Pokok 1",
                alokasi_minggu: 2,
                alokasi_jp: 4,
                bulan_atau_pekan: "Pekan 1–2",
                keterangan: "",
              },
            ],
          },
        }
      : {}),
    ...(docType === "ATP"
      ? {
          atp: {
            alur_tujuan: [
              {
                kode_tp: "TP-1",
                tujuan_pembelajaran: topic.trim()
                  ? `Peserta didik mampu memahami dan menerapkan konsep ${topic.trim()}.`
                  : "Peserta didik mampu memahami konsep utama materi.",
                materi_pokok: topic.trim() || "Materi Pokok 1",
                estimasi_jp: 4,
                profil_lulusan_terkait: ["PENALARAN_KRITIS"],
              },
            ],
          },
        }
      : {}),
  };
}

export function formatIndonesianDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Triggers a browser file download from `/api/v1/curriculum/documents/:id/export?format=docx|pdf`.
 */
export async function downloadCurriculumDocumentExport(
  docId: string,
  format: "docx" | "pdf",
  fallbackTitle: string
): Promise<void> {
  const response = await fetch(`/api/v1/curriculum/documents/${docId}/export?format=${format}`, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    let message = `Gagal mengekspor dokumen ke format ${format.toUpperCase()}.`;
    let code = "EXPORT_FAILED";
    try {
      const errJson = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (errJson?.error?.message) message = errJson.error.message;
      if (errJson?.error?.code) code = errJson.error.code;
    } catch {
      // Response body was not JSON
    }
    throw new ApiClientError(code, message, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const matchUtf = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const matchPlain = disposition.match(/filename="?([^";]+)"?/i);
  const safeBase =
    fallbackTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "") || "dokumen-kurikulum";
  const resolvedName = matchUtf?.[1]
    ? decodeURIComponent(matchUtf[1])
    : (matchPlain?.[1] ?? `${safeBase}.${format}`);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = resolvedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
