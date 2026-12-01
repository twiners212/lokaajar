import ExcelJS from "exceljs";
import mammoth from "mammoth";
import type {
  DifficultyLabel,
  MatchingPairItem,
  McqOptionItem,
  McqOptionKey,
  QuestionAnswerKeyJson,
  QuestionOptionsJson,
  QuestionType,
} from "../db/schema/types";
import { MCQ_OPTION_KEYS } from "../db/schema/types";
import { IdentityTenantError } from "../modules/identity-tenant/session-guard";
import { sanitizeMultilinePlainText, sanitizePlainText, sanitizeQuestionHtml } from "./sanitize";

export const MAX_QUESTION_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_QUESTION_IMPORT_ITEMS = 200;

export const QUESTION_IMPORT_TEMPLATE_HEADERS = [
  "Tipe Soal",
  "Topik / Materi",
  "Tingkat Kesulitan",
  "Bobot",
  "Pertanyaan",
  "Opsi A",
  "Opsi B",
  "Opsi C",
  "Opsi D",
  "Opsi E",
  "Kunci Jawaban",
  "Peka Huruf Besar",
  "Rubrik Penskoran",
] as const;

export type QuestionImportFormat = "xlsx" | "docx";

export interface PreviewValidQuestionItem {
  item_number: number;
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  weight: number;
  stem_html: string;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
  source: "IMPORT_EXCEL" | "IMPORT_WORD";
}

export interface PreviewInvalidQuestionItem {
  item_number: number;
  question_type_raw: string;
  topic_tag: string;
  stem_preview: string;
  reasons: string[];
}

export interface ParsedQuestionImportPreview {
  file_format: QuestionImportFormat;
  source: "IMPORT_EXCEL" | "IMPORT_WORD";
  ai_units_consumed: 0;
  total_items: number;
  valid_count: number;
  invalid_count: number;
  valid_items: PreviewValidQuestionItem[];
  invalid_items: PreviewInvalidQuestionItem[];
}

interface RawQuestionImportCandidate {
  item_number: number;
  question_type_raw: string;
  topic_tag_raw: string;
  difficulty_raw: string;
  weight_raw: string;
  stem_raw: string;
  option_a_raw: string;
  option_b_raw: string;
  option_c_raw: string;
  option_d_raw: string;
  option_e_raw: string;
  answer_key_raw: string;
  case_sensitive_raw: string;
  rubric_raw: string;
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function hasPkZipHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Validates extension, optional MIME header, size (<= 5 MB), PK zip magic bytes,
 * and OOXML inner entry signatures (`xl/` for `.xlsx`, `word/` for `.docx`).
 */
export function validateQuestionImportFile(params: {
  filename: string;
  mimeType?: string | null;
  bytes: Uint8Array;
}): { format: QuestionImportFormat; bytes: Uint8Array } {
  const { filename, mimeType, bytes } = params;

  if (bytes.byteLength === 0) {
    throw new IdentityTenantError("VALIDATION_ERROR", "Berkas unggahan tidak boleh kosong.", 400);
  }

  if (bytes.byteLength > MAX_QUESTION_IMPORT_BYTES) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Ukuran berkas melebihi batas maksimal 5 MB.",
      422
    );
  }

  const normalizedName = filename.trim().toLowerCase();
  const dotIndex = normalizedName.lastIndexOf(".");
  const ext = dotIndex >= 0 ? normalizedName.slice(dotIndex) : "";

  if (ext !== ".xlsx" && ext !== ".docx") {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Format berkas harus .xlsx atau .docx.",
      422
    );
  }

  const format: QuestionImportFormat = ext === ".xlsx" ? "xlsx" : "docx";
  const normalizedMime = mimeType?.trim().toLowerCase() ?? "";
  const expectedMime = format === "xlsx" ? XLSX_MIME : DOCX_MIME;

  if (normalizedMime.length > 0 && normalizedMime !== expectedMime) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Tipe MIME berkas tidak sesuai dengan format .xlsx/.docx.",
      422
    );
  }

  if (!hasPkZipHeader(bytes)) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Isi berkas (magic bytes) tidak sesuai atau menyamar sebagai format lain.",
      422
    );
  }

  const buf = Buffer.from(bytes);
  if (format === "xlsx" && !buf.includes("xl/")) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Struktur internal berkas .xlsx tidak valid.",
      422
    );
  }

  if (format === "docx" && !buf.includes("word/")) {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Struktur internal berkas .docx tidak valid.",
      422
    );
  }

  return { format, bytes };
}

