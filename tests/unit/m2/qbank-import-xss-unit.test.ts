import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildQuestionImportTemplateBuffer,
  MAX_QUESTION_IMPORT_BYTES,
  MAX_QUESTION_IMPORT_ITEMS,
  parseQuestionImportDocx,
  parseQuestionImportWorkbook,
  QUESTION_IMPORT_TEMPLATE_HEADERS,
  validateQuestionImportFile,
} from "@/lib/question-import";
import {
  sanitizeMultilinePlainText,
  sanitizePlainText,
  sanitizeQuestionHtml,
} from "@/lib/sanitize";
import { validateUploadedFile } from "@/lib/storage";
import {
  createQuestionBankSchema,
  createQuestionSchema,
  generateAiQuestionsRequestSchema,
} from "@/modules/question-bank/schemas";

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const MAX_QUESTION_IMAGE_BYTES = 1 * 1024 * 1024;

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i] ?? 0;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: { name: string; content: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = entry.content;
    const crc = crc32(data);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, data);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildTestDocxBuffer(documentBodyXml: string): Buffer {
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${documentBodyXml}</w:body>
</w:document>`;

  return buildStoredZip([
    { name: "[Content_Types].xml", content: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", content: Buffer.from(rootRelsXml, "utf8") },
    { name: "word/document.xml", content: Buffer.from(documentXml, "utf8") },
  ]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function docxParagraphs(lines: string[]): string {
  return lines.map((line) => `<w:p><w:r><w:t>${escapeXml(line)}</w:t></w:r></w:p>`).join("");
}

describe("M2 Unit Checks: HTML Sanitization, 4-Type Zod Schemas, .xlsx/.docx Parser & Magic Bytes", () => {
  it("strips dangerous XSS vectors while preserving allowlisted academic formatting tags", () => {
    const dirtyHtml = [
      `<script>alert('xss')</script>`,
      `<iframe src="javascript:alert(1)"></iframe>`,
      `<img src="x" onerror="alert(1)">`,
      `<p onclick="steal()">Hasil dari H<sub>2</sub>O dan 2<sup>3</sup> adalah <strong>penting</strong> &amp; <em>jelas</em>.</p>`,
      `<ul><li>Satu</li><li>Dua</li></ul>`,
      `<a href="javascript:alert(2)">Tautan Berbahaya</a>`,
    ].join("");

    const clean = sanitizeQuestionHtml(dirtyHtml);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/<iframe/i);
    expect(clean).not.toMatch(/onerror/i);
    expect(clean).not.toMatch(/onclick/i);
    expect(clean).not.toMatch(/javascript:/i);
    expect(clean).toContain("<p>Hasil dari H<sub>2</sub>O dan 2<sup>3</sup>");
    expect(clean).toContain("<strong>penting</strong>");
    expect(clean).toContain("<em>jelas</em>");
    expect(clean).toContain("<ul><li>Satu</li><li>Dua</li></ul>");
    expect(clean).toContain("Tautan Berbahaya");

    expect(sanitizePlainText(`<script>alert(1)</script><b>Struktur Sel</b>`)).toBe("Struktur Sel");
    expect(
      sanitizeMultilinePlainText(`<p>Kriteria 1</p><script>bad()</script><p>Kriteria 2</p>`)
    ).toBe("Kriteria 1\nKriteria 2");
  });

  it("validates 4 question types strictly and rejects invalid shapes or extra fields", () => {
    const validMcq = createQuestionSchema.safeParse({
      question_type: "MCQ",
      topic_tag: "Aljabar",
      difficulty_label: "MEDIUM",
      weight: 2,
      stem_html: "<p>Nilai x dari 2x = 10 adalah...</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "2" },
          { key: "B", label_html: "5" },
          { key: "C", label_html: "8" },
          { key: "D", label_html: "10" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
    });
    expect(validMcq.success).toBe(true);

    const invalidMcqKey = createQuestionSchema.safeParse({
      question_type: "MCQ",
      topic_tag: "Aljabar",
      stem_html: "Soal",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "1" },
          { key: "B", label_html: "2" },
          { key: "C", label_html: "3" },
          { key: "D", label_html: "4" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "E" },
    });
    expect(invalidMcqKey.success).toBe(false);

    const invalidMcqExtraField = createQuestionSchema.safeParse({
      question_type: "MCQ",
      topic_tag: "Aljabar",
      stem_html: "Soal",
      tenant_id: "01937c00-0000-7000-8000-000000000001",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "1" },
          { key: "B", label_html: "2" },
          { key: "C", label_html: "3" },
          { key: "D", label_html: "4" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "A" },
    });
    expect(invalidMcqExtraField.success).toBe(false);

    expect(
      createQuestionSchema.safeParse({
        question_type: "SHORT_ANSWER",
        topic_tag: "Fisika",
        stem_html: "Satuan gaya adalah...",
        answer_key_json: {
          type: "SHORT_ANSWER",
          accepted_answers: ["Newton", "N"],
          case_sensitive: false,
        },
      }).success
    ).toBe(true);

    expect(
      createQuestionSchema.safeParse({
        question_type: "MATCHING",
        topic_tag: "Biologi",
        stem_html: "Pasangkan organel sel:",
        options_json: {
          type: "MATCHING",
          pairs: [
            { pair_id: "p1", premise_html: "Mitokondria", response_html: "Respirasi sel" },
            { pair_id: "p2", premise_html: "Kloroplas", response_html: "Fotosintesis" },
          ],
        },
      }).success
    ).toBe(true);

    expect(
      createQuestionSchema.safeParse({
        question_type: "ESSAY",
        topic_tag: "Bahasa Indonesia",
        stem_html: "Jelaskan struktur teks eksposisi!",
        rubric_text: "Tesis (30%), Argumen (40%), Penegasan ulang (30%).",
      }).success
    ).toBe(true);

    expect(
      createQuestionBankSchema.safeParse({
        subject_id: "01937c00-0000-7000-8000-000000000010",
        title: "Bank Soal IPA VIII",
        grade_phase: "D",
        visibility: "PRIVATE",
      }).success
    ).toBe(true);

    expect(
      generateAiQuestionsRequestSchema.safeParse({
        topic: "Sistem Pernapasan Manusia",
        question_count: 25,
      }).success
    ).toBe(false);
  });

  it("builds official .xlsx template and parses 4-type workbooks with XSS neutralization and 0 AI cost", async () => {
    const templateBuffer = await buildQuestionImportTemplateBuffer();
    expect(templateBuffer[0]).toBe(0x50);
    expect(templateBuffer[1]).toBe(0x4b);

    const validatedTemplate = validateQuestionImportFile({
      filename: "template.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes: new Uint8Array(templateBuffer),
    });
    expect(validatedTemplate.format).toBe("xlsx");

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Bank Soal");
    sheet.addRow([...QUESTION_IMPORT_TEMPLATE_HEADERS]);
    sheet.addRow([
      "MCQ",
      "Struktur Tumbuhan",
      "Sedang",
      2,
      `<p>Fungsi xilem?<script>alert('xss')</script></p>`,
      "Angkut air",
      "Fotosintesis",
      "Respirasi",
      "Transpirasi",
      "",
      "A",
      "",
      "",
    ]);
    sheet.addRow([
      "SHORT_ANSWER",
      "Gelombang",
      "EASY",
      1,
      "Satuan frekuensi adalah...",
      "",
      "",
      "",
      "",
      "",
      "Hertz | Hz",
      "TIDAK",
      "",
    ]);
    sheet.addRow([
      "MATCHING",
      "Organel Sel",
      "MEDIUM",
      3,
      "Pasangkan organel dengan fungsinya",
      "",
      "",
      "",
      "",
      "",
      "Mitokondria = Respirasi | Ribosom = Sintesis Protein",
      "",
      "",
    ]);
    sheet.addRow([
      "ESSAY",
      "Ekosistem",
      "HARD",
      5,
      "Jelaskan dampak hilangnya produsen!",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "Skor 5 jika menjelaskan rantai makanan terputus.",
    ]);
    // Invalid row (missing answer key for MCQ)
    sheet.addRow([
      "MCQ",
      "Struktur Tumbuhan",
      "EASY",
      1,
      "Soal tanpa kunci",
      "Opsi 1",
      "Opsi 2",
      "Opsi 3",
      "Opsi 4",
      "",
      "Z",
      "",
      "",
    ]);

    const xlsxBytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const preview = await parseQuestionImportWorkbook(xlsxBytes);

    expect(preview.ai_units_consumed).toBe(0);
    expect(preview.source).toBe("IMPORT_EXCEL");
    expect(preview.total_items).toBe(5);
    expect(preview.valid_count).toBe(4);
    expect(preview.invalid_count).toBe(1);
    expect(preview.valid_items[0]?.stem_html).not.toContain("<script");
    expect(preview.valid_items[0]?.answer_key_json).toEqual({ type: "MCQ", correct_key: "A" });
    expect(preview.valid_items[1]?.answer_key_json).toEqual({
      type: "SHORT_ANSWER",
      accepted_answers: ["Hertz", "Hz"],
      case_sensitive: false,
    });
    expect(preview.valid_items[2]?.options_json.type).toBe("MATCHING");
    expect(preview.valid_items[3]?.rubric_text).toContain("rantai makanan");
    expect(preview.invalid_items[0]?.item_number).toBe(6);
    expect(preview.invalid_items[0]?.reasons.length).toBeGreaterThan(0);
  });

  it("rejects Excel import exceeding 200 questions", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Bank Soal");
    sheet.addRow([...QUESTION_IMPORT_TEMPLATE_HEADERS]);
    for (let i = 1; i <= MAX_QUESTION_IMPORT_ITEMS + 1; i += 1) {
      sheet.addRow([
        "ESSAY",
        "Topik Uji",
        "EASY",
        1,
        `Pertanyaan ke-${i}`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "Rubrik",
      ]);
    }

    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    await expect(parseQuestionImportWorkbook(bytes)).rejects.toThrow(/200/);
  });

  it("parses valid .docx Word documents across 4 question types with 0 AI cost and XSS cleanup", async () => {
    const docxBuffer = buildTestDocxBuffer(
      docxParagraphs([
        "1. Ibu kota Provinsi Jawa Barat adalah... <script>alert(9)</script>",
        "Topik: Geografi Indonesia",
        "Kesulitan: Mudah",
        "Bobot: 2",
        "A. Jakarta",
        "B. Bandung",
        "C. Surabaya",
        "D. Semarang",
        "Kunci: B",
        "2. [SHORT_ANSWER] Unsur kimia dengan lambang O adalah ____.",
        "Topik: Kimia Dasar",
        "Kunci: Oksigen | Oxygen",
        "Peka Huruf Besar: TIDAK",
        "3. [MATCHING] Pasangkan besaran dan satuannya.",
        "Topik: Pengukuran",
        "Kunci: Panjang = Meter | Massa = Kilogram",
        "4. [ESSAY] Jelaskan siklus air secara singkat!",
        "Topik: Hidrologi",
        "Rubrik: Sebutkan evaporasi, kondensasi, dan presipitasi.",
      ])
    );

    const validated = validateQuestionImportFile({
      filename: "latihan-ipa.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      bytes: new Uint8Array(docxBuffer),
    });
    expect(validated.format).toBe("docx");

    const preview = await parseQuestionImportDocx(validated.bytes);
    expect(preview.ai_units_consumed).toBe(0);
    expect(preview.source).toBe("IMPORT_WORD");
    expect(preview.total_items).toBe(4);
    expect(preview.valid_count).toBe(4);
    expect(preview.invalid_count).toBe(0);
    expect(preview.valid_items[0]?.question_type).toBe("MCQ");
    expect(preview.valid_items[0]?.stem_html).not.toContain("<script");
    expect(preview.valid_items[0]?.answer_key_json).toEqual({ type: "MCQ", correct_key: "B" });
    expect(preview.valid_items[1]?.question_type).toBe("SHORT_ANSWER");
    expect(preview.valid_items[2]?.question_type).toBe("MATCHING");
    expect(preview.valid_items[3]?.question_type).toBe("ESSAY");
  });

  it("rejects spoofed magic-bytes for .xlsx, .docx, and >1 MB question images", async () => {
    // Plain text spoofed as .docx
    expect(() =>
      validateQuestionImportFile({
        filename: "spoofed.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        bytes: new TextEncoder().encode("<script>alert(1)</script>"),
      })
    ).toThrow(/magic bytes/i);

    // PNG bytes spoofed as .xlsx
    expect(() =>
      validateQuestionImportFile({
        filename: "spoofed.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: VALID_PNG_BYTES,
      })
    ).toThrow(/magic bytes/i);

    // Valid .xlsx ZIP bytes renamed to .docx (missing word/ directory)
    const templateBuf = await buildQuestionImportTemplateBuffer();
    expect(() =>
      validateQuestionImportFile({
        filename: "renamed-xlsx.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        bytes: new Uint8Array(templateBuf),
      })
    ).toThrow(/tidak valid/i);

    // Oversized > 5 MB import file
    const hugeImport = new Uint8Array(MAX_QUESTION_IMPORT_BYTES + 1);
    hugeImport.set([0x50, 0x4b, 0x03, 0x04], 0);
    expect(() =>
      validateQuestionImportFile({
        filename: "huge.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: hugeImport,
      })
    ).toThrow(/melebihi batas maksimal/i);

    // Question image > 1 MB rejected by storage validator
    const oversizedImage = new Uint8Array(MAX_QUESTION_IMAGE_BYTES + 1);
    oversizedImage.set(VALID_PNG_BYTES, 0);
    expect(() =>
      validateUploadedFile({
        filename: "diagram.png",
        mimeType: "image/png",
        bytes: oversizedImage,
        allowedTypes: ["png", "jpg", "webp"],
        maxBytes: MAX_QUESTION_IMAGE_BYTES,
      })
    ).toThrow(/melebihi batas maksimal/i);
  });
});
