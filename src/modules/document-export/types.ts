import {
  OFFICIAL_GRADUATE_DIMENSIONS,
  type CurriculumDocType,
  type CurriculumInstrumentKind,
  type GraduateDimensionCode,
} from "../../db/schema/types";
import { sanitizeMultilinePlainText, sanitizePlainText } from "../../lib/sanitize";
import { detectMagicBytesFileType } from "../../lib/storage";
import type { CurriculumDocumentDto, CurriculumSchoolHeaderDto } from "../curriculum-admin/schemas";

export const DOCUMENT_EXPORT_FORMATS = ["docx", "pdf"] as const;
export type DocumentExportFormat = (typeof DOCUMENT_EXPORT_FORMATS)[number];

export const DOCUMENT_EXPORT_MIME_TYPES: Record<DocumentExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

export const DOC_TYPE_LABELS: Record<CurriculumDocType, string> = {
  PROTA: "Program Tahunan (Prota)",
  PROMES: "Program Semester (Promes)",
  ATP: "Alur Tujuan Pembelajaran (ATP)",
  RPM: "Rencana Pembelajaran Mendalam (RPM)",
  MODUL_AJAR: "Modul Ajar",
  LKPD: "Lembar Kerja Peserta Didik (LKPD)",
};

export const INSTRUMENT_KIND_LABELS: Record<CurriculumInstrumentKind, string> = {
  FORMATIF: "Asesmen Formatif",
  SUMATIF: "Asesmen Sumatif",
  OBSERVASI: "Observasi",
};

const GRADUATE_DIMENSION_LABEL_MAP = new Map<GraduateDimensionCode, string>(
  OFFICIAL_GRADUATE_DIMENSIONS.map((dim) => [dim.code, dim.label])
);

export interface DocumentExportInput {
  document: CurriculumDocumentDto;
  school: CurriculumSchoolHeaderDto;
  logoBytes?: Uint8Array | null;
}

export interface DocumentExportOptions {
  orientation?: "portrait" | "landscape";
}

export interface ExportedDocumentFile {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  format: DocumentExportFormat;
}

export interface NormalizedSchoolHeader {
  name: string;
  institutionLabel: string;
  npsn: string | null;
  address: string | null;
  principalName: string;
  principalNip: string | null;
  logoBytes: Uint8Array | null;
  logoType: "png" | "jpg" | null;
}

export interface NormalizedProtaPromesRow {
  no: number;
  materiPokok: string;
  alokasiMinggu: number;
  alokasiJp: number;
  bulanAtauPekan: string;
  keterangan: string;
}

export interface NormalizedAtpRow {
  no: number;
  kodeTp: string;
  tujuanPembelajaran: string;
  materiPokok: string;
  estimasiJp: number;
  profilLulusan: string;
}

export interface NormalizedCurriculumExportData {
  docId: string;
  docType: CurriculumDocType;
  docTypeLabel: string;
  title: string;
  isLandscape: boolean;
  school: NormalizedSchoolHeader;
  identityRows: readonly [string, string][];
  graduateDimensions: string[];
  cpSection: {
    regulation: string;
    elementName: string;
    cpText: string;
  } | null;
  learningObjectives: string[];
  protaPromes: {
    semesterLabel: string;
    rows: NormalizedProtaPromesRow[];
    totalMinggu: number;
    totalJp: number;
  } | null;
  atpRows: NormalizedAtpRow[];
  tabs: {
    rpmModulAjar: {
      identifikasi: string;
      desainPembelajaran: string;
      memahami: string;
      mengaplikasi: string;
      merefleksi: string;
      asesmen: string;
    };
    lkpd: {
      judul: string;
      petunjukBelajar: string;
      aktivitas: Array<{
        nomor: number;
        judul: string;
        instruksi: string;
        hasilYangDiharapkan: string;
      }>;
    };
    rubrik: {
      skalaPenilaian: string;
      kriteria: Array<{
        aspek: string;
        indikatorMahir: string;
        indikatorCakap: string;
        indikatorBerkembang: string;
        bobotPersen: number;
      }>;
    };
    instrumen: {
      ringkasan: string;
      daftarPertanyaan: Array<{
        nomor: number;
        jenisLabel: string;
        pertanyaan: string;
        kunciAtauPanduan: string;
      }>;
    };
    refleksi: {
      refleksiGuru: string[];
      refleksiPesertaDidik: string[];
      rencanaTindakLanjut: string;
    };
  };
  signature: {
    principalTitle: string;
    principalName: string;
    principalNip: string | null;
    teacherTitle: string;
    teacherName: string;
    teacherNip: string | null;
  };
  reviewStatusNote: string;
}

