import mammoth from "mammoth";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildSafeExportFilename,
  exportCurriculumToDocx,
  exportCurriculumToPdf,
  loadTenantLetterheadLogoBytes,
  normalizeCurriculumExportData,
  PDF_MARGIN_20MM_PT,
  resetDocumentLogoLoaderForTests,
  setDocumentLogoLoaderForTests,
  type DocumentExportInput,
} from "@/modules/document-export";

const VALID_1X1_PNG_BYTES = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
);

function buildSampleExportInput(
  overrides: Partial<DocumentExportInput["document"]> = {},
  schoolOverrides: Partial<DocumentExportInput["school"]> = {},
  logoBytes: Uint8Array | null = null
): DocumentExportInput {
  return {
    document: {
      id: "01937c8a-0000-7000-8000-000000000010",
      tenant_id: "01937c8a-0000-7000-8000-000000000001",
      author_id: "01937c8a-0000-7000-8000-000000000002",
      author_name: "Budi Santoso, S.Pd.",
      author_nip: "198501012010011001",
      academic_year_id: "01937c8a-0000-7000-8000-000000000003",
      academic_year_label: "2026/2027",
      active_semester: 1,
      subject_id: "01937c8a-0000-7000-8000-000000000004",
      subject_name: "Matematika",
      subject_code: "MAT",
      cp_reference_id: "01937c8a-0000-7000-8000-000000000005",
      cp_reference: {
        id: "01937c8a-0000-7000-8000-000000000005",
        regulation_code: "PERMENDIKDASMEN_13_2025",
        education_level: "SMP",
        phase: "D",
        subject_name: "Matematika",
        element_name: "Aljabar",
        cp_text:
          "Peserta didik dapat menyelesaikan persamaan dan pertidaksamaan linier satu variabel.",
      },
      parent_doc_id: null,
      parent_doc: null,
      child_docs: [],
      doc_type: "RPM",
      title: "RPM Persamaan Linear Satu Variabel",
      grade_phase: "D",
      effective_weeks: 4,
      jp_per_week: 3,
      total_jp: 12,
      pedagogy_model: "Pembelajaran Mendalam (Inkuiri)",
      graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI", "KEMANDIRIAN"],
      facility_context: "Kelas reguler tanpa proyektor",
      content_json: {
        topic: "Persamaan Linear Satu Variabel",
        grade_level: "VIII",
        cp_summary:
          "<p>Peserta didik mampu memodelkan masalah kontekstual ke dalam persamaan linier.</p>",
        learning_objectives: [
          "Mengidentifikasi bentuk persamaan linier satu variabel.",
          "Menyelesaikan masalah kontekstual persamaan linier.",
        ],
        rpm_modul_ajar: {
          identifikasi:
            "<p>Kesiapan awal peserta didik bervariasi pada operasi bilangan bulat.</p>",
          desain_pembelajaran: "<p>Diskusi kelompok kecil menggunakan kartu masalah cetak.</p>",
          pengalaman_belajar: {
            memahami: "<p>Mengamati timbangan sederhana sebagai analogi kesetaraan.</p>",
            mengaplikasi: "<p>Menyelesaikan soal kontekstual pada LKPD terstruktur.</p>",
            merefleksi: "<p>Menuliskan simpulan strategi penyelesaian masalah.</p>",
          },
          asesmen: "<p>Asesmen formatif melalui rubrik presentasi dan 2 soal uraian.</p>",
        },
        lkpd: {
          judul: "LKPD Eksplorasi Kesetaraan",
          petunjuk_belajar: "<p>Kerjakan secara berkelompok sesuai langkah kerja.</p>",
          aktivitas: [
            {
              nomor: 1,
              judul: "Analisis Masalah Timbangan",
              instruksi: "<p>Tuliskan model matematika dari ilustrasi timbangan.</p>",
              hasil_yang_diharapkan: "Model persamaan 2x + 3 = 11 terbentuk benar.",
            },
          ],
        },
        rubrik: {
          skala_penilaian: "Skala 1-4 (Berkembang - Mahir)",
          kriteria: [
            {
              aspek: "Pemodelan Matematis",
              indikator_mahir: "Model sangat tepat dan langkah sistematis.",
              indikator_cakap: "Model tepat dengan sedikit kekeliruan penulisan.",
              indikator_berkembang: "Masih membutuhkan bimbingan menentukan variabel.",
              bobot_persen: 100,
            },
          ],
        },
        instrumen: {
          ringkasan: "<p>Instrumen evaluasi formatif akhir pertemuan.</p>",
          daftar_pertanyaan: [
            {
              nomor: 1,
              jenis: "FORMATIF",
              pertanyaan: "<p>Tentukan nilai x dari 3x - 5 = 10.</p>",
              kunci_atau_panduan: "<p>x = 5</p>",
            },
          ],
        },
        refleksi: {
          refleksi_guru: ["Apakah waktu diskusi kelompok mencukupi?"],
          refleksi_peserta_didik: ["Bagian mana yang paling menantang hari ini?"],
          rencana_tindak_lanjut: "<p>Pendampingan kelompok kecil untuk siswa belum tuntas.</p>",
        },
      },
      is_ai_draft: true,
      reviewed_by_teacher: true,
      visibility: "PRIVATE",
      can_edit: true,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
      ...overrides,
    },
    school: {
      tenant_id: "01937c8a-0000-7000-8000-000000000001",
      school_name: "SMP Negeri 1 Nusantara",
      institution_type: "SEKOLAH",
      npsn: "20109999",
      address: "Jl. Pendidikan No. 12, Jakarta",
      principal_name: "Dra. Siti Aminah, M.Pd.",
      principal_nip: "197005151995122001",
      letterhead_logo_path: null,
      letterhead_logo_signed_url: null,
      ...schoolOverrides,
    },
    logoBytes,
  };
}