/**
 * Builds the official `.xlsx` template for 4-type question import (0 AI units).
 */
export async function buildQuestionImportTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LokaAjar";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Bank Soal", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[0], key: "question_type", width: 18 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[1], key: "topic_tag", width: 24 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[2], key: "difficulty_label", width: 18 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[3], key: "weight", width: 10 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[4], key: "stem", width: 44 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[5], key: "option_a", width: 22 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[6], key: "option_b", width: 22 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[7], key: "option_c", width: 22 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[8], key: "option_d", width: 22 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[9], key: "option_e", width: 22 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[10], key: "answer_key", width: 34 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[11], key: "case_sensitive", width: 18 },
    { header: QUESTION_IMPORT_TEMPLATE_HEADERS[12], key: "rubric_text", width: 36 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FF111827" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF1F3F7" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };

  const guideSheet = workbook.addWorksheet("Petunjuk");
  guideSheet.columns = [
    { header: "Tipe Soal", key: "type", width: 18 },
    { header: "Format Kunci Jawaban", key: "answer_fmt", width: 42 },
    { header: "Contoh Pengisian", key: "example", width: 58 },
  ];
  guideSheet.getRow(1).font = { bold: true };
  guideSheet.addRows([
    {
      type: "MCQ",
      answer_fmt: "Huruf opsi benar: A, B, C, D, atau E (minimal 4 opsi terisi).",
      example: "Opsi A..D terisi, Kunci Jawaban: B, Bobot: 1",
    },
    {
      type: "SHORT_ANSWER",
      answer_fmt: "Variasi jawaban benar dipisahkan tanda '|' (pipa).",
      example: "Kunci Jawaban: Hertz | Hz, Peka Huruf Besar: TIDAK",
    },
    {
      type: "MATCHING",
      answer_fmt: "Pasangan Premis=Respons dipisahkan tanda '|' (minimal 2 pasang).",
      example: "Kunci Jawaban: Xilem = Angkut air | Floem = Angkut hasil fotosintesis",
    },
    {
      type: "ESSAY",
      answer_fmt: "Kosongkan Kunci Jawaban; isi kolom Rubrik Penskoran.",
      example: "Rubrik Penskoran: Skor 10 jika menyebutkan medium perambatan dan contoh.",
    },
    {
      type: "Catatan Kuota",
      answer_fmt: "Impor Excel & Word mengonsumsi 0 unit AI.",
      example: "Maksimal 200 butir soal dan ukuran berkas maksimal 5 MB per unggahan.",
    },
  ]);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function extractCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText
        .map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("")
        .trim();
    }
    if ("result" in value) {
      return extractCellText(value.result as ExcelJS.CellValue);
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      return value.hyperlink.trim();
    }
  }
  return String(value).trim();
}