/**
 * Strips all HTML tags, scripts, event handlers, and `javascript:` URIs for safe DOCX/PDF rendering (`SEC-004`).
 */
export function sanitizeExportText(raw: string | null | undefined, fallback = ""): string {
  if (!raw) {
    return fallback;
  }

  const structured = raw
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(p|div|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<\s*li\b[^>]*>/gi, "\n- ")
    .replace(/<\/\s*li\s*>/gi, "")
    .replace(/<\s*t[dh]\b[^>]*>/gi, " ")
    .replace(/<\/\s*t[dh]\s*>/gi, " | ");

  const cleaned = sanitizeMultilinePlainText(structured)
    .replace(/javascript\s*:/gi, "")
    .replace(/\bon\w+\s*=/gi, "")
    .replace(/\s+\|\s*\n/g, "\n")
    .replace(/\s+\|\s*$/gm, "")
    .trim();

  return cleaned || fallback;
}

export function sanitizeExportLine(raw: string | null | undefined, fallback = ""): string {
  if (!raw) {
    return fallback;
  }
  const cleaned = sanitizePlainText(raw)
    .replace(/javascript\s*:/gi, "")
    .replace(/\bon\w+\s*=/gi, "")
    .trim();
  return cleaned || fallback;
}

export function formatGraduateDimensionLabels(codes: readonly GraduateDimensionCode[]): string[] {
  return codes.map((code) => GRADUATE_DIMENSION_LABEL_MAP.get(code) ?? code);
}

function resolveLogoAttachment(bytes?: Uint8Array | null): {
  logoBytes: Uint8Array | null;
  logoType: "png" | "jpg" | null;
} {
  if (!bytes || bytes.byteLength === 0) {
    return { logoBytes: null, logoType: null };
  }
  const detected = detectMagicBytesFileType(bytes);
  if (detected === "png" || detected === "jpg") {
    return { logoBytes: bytes, logoType: detected };
  }
  return { logoBytes: null, logoType: null };
}

/**
 * Normalizes a curriculum document and its school letterhead metadata into a sanitized view model
 * shared across both DOCX and PDF exporters.
 */
