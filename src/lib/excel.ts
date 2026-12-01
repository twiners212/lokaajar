import ExcelJS from "exceljs";
import { IdentityTenantError } from "../modules/identity-tenant/session-guard";

export const MAX_STUDENT_IMPORT_ROWS = 1000;

export const STUDENT_IMPORT_TEMPLATE_HEADERS = [
  "Nama Lengkap",
  "Kelas",
  "Nomor Induk / NIS",
  "Jenis Kelamin",
] as const;

export interface ParsedStudentImportRow {
  row_number: number;
  full_name: string;
  classroom_name: string;
  student_number: string | null;
  gender_raw: string | null;
}

const FORMULA_INJECTION_LEADING_PATTERN = /^[\t\r ]*[=+\-@]/;

/**
 * Neutralizes Excel Formula Injection (`SEC-004`) by prefixing a leading apostrophe
 * when a cell begins with `=`, `+`, `-`, or `@` (including after leading tabs/CR/spaces).
 */
export function escapeExcelFormulaCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (FORMULA_INJECTION_LEADING_PATTERN.test(str)) {
    return `'${str}`;
  }
  return str;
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

/**
 * Builds the official `.xlsx` template for bulk student import (`FR-003`).
 */
export async function buildStudentImportTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LokaAjar";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Data Siswa", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: STUDENT_IMPORT_TEMPLATE_HEADERS[0], key: "full_name", width: 32 },
    { header: STUDENT_IMPORT_TEMPLATE_HEADERS[1], key: "classroom_name", width: 18 },
    { header: STUDENT_IMPORT_TEMPLATE_HEADERS[2], key: "student_number", width: 22 },
    { header: STUDENT_IMPORT_TEMPLATE_HEADERS[3], key: "gender", width: 16 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FF111827" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF1F3F7" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };

  // Format NIS column as plain text so leading zeros in NIS/NISN are preserved
  sheet.getColumn(3).numFmt = "@";

  const guideSheet = workbook.addWorksheet("Petunjuk");
  guideSheet.columns = [
    { header: "Kolom", key: "col", width: 24 },
    { header: "Wajib?", key: "req", width: 14 },
    { header: "Keterangan", key: "desc", width: 58 },
  ];
  guideSheet.getRow(1).font = { bold: true };
  guideSheet.addRows([
    {
      col: "Nama Lengkap",
      req: "Wajib",
      desc: "Nama lengkap peserta didik (minimal 2 karakter).",
    },
    {
      col: "Kelas",
      req: "Wajib",
      desc: "Nama rombongan belajar, misalnya VII A, VIII B, atau X IPA 1.",
    },
    {
      col: "Nomor Induk / NIS",
      req: "Opsional",
      desc: "NIS atau NISN siswa (unik per sekolah jika diisi).",
    },
    {
      col: "Jenis Kelamin",
      req: "Opsional",
      desc: "Isi dengan huruf L (Laki-laki) atau P (Perempuan).",
    },
  ]);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Parses an uploaded `.xlsx` file buffer into student import rows (<= 1,000 rows).
 */
export async function parseStudentImportWorkbook(
  bytes: Uint8Array
): Promise<ParsedStudentImportRow[]> {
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
  let fullNameCol = -1;
  let classroomCol = -1;
  let studentNumberCol = -1;
  let genderCol = -1;

  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const label = normalizeHeader(extractCellText(cell.value));
    if (label === "nama lengkap" || label === "nama" || label === "nama siswa") {
      fullNameCol = colNumber;
    } else if (label === "kelas" || label === "rombongan belajar" || label === "rombel") {
      classroomCol = colNumber;
    } else if (
      label === "nomor induk / nis" ||
      label === "nomor induk" ||
      label === "nis" ||
      label === "nisn"
    ) {
      studentNumberCol = colNumber;
    } else if (label === "jenis kelamin" || label === "jk" || label === "gender") {
      genderCol = colNumber;
    }
  });

  if (fullNameCol === -1 || classroomCol === -1) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Header template tidak sesuai. Kolom wajib: 'Nama Lengkap' dan 'Kelas'.",
      400,
      [
        {
          field: "file",
          issue:
            "Gunakan template resmi dengan kolom Nama Lengkap, Kelas, Nomor Induk / NIS, Jenis Kelamin.",
        },
      ]
    );
  }

  const rows: ParsedStudentImportRow[] = [];
  const totalRows = worksheet.rowCount;

  for (let rowIndex = 2; rowIndex <= totalRows; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex);
    const fullName = extractCellText(row.getCell(fullNameCol).value);
    const classroomName = extractCellText(row.getCell(classroomCol).value);
    const studentNumber =
      studentNumberCol > 0 ? extractCellText(row.getCell(studentNumberCol).value) : "";
    const genderRaw = genderCol > 0 ? extractCellText(row.getCell(genderCol).value) : "";

    const isBlankRow =
      fullName.length === 0 &&
      classroomName.length === 0 &&
      studentNumber.length === 0 &&
      genderRaw.length === 0;
    if (isBlankRow) {
      continue;
    }

    rows.push({
      row_number: rowIndex,
      full_name: fullName,
      classroom_name: classroomName,
      student_number: studentNumber.length > 0 ? studentNumber : null,
      gender_raw: genderRaw.length > 0 ? genderRaw : null,
    });

    if (rows.length > MAX_STUDENT_IMPORT_ROWS) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        `Jumlah baris melebihi batas maksimal ${MAX_STUDENT_IMPORT_ROWS} siswa per unggahan.`,
        422
      );
    }
  }

  if (rows.length === 0) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Tidak ada baris data siswa yang ditemukan pada file unggahan.",
      400
    );
  }

  return rows;
}
