import { z } from "zod";
import {
  CURRICULUM_INSTRUMENT_KINDS,
  GRADUATE_DIMENSION_CODES,
  OFFICIAL_GRADUATE_DIMENSIONS,
  type CurriculumContentJson,
  type CurriculumDocType,
  type GraduateDimensionCode,
} from "../../db/schema/types";
import { calculateTotalJp } from "../curriculum-admin/jp-calculator";
import { curriculumDocAiInputSchema } from "./schemas";

const DOC_TYPE_LABELS: Record<CurriculumDocType, string> = {
  PROTA: "Program Tahunan (Prota)",
  PROMES: "Program Semester (Promes)",
  ATP: "Alur Tujuan Pembelajaran (ATP)",
  RPM: "Rencana Pembelajaran Mendalam (RPM)",
  MODUL_AJAR: "Modul Ajar",
  LKPD: "Lembar Kerja Peserta Didik (LKPD)",
};

export const curriculumDocGenInputSchema = curriculumDocAiInputSchema
  .extend({
    graduate_dimensions: z.array(z.enum(GRADUATE_DIMENSION_CODES)).min(1).max(8),
    grade_level: z.string().trim().min(1).max(32).optional(),
    academic_year_label: z.string().trim().min(1).max(32).optional(),
    parent_doc_summary: z.string().trim().max(1500).optional(),
  })
  .strict();

export type CurriculumDocGenInput = z.infer<typeof curriculumDocGenInputSchema>;

export const aiGeneratedCurriculumDocOutputSchema = z.object({
  title: z.string().trim().min(3).max(200),
  learning_objectives: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
  rpm_modul_ajar: z.object({
    identifikasi: z.string().trim().min(1).max(4000),
    desain_pembelajaran: z.string().trim().min(1).max(4000),
    pengalaman_belajar: z.object({
      memahami: z.string().trim().min(1).max(4000),
      mengaplikasi: z.string().trim().min(1).max(4000),
      merefleksi: z.string().trim().min(1).max(4000),
    }),
    asesmen: z.string().trim().min(1).max(4000),
  }),
  lkpd: z.object({
    judul: z.string().trim().min(1).max(200),
    petunjuk_belajar: z.string().trim().min(1).max(3000),
    aktivitas: z
      .array(
        z.object({
          nomor: z.number().int().min(1),
          judul: z.string().trim().min(1).max(200),
          instruksi: z.string().trim().min(1).max(3000),
          hasil_yang_diharapkan: z.string().trim().min(1).max(2000),
        })
      )
      .min(1)
      .max(10),
  }),
  rubrik: z.object({
    skala_penilaian: z.string().trim().min(1).max(500),
    kriteria: z
      .array(
        z.object({
          aspek: z.string().trim().min(1).max(200),
          indikator_mahir: z.string().trim().min(1).max(1000),
          indikator_cakap: z.string().trim().min(1).max(1000),
          indikator_berkembang: z.string().trim().min(1).max(1000),
          bobot_persen: z.number().int().min(1).max(100),
        })
      )
      .min(1)
      .max(10),
  }),
  instrumen: z.object({
    ringkasan: z.string().trim().min(1).max(2000),
    daftar_pertanyaan: z
      .array(
        z.object({
          nomor: z.number().int().min(1),
          jenis: z.enum(CURRICULUM_INSTRUMENT_KINDS),
          pertanyaan: z.string().trim().min(1).max(2000),
          kunci_atau_panduan: z.string().trim().min(1).max(2000),
        })
      )
      .min(1)
      .max(15),
  }),
  refleksi: z.object({
    refleksi_guru: z.array(z.string().trim().min(1).max(1000)).min(1).max(8),
    refleksi_peserta_didik: z.array(z.string().trim().min(1).max(1000)).min(1).max(8),
    rencana_tindak_lanjut: z.string().trim().min(1).max(2000),
  }),
  prota_promes: z
    .object({
      semester: z.enum(["1", "2", "TAHUNAN"]),
      entries: z
        .array(
          z.object({
            materi_pokok: z.string().trim().min(1).max(300),
            alokasi_minggu: z.number().int().min(1).max(52),
            alokasi_jp: z.number().int().min(1).max(1000),
            bulan_atau_pekan: z.string().trim().max(120).optional(),
            keterangan: z.string().trim().max(500).optional(),
          })
        )
        .min(1)
        .max(30),
    })
    .optional(),
  atp: z
    .object({
      alur_tujuan: z
        .array(
          z.object({
            kode_tp: z.string().trim().min(1).max(40),
            tujuan_pembelajaran: z.string().trim().min(1).max(1000),
            materi_pokok: z.string().trim().min(1).max(300),
            estimasi_jp: z.number().int().min(1).max(500),
            profil_lulusan_terkait: z.array(z.enum(GRADUATE_DIMENSION_CODES)).max(8),
          })
        )
        .min(1)
        .max(30),
    })
    .optional(),
});

