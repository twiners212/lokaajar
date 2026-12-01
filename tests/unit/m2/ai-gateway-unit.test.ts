import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AiGatewayError,
  AiProviderTimeoutError,
  aiGeneratedQuestionsOutputSchema,
  assertNoPiiKeys,
  createMockAiProvider,
  curriculumDocAiInputSchema,
  questionGenAiInputSchema,
  scrubAllowlistedPayload,
  scrubPiiText,
  withAiTimeout,
} from "@/modules/ai-gateway";

describe("TEST-006 Unit: AI Gateway PII Scrubber, Allowlist & Mock Provider", () => {
  it("scrubs emails, Indonesian phone numbers (+62/628/08), and 10-16 digit NIK/NISN while preserving normal numbers", () => {
    const raw =
      "Hubungi guru@sekolah.sch.id atau siswa.1@gmail.com di 081234567890, +62 813-9876-5432, atau 628112233445. " +
      "NIK 3201234567890123 dan NISN 0012345678 serta NIK terpisah 3201-2345-6789-0123. " +
      "Tahun 2026 nilai KKTP 75 dan jumlah soal 20.";

    const result = scrubPiiText(raw);

    expect(result.sanitizedText).not.toContain("guru@sekolah.sch.id");
    expect(result.sanitizedText).not.toContain("siswa.1@gmail.com");
    expect(result.sanitizedText).not.toContain("081234567890");
    expect(result.sanitizedText).not.toContain("+62 813-9876-5432");
    expect(result.sanitizedText).not.toContain("628112233445");
    expect(result.sanitizedText).not.toContain("3201234567890123");
    expect(result.sanitizedText).not.toContain("0012345678");
    expect(result.sanitizedText).not.toContain("3201-2345-6789-0123");

    expect(result.sanitizedText).toContain("[REDACTED_EMAIL]");
    expect(result.sanitizedText).toContain("[REDACTED_PHONE]");
    expect(result.sanitizedText).toContain("[REDACTED_ID]");
    expect(result.sanitizedText).toContain("Tahun 2026 nilai KKTP 75 dan jumlah soal 20.");

    expect(result.scrubbedCount).toBe(8);
    expect(result.detectedTypes).toEqual(expect.arrayContaining(["EMAIL", "PHONE", "ID_NUMBER"]));
  });

  it("deeply scrubs allowlisted curriculum payloads without mutating the source object", () => {
    const input = {
      subject_name: "Ilmu Pengetahuan Alam",
      grade_phase: "D" as const,
      topic: "Sistem Pernapasan Manusia",
      cp_text: "Peserta didik memahami organ pernapasan. Kontak koordinator: ipa@smpn1.sch.id",
      question_count: 5,
      question_types: ["MCQ"] as const,
      difficulty_label: "MEDIUM" as const,
      teacher_notes: "Contoh kasus siswa dengan NISN 0098765432 dan WA 081299887766",
    };

    const { scrubbed, totalScrubbed, detectedTypes } = scrubAllowlistedPayload(input);

    expect(totalScrubbed).toBe(3);
    expect(detectedTypes).toEqual(expect.arrayContaining(["EMAIL", "ID_NUMBER", "PHONE"]));
    expect(scrubbed.cp_text).toContain("[REDACTED_EMAIL]");
    expect(scrubbed.teacher_notes).toContain("[REDACTED_ID]");
    expect(scrubbed.teacher_notes).toContain("[REDACTED_PHONE]");
    // Original object remains unmutated
    expect(input.cp_text).toContain("ipa@smpn1.sch.id");
  });

  it("enforces strict curriculum allowlists and rejects forbidden student/PII fields", () => {
    expect(() =>
      assertNoPiiKeys({
        subject_name: "Matematika",
        student_name: "Budi Santoso",
      })
    ).toThrow(AiGatewayError);

    expect(() =>
      assertNoPiiKeys({
        nested: {
          nisn: "0012345678",
        },
      })
    ).toThrow(AiGatewayError);

    const badQuestionInput = questionGenAiInputSchema.safeParse({
      subject_name: "Matematika",
      grade_phase: "D",
      topic: "Persamaan Linear",
      question_count: 5,
      question_types: ["MCQ"],
      unexpected_field: "blocked",
    });
    expect(badQuestionInput.success).toBe(false);

    const badCountInput = questionGenAiInputSchema.safeParse({
      subject_name: "Matematika",
      grade_phase: "D",
      topic: "Persamaan Linear",
      question_count: 25,
      question_types: ["MCQ"],
    });
    expect(badCountInput.success).toBe(false);

    const validDocInput = curriculumDocAiInputSchema.safeParse({
      doc_type: "RPM",
      subject_name: "Bahasa Indonesia",
      phase: "D",
      cp_text: "Menulis teks eksposisi secara terstruktur.",
      topic: "Teks Eksposisi",
      effective_weeks: 18,
      jp_per_week: 4,
      pedagogy_model: "Problem Based Learning",
    });
    expect(validDocInput.success).toBe(true);
  });

  it("supports deterministic mock LLM adapter and enforces hard timeouts", async () => {
    const mockAdapter = createMockAiProvider(async ({ prompt }) => {
      expect(prompt).toContain("Fotosintesis");
      return {
        questions: [
          {
            question_type: "MCQ",
            topic_tag: "Fotosintesis",
            difficulty_label: "EASY",
            stem_text: "Gas apakah yang dihasilkan tumbuhan saat fotosintesis?",
            options: [
              { key: "A", text: "Oksigen" },
              { key: "B", text: "Nitrogen" },
              { key: "C", text: "Karbon monoksida" },
              { key: "D", text: "Metana" },
            ],
            correct_key: "A",
          },
        ],
      };
    });

    const parsed = await mockAdapter.generateStructured({
      schema: aiGeneratedQuestionsOutputSchema,
      schemaName: "TestQuestions",
      schemaDescription: "Test schema",
      system: "System prompt",
      prompt: "Topik: Fotosintesis",
      timeoutMs: 2_000,
    });

    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions[0]?.correct_key).toBe("A");

    await expect(
      withAiTimeout(30, async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return "too-late";
      })
    ).rejects.toThrow(AiProviderTimeoutError);
  });

  it("architecturally guarantees src/modules/ai-gateway has zero references to student or gradebook tables", () => {
    const gatewayDir = path.resolve(process.cwd(), "src", "modules", "ai-gateway");
    const files = fs.readdirSync(gatewayDir).filter((file) => file.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(5);

    const forbiddenTablePatterns = [
      /\bstudents\b/,
      /\bexam_attempts\b/,
      /\bexam_answers\b/,
      /\bgradebook_entries\b/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(path.join(gatewayDir, file), "utf8");
      for (const pattern of forbiddenTablePatterns) {
        expect(content).not.toMatch(pattern);
      }
    }
  });
});