function normalizeHeader(headerText: string): string {
  return headerText.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeQuestionType(raw: string): QuestionType | null {
  const token = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if (token === "MCQ" || token === "PG" || token === "PILIHAN_GANDA") {
    return "MCQ";
  }
  if (token === "SHORT_ANSWER" || token === "ISIAN" || token === "ISIAN_SINGKAT") {
    return "SHORT_ANSWER";
  }
  if (token === "MATCHING" || token === "MENJODOHKAN" || token === "PASANGAN") {
    return "MATCHING";
  }
  if (token === "ESSAY" || token === "ESAI" || token === "URAIAN") {
    return "ESSAY";
  }
  return null;
}

function normalizeDifficultyLabel(raw: string): DifficultyLabel | null {
  const token = raw.trim().toUpperCase();
  if (token.length === 0) {
    return "MEDIUM";
  }
  if (token === "EASY" || token === "MUDAH") {
    return "EASY";
  }
  if (token === "MEDIUM" || token === "SEDANG") {
    return "MEDIUM";
  }
  if (token === "HARD" || token === "SULIT") {
    return "HARD";
  }
  return null;
}

function parseBooleanFlag(raw: string): boolean {
  const token = raw.trim().toUpperCase();
  return token === "YA" || token === "YES" || token === "TRUE" || token === "1";
}

function parseMatchingPairs(raw: string): MatchingPairItem[] {
  const segments = raw
    .split(/[|;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const pairs: MatchingPairItem[] = [];
  for (const segment of segments) {
    const match = segment.match(/^(.+?)\s*(?:=>|->|::|=)\s*(.+)$/);
    if (!match) {
      return [];
    }
    const premiseHtml = sanitizeQuestionHtml(match[1] ?? "");
    const responseHtml = sanitizeQuestionHtml(match[2] ?? "");
    if (
      sanitizePlainText(premiseHtml).length === 0 ||
      sanitizePlainText(responseHtml).length === 0
    ) {
      return [];
    }
    pairs.push({
      pair_id: `p${pairs.length + 1}`,
      premise_html: premiseHtml,
      response_html: responseHtml,
    });
  }

  return pairs;
}

function validateAndNormalizeCandidate(
  candidate: RawQuestionImportCandidate,
  source: "IMPORT_EXCEL" | "IMPORT_WORD"
):
  | { valid: true; item: PreviewValidQuestionItem }
  | { valid: false; item: PreviewInvalidQuestionItem } {
  const reasons: string[] = [];

  const questionType = normalizeQuestionType(candidate.question_type_raw);
  if (!questionType) {
    reasons.push("Tipe soal harus MCQ, SHORT_ANSWER, MATCHING, atau ESSAY.");
  }

  const topicTag = sanitizePlainText(candidate.topic_tag_raw);
  if (topicTag.length === 0) {
    reasons.push("Topik / Materi wajib diisi.");
  } else if (topicTag.length > 120) {
    reasons.push("Topik / Materi maksimal 120 karakter.");
  }

  const difficulty = normalizeDifficultyLabel(candidate.difficulty_raw);
  if (!difficulty) {
    reasons.push("Tingkat kesulitan harus EASY (Mudah), MEDIUM (Sedang), atau HARD (Sulit).");
  }

  let weight = 1;
  if (candidate.weight_raw.trim().length > 0) {
    const parsedWeight = Number(candidate.weight_raw.trim().replace(",", "."));
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 100) {
      reasons.push("Bobot skor harus berupa angka lebih dari 0 dan maksimal 100.");
    } else {
      weight = Math.round(parsedWeight * 100) / 100;
    }
  }

  const stemHtml = sanitizeQuestionHtml(candidate.stem_raw);
  const stemPlain = sanitizePlainText(stemHtml);
  if (stemPlain.length === 0) {
    reasons.push("Teks pertanyaan wajib diisi.");
  }

  let optionsJson: QuestionOptionsJson | null = null;
  let answerKeyJson: QuestionAnswerKeyJson | null = null;
  let rubricText: string | null = null;

  if (questionType === "MCQ") {
    const rawOptions = [
      { key: "A" as const, raw: candidate.option_a_raw },
      { key: "B" as const, raw: candidate.option_b_raw },
      { key: "C" as const, raw: candidate.option_c_raw },
      { key: "D" as const, raw: candidate.option_d_raw },
      { key: "E" as const, raw: candidate.option_e_raw },
    ];

    const populated: McqOptionItem[] = [];
    let sawGap = false;
    let hasEmptyBeforeNext = false;

    for (const opt of rawOptions) {
      const cleaned = sanitizeQuestionHtml(opt.raw);
      const plain = sanitizePlainText(cleaned);
      if (plain.length > 0) {
        if (hasEmptyBeforeNext) {
          sawGap = true;
        }
        populated.push({ key: opt.key, label_html: cleaned });
      } else {
        hasEmptyBeforeNext = true;
      }
    }

    if (sawGap || populated.length < 4 || populated.length > 5) {
      reasons.push("Pilihan Ganda wajib memiliki 4 atau 5 opsi berurutan (A–D atau A–E).");
    }

    const rawKey = sanitizePlainText(candidate.answer_key_raw).toUpperCase();
    const isValidKey =
      (MCQ_OPTION_KEYS as readonly string[]).includes(rawKey) &&
      populated.some((opt) => opt.key === rawKey);

    if (!isValidKey) {
      reasons.push("Kunci jawaban Pilihan Ganda harus huruf opsi yang tersedia (A–E).");
    } else {
      optionsJson = { type: "MCQ", options: populated };
      answerKeyJson = { type: "MCQ", correct_key: rawKey as McqOptionKey };
    }
  } else if (questionType === "SHORT_ANSWER") {
    const caseSensitive = parseBooleanFlag(candidate.case_sensitive_raw);
    const variants = Array.from(
      new Set(
        candidate.answer_key_raw
          .split(/[|;\n]+/)
          .map((part) => sanitizePlainText(part))
          .filter((part) => part.length > 0)
      )
    );

    if (variants.length === 0) {
      reasons.push("Isian Singkat wajib memiliki minimal 1 kunci jawaban benar.");
    } else {
      optionsJson = { type: "SHORT_ANSWER", case_sensitive: caseSensitive };
      answerKeyJson = {
        type: "SHORT_ANSWER",
        accepted_answers: variants,
        case_sensitive: caseSensitive,
      };
    }
  } else if (questionType === "MATCHING") {
    const pairs = parseMatchingPairs(candidate.answer_key_raw);
    if (pairs.length < 2 || pairs.length > 10) {
      reasons.push(
        "Soal Menjodohkan wajib memiliki 2–10 pasangan format Premis=Respons (dipisahkan '|')."
      );
    } else {
      optionsJson = { type: "MATCHING", pairs };
      answerKeyJson = { type: "MATCHING", correct_pairs: pairs };
    }
  } else if (questionType === "ESSAY") {
    const cleanedRubric = sanitizeMultilinePlainText(candidate.rubric_raw);
    const cleanedSample = sanitizeMultilinePlainText(candidate.answer_key_raw);
    rubricText = cleanedRubric.length > 0 ? cleanedRubric : null;
    optionsJson = { type: "ESSAY", max_words: null };
    answerKeyJson = {
      type: "ESSAY",
      sample_answer: cleanedSample.length > 0 ? cleanedSample : null,
    };
  }

  if (reasons.length > 0 || !questionType || !difficulty || !optionsJson || !answerKeyJson) {
    return {
      valid: false,
      item: {
        item_number: candidate.item_number,
        question_type_raw: candidate.question_type_raw.trim(),
        topic_tag: topicTag,
        stem_preview: stemPlain.slice(0, 140),
        reasons,
      },
    };
  }

  return {
    valid: true,
    item: {
      item_number: candidate.item_number,
      question_type: questionType,
      topic_tag: topicTag,
      difficulty_label: difficulty,
      weight,
      stem_html: stemHtml,
      options_json: optionsJson,
      answer_key_json: answerKeyJson,
      rubric_text: rubricText,
      source,
    },
  };
}

function buildPreviewSummary(
  fileFormat: QuestionImportFormat,
  candidates: RawQuestionImportCandidate[]
): ParsedQuestionImportPreview {
  const source = fileFormat === "xlsx" ? "IMPORT_EXCEL" : "IMPORT_WORD";

  if (candidates.length === 0) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Tidak ada butir soal yang ditemukan pada berkas unggahan.",
      400
    );
  }

  if (candidates.length > MAX_QUESTION_IMPORT_ITEMS) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      `Jumlah soal melebihi batas maksimal ${MAX_QUESTION_IMPORT_ITEMS} soal per unggahan.`,
      422
    );
  }

  const validItems: PreviewValidQuestionItem[] = [];
  const invalidItems: PreviewInvalidQuestionItem[] = [];

  for (const candidate of candidates) {
    const outcome = validateAndNormalizeCandidate(candidate, source);
    if (outcome.valid) {
      validItems.push(outcome.item);
    } else {
      invalidItems.push(outcome.item);
    }
  }

  return {
    file_format: fileFormat,
    source,
    ai_units_consumed: 0,
    total_items: candidates.length,
    valid_count: validItems.length,
    invalid_count: invalidItems.length,
    valid_items: validItems,
    invalid_items: invalidItems,
  };
}

