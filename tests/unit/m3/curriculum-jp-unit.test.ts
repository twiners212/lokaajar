import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AiGatewayError,
  assertNoPiiKeys,
  createMockAiProvider,
  curriculumDocGenInputSchema,
  normalizeAiCurriculumContent,
  scrubAllowlistedPayload,
} from "@/modules/ai-gateway";
import {
  calculateTotalJp,
  isValidParentDocProgression,
  recalculateProtaPromesEntriesJp,
} from "@/modules/curriculum-admin/jp-calculator";
import { sanitizeCurriculumContent } from "@/modules/curriculum-admin/service";

describe("TEST-001 Unit: Deterministic Curriculum JP, Hierarchy & AI PII Scrubbing", () => {
  it("computes total_jp = effective_weeks * jp_per_week deterministically across Prota/Promes/RPM", () => {
    expect(calculateTotalJp(18, 4)).toBe(72);
    expect(calculateTotalJp(1, 1)).toBe(1);
    expect(calculateTotalJp(52, 40)).toBe(2080);

    const recalculated = recalculateProtaPromesEntriesJp(
      [
        { materi_pokok: "Bilangan Bulat", alokasi_minggu: 4, alokasi_jp: 999 },
        { materi_pokok: "Aljabar Linear", alokasi_minggu: 6, alokasi_jp: 1 },
      ],
      5
    );

    expect(recalculated).toEqual([
      { materi_pokok: "Bilangan Bulat", alokasi_minggu: 4, alokasi_jp: 20 },
      { materi_pokok: "Aljabar Linear", alokasi_minggu: 6, alokasi_jp: 30 },
    ]);
  });

  it("rejects invalid boundary values for effective_weeks and jp_per_week", () => {
    expect(() => calculateTotalJp(0, 4)).toThrow();
    expect(() => calculateTotalJp(-2, 4)).toThrow();
    expect(() => calculateTotalJp(53, 4)).toThrow();
    expect(() => calculateTotalJp(1.5, 4)).toThrow();
    expect(() => calculateTotalJp(Number.NaN, 4)).toThrow();

    expect(() => calculateTotalJp(4, 0)).toThrow();
    expect(() => calculateTotalJp(4, -1)).toThrow();
    expect(() => calculateTotalJp(4, 41)).toThrow();
    expect(() => calculateTotalJp(4, 2.5)).toThrow();
    expect(() => calculateTotalJp(4, Number.POSITIVE_INFINITY)).toThrow();
  });

  it("enforces acyclic Prota -> Promes -> ATP -> RPM/Modul Ajar -> LKPD hierarchy", () => {
    expect(isValidParentDocProgression("PROTA", "PROMES")).toBe(true);
    expect(isValidParentDocProgression("PROMES", "ATP")).toBe(true);
    expect(isValidParentDocProgression("ATP", "RPM")).toBe(true);
    expect(isValidParentDocProgression("ATP", "MODUL_AJAR")).toBe(true);
    expect(isValidParentDocProgression("RPM", "LKPD")).toBe(true);
    expect(isValidParentDocProgression("MODUL_AJAR", "LKPD")).toBe(true);

    expect(isValidParentDocProgression("RPM", "MODUL_AJAR")).toBe(false);
    expect(isValidParentDocProgression("LKPD", "RPM")).toBe(false);
    expect(isValidParentDocProgression("PROMES", "PROTA")).toBe(false);
    expect(isValidParentDocProgression("PROTA", "PROTA")).toBe(false);
  });

  it("scrubs PII from AI curriculum payloads, rejects forbidden PII keys, and overrides LLM JP arithmetic", async () => {
    expect(() =>
      assertNoPiiKeys({
        doc_type: "RPM",
        student_names: ["Andi", "Budi"],
      })
    ).toThrow(AiGatewayError);

    const parsedInput = curriculumDocGenInputSchema.parse({
      doc_type: "PROTA",
      subject_name: "Ilmu Pengetahuan Alam",
      phase: "D",
      cp_text:
        "Memahami getaran dan gelombang. Hubungi koordinator@sekolah.sch.id atau 081234567890.",
      topic: "Getaran dan Gelombang (NISN 0012345678)",
      effective_weeks: 18,
      jp_per_week: 5,
      pedagogy_model: "Inkuiri",
      facility_context: "Tanpa proyektor, kontak +62 813-9988-7766",
      graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI"],
    });

    const { scrubbed, totalScrubbed, detectedTypes } = scrubAllowlistedPayload(
      parsedInput as Record<string, unknown>
    );

    expect(totalScrubbed).toBe(4);
    expect(detectedTypes).toEqual(expect.arrayContaining(["EMAIL", "PHONE", "ID_NUMBER"]));
    expect(scrubbed.cp_text).toContain("[REDACTED_EMAIL]");
    expect(scrubbed.cp_text).toContain("[REDACTED_PHONE]");
    expect(scrubbed.topic).toContain("[REDACTED_ID]");
    expect(scrubbed.facility_context).toContain("[REDACTED_PHONE]");

    // Even if LLM outputs wrong arithmetic in prota_promes.entries, backend overrides it deterministically
    const mockAdapter = createMockAiProvider(async () => ({
      title: "Prota IPA Fase D",
      learning_objectives: ["Menganalisis hubungan frekuensi dan periode."],
      rpm_modul_ajar: {
        identifikasi: "Peserta didik kelas VIII.",
        desain_pembelajaran: "Model inkuiri terbimbing.",
        pengalaman_belajar: {
          memahami: "Mengamati getaran penggaris.",
          mengaplikasi: "Mengukur 10 getaran.",
          merefleksi: "Menyimpulkan hasil pengamatan.",
        },
        asesmen: "Asesmen formatif LKPD.",
      },
      lkpd: {
        judul: "LKPD Getaran",
        petunjuk_belajar: "Kerjakan berkelompok.",
        aktivitas: [
          {
            nomor: 1,
            judul: "Bandul Sederhana",
            instruksi: "Hitung waktu 10 getaran.",
            hasil_yang_diharapkan: "Tabel pengamatan terisi.",
          },
        ],
      },
      rubrik: {
        skala_penilaian: "1-4",
        kriteria: [
          {
            aspek: "Ketepatan Pengukuran",
            indikator_mahir: "Sangat akurat",
            indikator_cakap: "Cukup akurat",
            indikator_berkembang: "Perlu bimbingan",
            bobot_persen: 100,
          },
        ],
      },
      instrumen: {
        ringkasan: "5 soal pemahaman konsep.",
        daftar_pertanyaan: [
          {
            nomor: 1,
            jenis: "FORMATIF",
            pertanyaan: "Apa satuan frekuensi?",
            kunci_atau_panduan: "Hertz (Hz)",
          },
        ],
      },
      refleksi: {
        refleksi_guru: ["Apakah waktu efektif mencukupi?"],
        refleksi_peserta_didik: ["Bagian mana yang paling menarik?"],
        rencana_tindak_lanjut: "Pengayaan bagi peserta didik tuntas.",
      },
      prota_promes: {
        semester: "TAHUNAN",
        entries: [
          {
            materi_pokok: "Getaran dan Gelombang",
            alokasi_minggu: 6,
            alokasi_jp: 999, // Wrong LLM math, must be overridden to 6 * 5 = 30
          },
        ],
      },
    }));

    const generated = await mockAdapter.generateStructured({
      schema: (await import("@/modules/ai-gateway")).aiGeneratedCurriculumDocOutputSchema,
      schemaName: "TestProta",
      schemaDescription: "Test",
      system: "sys",
      prompt: "prompt",
      timeoutMs: 2_000,
    });

    const normalized = normalizeAiCurriculumContent(generated, scrubbed as typeof parsedInput);

    expect(normalized.totalJp).toBe(90);
    expect(normalized.contentJson.prota_promes?.entries[0]?.alokasi_jp).toBe(30);
  });

  it("neutralizes XSS payloads inside curriculum content_json while preserving safe formatting", () => {
    const sanitized = sanitizeCurriculumContent(
      {
        topic: "<b>Getaran</b><script>alert(1)</script>",
        rpm_modul_ajar: {
          identifikasi: "<p>Aman</p><script>alert(1)</script><img src=x onerror=alert(1)>",
          desain_pembelajaran:
            "<strong>Inkuiri</strong><iframe src='javascript:alert(1)'></iframe>",
          pengalaman_belajar: {
            memahami: "<p>Memahami</p>",
            mengaplikasi: "<p>Mengaplikasi</p>",
            merefleksi: "<p>Merefleksi</p>",
          },
          asesmen: "<p>Formatif</p>",
        },
        lkpd: {
          judul: "LKPD <script>xss</script>",
          petunjuk_belajar: "<p>Petunjuk</p>",
          aktivitas: [
            {
              nomor: 1,
              judul: "Aktivitas 1",
              instruksi: "<p>Langkah</p><script>bad()</script>",
              hasil_yang_diharapkan: "Laporan",
            },
          ],
        },
        rubrik: {
          skala_penilaian: "1-4",
          kriteria: [],
        },
        instrumen: {
          ringkasan: "Ringkasan",
          daftar_pertanyaan: [],
        },
        refleksi: {
          refleksi_guru: ["Catatan <script>alert(2)</script>"],
          refleksi_peserta_didik: ["Refleksi"],
          rencana_tindak_lanjut: "Lanjut",
        },
      },
      4
    );

    expect(sanitized.topic).toBe("Getaran");
    expect(sanitized.rpm_modul_ajar.identifikasi).toBe("<p>Aman</p>");
    expect(sanitized.rpm_modul_ajar.desain_pembelajaran).toBe("<strong>Inkuiri</strong>");
    expect(sanitized.lkpd.judul).toBe("LKPD");
    expect(sanitized.lkpd.aktivitas[0]?.instruksi).toBe("<p>Langkah</p>");
    expect(sanitized.refleksi.refleksi_guru[0]).toBe("Catatan");
  });

  it("keeps src/modules/ai-gateway completely free of student/exam/gradebook table references", () => {
    const gatewayDir = path.resolve(process.cwd(), "src", "modules", "ai-gateway");
    const files = fs.readdirSync(gatewayDir).filter((file) => file.endsWith(".ts"));
    const forbidden = [
      /\bstudents\b/,
      /\bexam_attempts\b/,
      /\bexam_answers\b/,
      /\bgradebook_entries\b/,
    ];

    for (const file of files) {
      const text = fs.readFileSync(path.join(gatewayDir, file), "utf8");
      for (const regex of forbidden) {
        expect(text).not.toMatch(regex);
      }
    }
  });
});