describe("TEST-005 M3 Unit: Document Export (.docx & .pdf) with letterhead, 5 tabs, signatures & XSS neutralization", () => {
  afterEach(() => {
    resetDocumentLogoLoaderForTests();
  });

  it("exports valid .docx with PK/ZIP magic bytes, word/document.xml readable via mammoth, letterhead, 5 tabs, and signatures", async () => {
    const input = buildSampleExportInput({}, {}, VALID_1X1_PNG_BYTES);
    const buffer = await exportCurriculumToDocx(input);

    // ZIP / OOXML magic bytes: PK\x03\x04
    expect(buffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    expect(buffer.includes(Buffer.from("word/document.xml", "utf8"))).toBe(true);

    const extracted = await mammoth.extractRawText({ buffer });
    const text = extracted.value;

    expect(text).toContain("SMP NEGERI 1 NUSANTARA");
    expect(text).toContain("RPM Persamaan Linear Satu Variabel");
    expect(text).toContain("Matematika (MAT)");
    expect(text).toContain("12 JP (4 pekan x 3 JP/pekan)");
    expect(text).toContain("Budi Santoso, S.Pd.");
    expect(text).toContain("Dra. Siti Aminah, M.Pd.");
    expect(text).toContain("LKPD Eksplorasi Kesetaraan");
    expect(text).toContain("Rubrik Penilaian");
    expect(text).toContain("Instrumen Asesmen");
    expect(text).toContain("Refleksi & Tindak Lanjut");
    expect(text).toContain("Kepala Sekolah");
    expect(text).toContain("Guru Mata Pelajaran");
  });

  it("exports valid A4 Portrait and A4 Landscape .pdf with %PDF- header, %%EOF trailer, 20mm margins, and Prota/Promes matrix", async () => {
    expect(PDF_MARGIN_20MM_PT).toBeCloseTo(56.7, 1);

    const portraitPdf = await exportCurriculumToPdf(
      buildSampleExportInput({ doc_type: "RPM" }, {}, VALID_1X1_PNG_BYTES)
    );
    expect(portraitPdf.byteLength).toBeGreaterThan(1000);
    expect(portraitPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(portraitPdf.subarray(-16).toString("ascii").trim()).toContain("%%EOF");
    expect(portraitPdf.toString("latin1")).toContain("/MediaBox [0 0 595.28 841.89]");

    const landscapeInput = buildSampleExportInput(
      {
        doc_type: "PROTA",
        title: "Program Tahunan Matematika Kelas VIII",
        effective_weeks: 36,
        jp_per_week: 4,
        total_jp: 144,
        content_json: {
          ...buildSampleExportInput().document.content_json,
          prota_promes: {
            semester: "TAHUNAN",
            entries: [
              {
                materi_pokok: "Bilangan Berpangkat",
                alokasi_minggu: 6,
                alokasi_jp: 24,
                bulan_atau_pekan: "Juli - Agustus",
                keterangan: "Semester 1",
              },
              {
                materi_pokok: "Teorema Pythagoras",
                alokasi_minggu: 6,
                alokasi_jp: 24,
                bulan_atau_pekan: "September",
                keterangan: "Semester 1",
              },
            ],
          },
          atp: {
            alur_tujuan: [
              {
                kode_tp: "TP-8.1",
                tujuan_pembelajaran: "Menyederhanakan bilangan berpangkat bulat positif.",
                materi_pokok: "Bilangan Berpangkat",
                estimasi_jp: 24,
                profil_lulusan_terkait: ["PENALARAN_KRITIS"],
              },
            ],
          },
        },
      },
      {},
      null
    );

    const landscapePdf = await exportCurriculumToPdf(landscapeInput);
    expect(landscapePdf.byteLength).toBeGreaterThan(1000);
    expect(landscapePdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(landscapePdf.subarray(-16).toString("ascii").trim()).toContain("%%EOF");
    expect(landscapePdf.toString("latin1")).toContain("/MediaBox [0 0 841.89 595.28]");

    const landscapeDocx = await exportCurriculumToDocx(landscapeInput);
    const landscapeText = (await mammoth.extractRawText({ buffer: landscapeDocx })).value;
    expect(landscapeText).toContain("Bilangan Berpangkat");
    expect(landscapeText).toContain("48 JP");
    expect(landscapeText).toContain("TP-8.1");
  });

  it("neutralizes XSS payloads (<script>, onerror, javascript:) in both .docx and .pdf outputs", async () => {
    const xssPayload =
      '<p>Materi Aman</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">Klik</a>';
    const input = buildSampleExportInput(
      {
        title: "RPM <script>alert(1)</script> Aljabar",
        content_json: {
          ...buildSampleExportInput().document.content_json,
          cp_summary: xssPayload,
          rpm_modul_ajar: {
            identifikasi: xssPayload,
            desain_pembelajaran: "javascript:alert(99) Desain aman",
            pengalaman_belajar: {
              memahami: "Memahami <img src=x onerror=alert(2)> konsep",
              mengaplikasi: "Mengaplikasi aman",
              merefleksi: "Merefleksi aman",
            },
            asesmen: "Asesmen aman",
          },
        },
      },
      {
        school_name: "SMP Aman <script>alert(1)</script>",
      }
    );

    const docxBuffer = await exportCurriculumToDocx(input);
    const docxText = (await mammoth.extractRawText({ buffer: docxBuffer })).value;
    expect(docxText).toContain("Materi Aman");
    expect(docxText).toContain("Desain aman");
    expect(docxText).not.toContain("<script>");
    expect(docxText).not.toContain("alert(1)");
    expect(docxText).not.toContain("onerror=");
    expect(docxText).not.toContain("javascript:");

    const pdfBuffer = await exportCurriculumToPdf(input);
    const pdfLatin = pdfBuffer.toString("latin1");
    expect(pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfLatin).not.toContain("<script>");
    expect(pdfLatin).not.toContain("alert(1)");
    expect(pdfLatin).not.toContain("onerror=");
    expect(pdfLatin).not.toContain("javascript:");
  });

  it("falls back gracefully to text-only letterhead when logo bytes are invalid, WebP, or loader fails", async () => {
    const tenantId = "01937c8a-0000-7000-8000-000000000001";
    const validPath = `tenants/${tenantId}/letterhead/logo.png`;

    // Corrupt PNG magic header with invalid body -> PDF exporter must gracefully fall back
    const corruptPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xff, 0x00,
    ]);
    const pdfFallback = await exportCurriculumToPdf(buildSampleExportInput({}, {}, corruptPng));
    expect(pdfFallback.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfFallback.subarray(-16).toString("ascii").trim()).toContain("%%EOF");

    // WebP bytes ignored for PDF/DOCX logo embedding
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    setDocumentLogoLoaderForTests(async () => webpBytes);
    expect(await loadTenantLetterheadLogoBytes(tenantId, validPath)).toBeNull();

    // Cross-tenant path blocked by assertTenantStoragePath -> falls back to null
    setDocumentLogoLoaderForTests(async () => VALID_1X1_PNG_BYTES);
    expect(
      await loadTenantLetterheadLogoBytes(
        tenantId,
        "tenants/01937c8a-0000-7000-8000-999999999999/letterhead/logo.png"
      )
    ).toBeNull();

    // Valid PNG returned cleanly
    expect(await loadTenantLetterheadLogoBytes(tenantId, validPath)).toEqual(VALID_1X1_PNG_BYTES);
  });

  it("builds safe export filenames and normalizes deterministic orientation", () => {
    expect(
      buildSafeExportFilename(
        { doc_type: "MODUL_AJAR", title: "Modul Ajar: Sistem Pernapasan <script>x</script> v1" },
        "docx"
      )
    ).toBe("modul-ajar-modul-ajar-sistem-pernapasan-v1.docx");

    const promesNormalized = normalizeCurriculumExportData(
      buildSampleExportInput({ doc_type: "PROMES" })
    );
    expect(promesNormalized.isLandscape).toBe(true);

    const lkpdNormalized = normalizeCurriculumExportData(
      buildSampleExportInput({ doc_type: "LKPD" })
    );
    expect(lkpdNormalized.isLandscape).toBe(false);
  });
});