interface ColumnMapping {
  typeCol: number;
  topicCol: number;
  difficultyCol: number;
  weightCol: number;
  stemCol: number;
  optACol: number;
  optBCol: number;
  optCCol: number;
  optDCol: number;
  optECol: number;
  answerCol: number;
  caseSensitiveCol: number;
  rubricCol: number;
}

function resolveColumnMapping(headers: string[]): ColumnMapping | null {
  const mapping: ColumnMapping = {
    typeCol: -1,
    topicCol: -1,
    difficultyCol: -1,
    weightCol: -1,
    stemCol: -1,
    optACol: -1,
    optBCol: -1,
    optCCol: -1,
    optDCol: -1,
    optECol: -1,
    answerCol: -1,
    caseSensitiveCol: -1,
    rubricCol: -1,
  };

  headers.forEach((rawLabel, idx) => {
    const colNumber = idx + 1;
    const label = normalizeHeader(rawLabel);
    if (
      label === "tipe soal" ||
      label === "tipe" ||
      label === "question_type" ||
      label === "jenis soal" ||
      label === "jenis"
    ) {
      mapping.typeCol = colNumber;
    } else if (
      label === "topik / materi" ||
      label === "topik" ||
      label === "materi" ||
      label === "topic_tag" ||
      label === "topic"
    ) {
      mapping.topicCol = colNumber;
    } else if (
      label === "tingkat kesulitan" ||
      label === "kesulitan" ||
      label === "difficulty" ||
      label === "difficulty_label"
    ) {
      mapping.difficultyCol = colNumber;
    } else if (
      label === "bobot" ||
      label === "bobot skor" ||
      label === "weight" ||
      label === "skor"
    ) {
      mapping.weightCol = colNumber;
    } else if (
      label === "pertanyaan" ||
      label === "soal" ||
      label === "teks soal" ||
      label === "stem" ||
      label === "stem_html"
    ) {
      mapping.stemCol = colNumber;
    } else if (label === "opsi a" || label === "pilihan a" || label === "a") {
      mapping.optACol = colNumber;
    } else if (label === "opsi b" || label === "pilihan b" || label === "b") {
      mapping.optBCol = colNumber;
    } else if (label === "opsi c" || label === "pilihan c" || label === "c") {
      mapping.optCCol = colNumber;
    } else if (label === "opsi d" || label === "pilihan d" || label === "d") {
      mapping.optDCol = colNumber;
    } else if (label === "opsi e" || label === "pilihan e" || label === "e") {
      mapping.optECol = colNumber;
    } else if (
      label === "kunci jawaban" ||
      label === "kunci" ||
      label === "jawaban" ||
      label === "answer_key"
    ) {
      mapping.answerCol = colNumber;
    } else if (
      label === "peka huruf besar" ||
      label === "case sensitive" ||
      label === "case_sensitive"
    ) {
      mapping.caseSensitiveCol = colNumber;
    } else if (
      label === "rubrik penskoran" ||
      label === "rubrik" ||
      label === "rubric" ||
      label === "rubric_text"
    ) {
      mapping.rubricCol = colNumber;
    }
  });

  if (mapping.typeCol === -1 || mapping.topicCol === -1 || mapping.stemCol === -1) {
    return null;
  }

  return mapping;
}