export type AiGeneratedCurriculumDocOutput = z.infer<typeof aiGeneratedCurriculumDocOutputSchema>;

function formatDimensionLabels(codes: readonly GraduateDimensionCode[]): string[] {
  const byCode = new Map(OFFICIAL_GRADUATE_DIMENSIONS.map((d) => [d.code, d.label]));
  return codes.map((code) => byCode.get(code) ?? code);
}

/**
 * Builds system & user prompts for curriculum document generation using strictly
 * allowlisted and PII-scrubbed pedagogical inputs (`SEC-005`).
 */
export function buildCurriculumDocPrompts(input: CurriculumDocGenInput): {
  system: string;
  prompt: string;
} {
  const totalJp = calculateTotalJp(input.effective_weeks, input.jp_per_week);
  const dimensionLabels = formatDimensionLabels(input.graduate_dimensions);

  const system = [
    "Anda adalah pakar perancang perangkat ajar Kurikulum Nasional Indonesia sesuai Permendikdasmen No. 13 Tahun 2025.",
    "Susun perangkat ajar yang kontekstual, praktis, berbahasa Indonesia baku, dan selaras dengan kondisi fasilitas kelas.",
    "Jangan pernah menyertakan data pribadi atau identitas individu.",
    "Seluruh dokumen wajib mengisi 5 tab utama: rpm_modul_ajar (Identifikasi, Desain Pembelajaran, Pengalaman Belajar [Memahami, Mengaplikasi, Merefleksi], Asesmen), lkpd, rubrik, instrumen, dan refleksi.",
    "Jika jenis dokumen adalah PROTA atau PROMES, sertakan bagian prota_promes yang merinci distribusi materi dan alokasi minggu efektif.",
    "Jika jenis dokumen adalah ATP, sertakan bagian atp dengan urutan kode TP, tujuan pembelajaran, dan estimasi JP.",
  ].join("\n");

  const lines = [
    `Jenis Dokumen: ${DOC_TYPE_LABELS[input.doc_type]} (${input.doc_type})`,
    `Mata Pelajaran: ${input.subject_name}`,
    `Fase Kurikulum: Fase ${input.phase}`,
    ...(input.grade_level ? [`Kelas: ${input.grade_level}`] : []),
    ...(input.academic_year_label ? [`Tahun Ajaran: ${input.academic_year_label}`] : []),
    `Topik / Materi Pokok: ${input.topic}`,
    `Capaian Pembelajaran (CP): ${input.cp_text}`,
    `Alokasi Waktu Target: ${input.effective_weeks} minggu efektif × ${input.jp_per_week} JP/pekan = ${totalJp} JP`,
    `Praktik Pedagogis: ${input.pedagogy_model ?? "Pembelajaran Mendalam (Inkuiri)"}`,
    `Dimensi Profil Lulusan (8 Dimensi): ${dimensionLabels.join(", ")}`,
    ...(input.facility_context
      ? [`Profil Fasilitas Kelas: ${input.facility_context}`]
      : ["Profil Fasilitas Kelas: Kelas reguler standar"]),
    ...(input.parent_doc_summary
      ? [`Konteks Dokumen Induk Terhubung: ${input.parent_doc_summary}`]
      : []),
  ];

  return {
    system,
    prompt: lines.join("\n"),
  };
}