export function normalizeCurriculumExportData(
  input: DocumentExportInput,
  options: DocumentExportOptions = {}
): NormalizedCurriculumExportData {
  const { document: doc, school } = input;
  const docTypeLabel = DOC_TYPE_LABELS[doc.doc_type] ?? doc.doc_type;
  const isLandscape =
    options.orientation !== undefined
      ? options.orientation === "landscape"
      : doc.doc_type === "PROTA" || doc.doc_type === "PROMES";

  const schoolName = sanitizeExportLine(school.school_name, "Satuan Pendidikan");
  const schoolAddress = sanitizeExportLine(school.address, "");
  const schoolNpsn = sanitizeExportLine(school.npsn, "");
  const principalName = sanitizeExportLine(school.principal_name, "__________________________");
  const principalNip = sanitizeExportLine(school.principal_nip, "");
  const teacherName = sanitizeExportLine(doc.author_name, "Guru Mata Pelajaran");
  const teacherNip = sanitizeExportLine(doc.author_nip, "");

  const { logoBytes, logoType } = resolveLogoAttachment(input.logoBytes);

  const gradeLevel = sanitizeExportLine(doc.content_json.grade_level, "");
  const faseKelasText = gradeLevel
    ? `Fase ${doc.grade_phase} (Kelas ${gradeLevel})`
    : `Fase ${doc.grade_phase}`;

  const topicText = sanitizeExportLine(doc.content_json.topic, "");
  const subjectText = `${sanitizeExportLine(doc.subject_name, "-")} (${sanitizeExportLine(doc.subject_code, "-")})`;
  const academicYearText = `${sanitizeExportLine(doc.academic_year_label, "-")} - Semester ${doc.active_semester}`;
  const jpText = `${doc.total_jp} JP (${doc.effective_weeks} pekan x ${doc.jp_per_week} JP/pekan)`;
  const facilityText = sanitizeExportLine(doc.facility_context, "Standar ruang kelas");

  const identityRows: [string, string][] = [
    ["Instansi", schoolName],
    ["Tahun Ajaran", academicYearText],
    ["Mata Pelajaran", subjectText],
    ["Fase / Kelas", faseKelasText],
    ...(topicText ? ([["Topik / Materi", topicText]] as [string, string][]) : []),
    ["Alokasi Waktu", jpText],
    ["Praktik Pedagogis", sanitizeExportLine(doc.pedagogy_model, "-")],
    ["Fasilitas Kelas", facilityText],
    ["Guru Penyusun", teacherNip ? `${teacherName} (NIP/ID: ${teacherNip})` : teacherName],
    [
      "Kepala Sekolah",
      principalNip && school.principal_name
        ? `${principalName} (NIP: ${principalNip})`
        : school.principal_name
          ? principalName
          : "-",
    ],
  ];

  const cpText = sanitizeExportText(doc.content_json.cp_summary ?? doc.cp_reference?.cp_text, "");
  const cpSection =
    doc.cp_reference || cpText
      ? {
          regulation: sanitizeExportLine(
            doc.cp_reference?.regulation_code,
            "PERMENDIKDASMEN_13_2025"
          ),
          elementName: sanitizeExportLine(doc.cp_reference?.element_name, "Capaian Pembelajaran"),
          cpText: cpText || "-",
        }
      : null;

  const learningObjectives = (doc.content_json.learning_objectives ?? [])
    .map((item) => sanitizeExportLine(item))
    .filter((item) => item.length > 0);

  const protaPromesRaw = doc.content_json.prota_promes;
  const protaPromes =
    protaPromesRaw && protaPromesRaw.entries.length > 0
      ? (() => {
          const rows: NormalizedProtaPromesRow[] = protaPromesRaw.entries.map((entry, idx) => ({
            no: idx + 1,
            materiPokok: sanitizeExportLine(entry.materi_pokok, "-"),
            alokasiMinggu: entry.alokasi_minggu,
            alokasiJp: entry.alokasi_jp,
            bulanAtauPekan: sanitizeExportLine(entry.bulan_atau_pekan, "-"),
            keterangan: sanitizeExportLine(entry.keterangan, "-"),
          }));
          const totalMinggu = rows.reduce((acc, row) => acc + row.alokasiMinggu, 0);
          const totalJp = rows.reduce((acc, row) => acc + row.alokasiJp, 0);
          const semesterLabel =
            protaPromesRaw.semester === "TAHUNAN"
              ? "Tahunan (Semester 1 & 2)"
              : `Semester ${protaPromesRaw.semester}`;
          return { semesterLabel, rows, totalMinggu, totalJp };
        })()
      : null;

  const atpRows: NormalizedAtpRow[] = (doc.content_json.atp?.alur_tujuan ?? []).map(
    (item, idx) => ({
      no: idx + 1,
      kodeTp: sanitizeExportLine(item.kode_tp, `TP-${idx + 1}`),
      tujuanPembelajaran: sanitizeExportText(item.tujuan_pembelajaran, "-"),
      materiPokok: sanitizeExportLine(item.materi_pokok, "-"),
      estimasiJp: item.estimasi_jp,
      profilLulusan:
        item.profil_lulusan_terkait.length > 0
          ? formatGraduateDimensionLabels(item.profil_lulusan_terkait).join(", ")
          : "-",
    })
  );

  const { rpm_modul_ajar, lkpd, rubrik, instrumen, refleksi } = doc.content_json;

  const reviewStatusNote = doc.is_ai_draft
    ? doc.reviewed_by_teacher
      ? "Draf AI (Telah ditinjau guru)"
      : "Draf AI - wajib ditinjau dan disesuaikan guru sebelum digunakan"
    : "Dokumen Kurikulum Resmi";

  return {
    docId: doc.id,
    docType: doc.doc_type,
    docTypeLabel,
    title: sanitizeExportLine(doc.title, docTypeLabel),
    isLandscape,
    school: {
      name: schoolName,
      institutionLabel:
        school.institution_type === "BIMBEL" ? "Lembaga Bimbingan Belajar" : "Satuan Pendidikan",
      npsn: schoolNpsn || null,
      address: schoolAddress || null,
      principalName,
      principalNip: principalNip || null,
      logoBytes,
      logoType,
    },
    identityRows,
    graduateDimensions: formatGraduateDimensionLabels(doc.graduate_dimensions),
    cpSection,
    learningObjectives,
    protaPromes,
    atpRows,
    tabs: {
      rpmModulAjar: {
        identifikasi: sanitizeExportText(rpm_modul_ajar.identifikasi, "-"),
        desainPembelajaran: sanitizeExportText(rpm_modul_ajar.desain_pembelajaran, "-"),
        memahami: sanitizeExportText(rpm_modul_ajar.pengalaman_belajar.memahami, "-"),
        mengaplikasi: sanitizeExportText(rpm_modul_ajar.pengalaman_belajar.mengaplikasi, "-"),
        merefleksi: sanitizeExportText(rpm_modul_ajar.pengalaman_belajar.merefleksi, "-"),
        asesmen: sanitizeExportText(rpm_modul_ajar.asesmen, "-"),
      },
      lkpd: {
        judul: sanitizeExportLine(lkpd.judul, "Lembar Kerja Peserta Didik"),
        petunjukBelajar: sanitizeExportText(lkpd.petunjuk_belajar, "-"),
        aktivitas: lkpd.aktivitas.map((act) => ({
          nomor: act.nomor,
          judul: sanitizeExportLine(act.judul, `Aktivitas ${act.nomor}`),
          instruksi: sanitizeExportText(act.instruksi, "-"),
          hasilYangDiharapkan: sanitizeExportText(act.hasil_yang_diharapkan, "-"),
        })),
      },
      rubrik: {
        skalaPenilaian: sanitizeExportLine(
          rubrik.skala_penilaian,
          "Skala 1-4 (Berkembang - Mahir)"
        ),
        kriteria: rubrik.kriteria.map((crit) => ({
          aspek: sanitizeExportLine(crit.aspek, "-"),
          indikatorMahir: sanitizeExportText(crit.indikator_mahir, "-"),
          indikatorCakap: sanitizeExportText(crit.indikator_cakap, "-"),
          indikatorBerkembang: sanitizeExportText(crit.indikator_berkembang, "-"),
          bobotPersen: crit.bobot_persen,
        })),
      },
      instrumen: {
        ringkasan: sanitizeExportText(instrumen.ringkasan, "-"),
        daftarPertanyaan: instrumen.daftar_pertanyaan.map((item) => ({
          nomor: item.nomor,
          jenisLabel: INSTRUMENT_KIND_LABELS[item.jenis] ?? item.jenis,
          pertanyaan: sanitizeExportText(item.pertanyaan, "-"),
          kunciAtauPanduan: sanitizeExportText(item.kunci_atau_panduan, "-"),
        })),
      },
      refleksi: {
        refleksiGuru: refleksi.refleksi_guru
          .map((item) => sanitizeExportText(item))
          .filter((item) => item.length > 0),
        refleksiPesertaDidik: refleksi.refleksi_peserta_didik
          .map((item) => sanitizeExportText(item))
          .filter((item) => item.length > 0),
        rencanaTindakLanjut: sanitizeExportText(refleksi.rencana_tindak_lanjut, "-"),
      },
    },
    signature: {
      principalTitle: "Kepala Sekolah",
      principalName,
      principalNip: principalNip || null,
      teacherTitle: "Guru Mata Pelajaran",
      teacherName,
      teacherNip: teacherNip || null,
    },
    reviewStatusNote,
  };
}

export function buildSafeExportFilename(
  doc: Pick<CurriculumDocumentDto, "doc_type" | "title">,
  format: DocumentExportFormat
): string {
  const cleanType = doc.doc_type.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const cleanTitle = sanitizePlainText(doc.title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  const slug = cleanTitle ? `${cleanType}-${cleanTitle}` : cleanType;
  return `${slug}.${format}`;
}