/**
 * Parses an `.xlsx` workbook into validated question preview items (`0` AI units).
 */
export async function parseQuestionImportWorkbook(
  bytes: Uint8Array
): Promise<ParsedQuestionImportPreview> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  } catch {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Berkas .xlsx rusak atau tidak dapat dibaca.",
      422
    );
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Berkas .xlsx tidak memiliki lembar kerja (worksheet).",
      400
    );
  }

  const headerRow = worksheet.getRow(1);
  const maxHeaderCol = headerRow.cellCount;
  const headerTexts: string[] = [];
  for (let col = 1; col <= maxHeaderCol; col += 1) {
    headerTexts.push(extractCellText(headerRow.getCell(col).value));
  }

  const mapping = resolveColumnMapping(headerTexts);
  if (!mapping) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Header template tidak sesuai. Kolom wajib: 'Tipe Soal', 'Topik / Materi', dan 'Pertanyaan'.",
      400,
      [
        {
          field: "file",
          issue:
            "Gunakan template resmi Bank Soal (.xlsx) dengan kolom Tipe Soal, Topik / Materi, dan Pertanyaan.",
        },
      ]
    );
  }

  const candidates: RawQuestionImportCandidate[] = [];
  const totalRows = worksheet.rowCount;
  const cellAt = (row: ExcelJS.Row, col: number): string =>
    col > 0 ? extractCellText(row.getCell(col).value) : "";

  for (let rowIndex = 2; rowIndex <= totalRows; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex);
    const candidate: RawQuestionImportCandidate = {
      item_number: rowIndex,
      question_type_raw: cellAt(row, mapping.typeCol),
      topic_tag_raw: cellAt(row, mapping.topicCol),
      difficulty_raw: cellAt(row, mapping.difficultyCol),
      weight_raw: cellAt(row, mapping.weightCol),
      stem_raw: cellAt(row, mapping.stemCol),
      option_a_raw: cellAt(row, mapping.optACol),
      option_b_raw: cellAt(row, mapping.optBCol),
      option_c_raw: cellAt(row, mapping.optCCol),
      option_d_raw: cellAt(row, mapping.optDCol),
      option_e_raw: cellAt(row, mapping.optECol),
      answer_key_raw: cellAt(row, mapping.answerCol),
      case_sensitive_raw: cellAt(row, mapping.caseSensitiveCol),
      rubric_raw: cellAt(row, mapping.rubricCol),
    };

    const isBlankRow =
      candidate.question_type_raw.length === 0 &&
      candidate.topic_tag_raw.length === 0 &&
      candidate.stem_raw.length === 0 &&
      candidate.answer_key_raw.length === 0;

    if (isBlankRow) {
      continue;
    }

    candidates.push(candidate);
    if (candidates.length > MAX_QUESTION_IMPORT_ITEMS) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        `Jumlah soal melebihi batas maksimal ${MAX_QUESTION_IMPORT_ITEMS} soal per unggahan.`,
        422
      );
    }
  }

  return buildPreviewSummary("xlsx", candidates);
}