/**
 * Normalizes AI-generated curriculum output and applies deterministic JP calculations
 * so `total_jp` and Prota/Promes row allocations never depend on LLM arithmetic (`FR-006`).
 */
export function normalizeAiCurriculumContent(
  raw: AiGeneratedCurriculumDocOutput,
  input: CurriculumDocGenInput
): {
  title: string;
  totalJp: number;
  contentJson: CurriculumContentJson;
} {
  const totalJp = calculateTotalJp(input.effective_weeks, input.jp_per_week);

  const normalizedProtaPromes =
    input.doc_type === "PROTA" || input.doc_type === "PROMES"
      ? {
          semester:
            raw.prota_promes?.semester ??
            (input.doc_type === "PROTA" ? ("TAHUNAN" as const) : ("1" as const)),
          entries:
            raw.prota_promes && raw.prota_promes.entries.length > 0
              ? raw.prota_promes.entries.map((entry) => ({
                  materi_pokok: entry.materi_pokok,
                  alokasi_minggu: entry.alokasi_minggu,
                  alokasi_jp: calculateTotalJp(entry.alokasi_minggu, input.jp_per_week),
                  ...(entry.bulan_atau_pekan ? { bulan_atau_pekan: entry.bulan_atau_pekan } : {}),
                  ...(entry.keterangan ? { keterangan: entry.keterangan } : {}),
                }))
              : [
                  {
                    materi_pokok: input.topic,
                    alokasi_minggu: input.effective_weeks,
                    alokasi_jp: totalJp,
                    bulan_atau_pekan: `Minggu 1-${input.effective_weeks}`,
                  },
                ],
        }
      : raw.prota_promes
        ? {
            semester: raw.prota_promes.semester,
            entries: raw.prota_promes.entries.map((entry) => ({
              materi_pokok: entry.materi_pokok,
              alokasi_minggu: entry.alokasi_minggu,
              alokasi_jp: calculateTotalJp(entry.alokasi_minggu, input.jp_per_week),
              ...(entry.bulan_atau_pekan ? { bulan_atau_pekan: entry.bulan_atau_pekan } : {}),
              ...(entry.keterangan ? { keterangan: entry.keterangan } : {}),
            })),
          }
        : undefined;

  const normalizedAtp =
    input.doc_type === "ATP"
      ? {
          alur_tujuan:
            raw.atp && raw.atp.alur_tujuan.length > 0
              ? raw.atp.alur_tujuan
              : raw.learning_objectives.map((objective, idx) => ({
                  kode_tp: `TP-${input.phase}.${idx + 1}`,
                  tujuan_pembelajaran: objective,
                  materi_pokok: input.topic,
                  estimasi_jp: Math.max(
                    1,
                    Math.round(totalJp / Math.max(1, raw.learning_objectives.length))
                  ),
                  profil_lulusan_terkait: input.graduate_dimensions,
                })),
        }
      : raw.atp;

  const contentJson: CurriculumContentJson = {
    topic: input.topic,
    ...(input.grade_level ? { grade_level: input.grade_level } : {}),
    cp_summary: input.cp_text,
    learning_objectives: raw.learning_objectives,
    rpm_modul_ajar: raw.rpm_modul_ajar,
    lkpd: raw.lkpd,
    rubrik: raw.rubrik,
    instrumen: raw.instrumen,
    refleksi: raw.refleksi,
    ...(normalizedProtaPromes ? { prota_promes: normalizedProtaPromes } : {}),
    ...(normalizedAtp ? { atp: normalizedAtp } : {}),
  };

  return {
    title: raw.title.trim(),
    totalJp,
    contentJson,
  };
}