function parseDocxHtmlTables(html: string): RawQuestionImportCandidate[] | null {
  const tableMatches = html.match(/<table[\s\S]*?<\/table>/gi);
  if (!tableMatches) {
    return null;
  }

  for (const tableHtml of tableMatches) {
    const rowMatches = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi);
    if (!rowMatches || rowMatches.length < 2) {
      continue;
    }

    const extractCells = (rowHtml: string): string[] => {
      const cells: string[] = [];
      const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let match: RegExpExecArray | null;
      while ((match = cellRegex.exec(rowHtml)) !== null) {
        cells.push(match[1] ?? "");
      }
      return cells;
    };

    const headerCells = extractCells(rowMatches[0] ?? "").map((c) => sanitizePlainText(c));
    const mapping = resolveColumnMapping(headerCells);
    if (!mapping) {
      continue;
    }

    const candidates: RawQuestionImportCandidate[] = [];
    for (let i = 1; i < rowMatches.length; i += 1) {
      const cells = extractCells(rowMatches[i] ?? "");
      const getCellHtml = (col: number): string => (col > 0 ? (cells[col - 1] ?? "").trim() : "");
      const getCellText = (col: number): string => sanitizePlainText(getCellHtml(col));

      const candidate: RawQuestionImportCandidate = {
        item_number: i,
        question_type_raw: getCellText(mapping.typeCol),
        topic_tag_raw: getCellText(mapping.topicCol),
        difficulty_raw: getCellText(mapping.difficultyCol),
        weight_raw: getCellText(mapping.weightCol),
        stem_raw: getCellHtml(mapping.stemCol),
        option_a_raw: getCellHtml(mapping.optACol),
        option_b_raw: getCellHtml(mapping.optBCol),
        option_c_raw: getCellHtml(mapping.optCCol),
        option_d_raw: getCellHtml(mapping.optDCol),
        option_e_raw: getCellHtml(mapping.optECol),
        answer_key_raw: getCellText(mapping.answerCol),
        case_sensitive_raw: getCellText(mapping.caseSensitiveCol),
        rubric_raw: getCellHtml(mapping.rubricCol),
      };

      if (
        candidate.question_type_raw.length === 0 &&
        candidate.topic_tag_raw.length === 0 &&
        sanitizePlainText(candidate.stem_raw).length === 0
      ) {
        continue;
      }

      candidates.push(candidate);
      if (candidates.length > MAX_QUESTION_IMPORT_ITEMS) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          `Jumlah soal melebihi batas maksimal ${MAX_QUESTION_IMPORT_ITEMS} soal per unggahan.`,
          422
        );
      }
    }

    return candidates;
  }

  return null;
}

function parseDocxNumberedBlocks(rawText: string): RawQuestionImportCandidate[] {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const blocks: { itemNumber: number; lines: string[] }[] = [];
  let current: { itemNumber: number; lines: string[] } | null = null;

  for (const line of lines) {
    const startMatch = line.match(/^(\d{1,3})[.)]\s+(.+)$/);
    if (startMatch) {
      if (current) {
        blocks.push(current);
      }
      current = {
        itemNumber: Number(startMatch[1]),
        lines: [startMatch[2] ?? ""],
      };
      if (blocks.length > MAX_QUESTION_IMPORT_ITEMS) {
        break;
      }
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) {
    blocks.push(current);
  }

  return blocks.map((block) => {
    let typeRaw = "";
    let topicRaw = "";
    let difficultyRaw = "";
    let weightRaw = "";
    let answerRaw = "";
    let caseSensitiveRaw = "";
    let rubricRaw = "";
    const optMap: Record<McqOptionKey, string> = { A: "", B: "", C: "", D: "", E: "" };
    const stemParts: string[] = [];

    for (const line of block.lines) {
      const tagTypeMatch = line.match(/^\[([A-Z_ ]+)\]\s*(.+)$/i);
      let workingLine = line;
      if (tagTypeMatch && stemParts.length === 0 && !typeRaw) {
        const candidateType = normalizeQuestionType(tagTypeMatch[1] ?? "");
        if (candidateType) {
          typeRaw = candidateType;
          workingLine = tagTypeMatch[2] ?? "";
        }
      }

      const metaMatch = workingLine.match(
        /^(Tipe(?:\s+Soal)?|Topik(?:\s*\/\s*Materi)?|Materi|Kesulitan|Tingkat\s+Kesulitan|Bobot|Kunci(?:\s+Jawaban)?|Jawaban|Peka\s+Huruf\s+Besar|Case\s+Sensitive|Rubrik(?:\s+Penskoran)?)\s*:\s*(.*)$/i
      );
      if (metaMatch) {
        const key = (metaMatch[1] ?? "").toLowerCase();
        const val = (metaMatch[2] ?? "").trim();
        if (key.startsWith("tipe")) {
          typeRaw = val;
        } else if (key.startsWith("topik") || key === "materi") {
          topicRaw = val;
        } else if (key.includes("kesulitan")) {
          difficultyRaw = val;
        } else if (key === "bobot") {
          weightRaw = val;
        } else if (key.startsWith("kunci") || key === "jawaban") {
          answerRaw = answerRaw ? `${answerRaw} | ${val}` : val;
        } else if (key.includes("peka") || key.includes("case")) {
          caseSensitiveRaw = val;
        } else if (key.startsWith("rubrik")) {
          rubricRaw = rubricRaw ? `${rubricRaw}\n${val}` : val;
        }
        continue;
      }

      const optionMatch = workingLine.match(/^([A-E])[.)]\s+(.+)$/i);
      if (optionMatch) {
        const optKey = (optionMatch[1] ?? "A").toUpperCase() as McqOptionKey;
        optMap[optKey] = (optionMatch[2] ?? "").trim();
        continue;
      }

      stemParts.push(workingLine);
    }

    if (!typeRaw) {
      if (optMap.A || optMap.B || optMap.C || optMap.D) {
        typeRaw = "MCQ";
      } else if (answerRaw && /(?:=>|->|::|=)/.test(answerRaw)) {
        typeRaw = "MATCHING";
      } else if (answerRaw) {
        typeRaw = "SHORT_ANSWER";
      } else if (rubricRaw) {
        typeRaw = "ESSAY";
      }
    }

    return {
      item_number: block.itemNumber,
      question_type_raw: typeRaw,
      topic_tag_raw: topicRaw,
      difficulty_raw: difficultyRaw,
      weight_raw: weightRaw,
      stem_raw: stemParts.join(" "),
      option_a_raw: optMap.A,
      option_b_raw: optMap.B,
      option_c_raw: optMap.C,
      option_d_raw: optMap.D,
      option_e_raw: optMap.E,
      answer_key_raw: answerRaw,
      case_sensitive_raw: caseSensitiveRaw,
      rubric_raw: rubricRaw,
    };
  });
}

/**
 * Parses a `.docx` Word document (table or numbered blocks) into validated question preview items (`0` AI units).
 */
export async function parseQuestionImportDocx(
  bytes: Uint8Array
): Promise<ParsedQuestionImportPreview> {
  const buffer = Buffer.from(bytes);

  let html = "";
  let rawText = "";
  try {
    const htmlRes = await mammoth.convertToHtml({ buffer });
    html = htmlRes.value;
    const textRes = await mammoth.extractRawText({ buffer });
    rawText = textRes.value;
  } catch {
    throw new IdentityTenantError(
      "INVALID_FILE_TYPE",
      "Berkas .docx rusak atau tidak dapat dibaca.",
      422
    );
  }

  const tableCandidates = parseDocxHtmlTables(html);
  const candidates = tableCandidates ?? parseDocxNumberedBlocks(rawText);

  return buildPreviewSummary("docx", candidates);
}
