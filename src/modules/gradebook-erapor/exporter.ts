import ExcelJS from "exceljs";
import { escapeExcelFormulaCell } from "../../lib/excel";
import { sanitizePlainText } from "../../lib/sanitize";
import type { VerifiedStaffContext } from "../identity-tenant/session-guard";
import type { GradebookExportFormat, GradebookExportQueryInput } from "./schemas";
import { getGradebookGrid, type GradebookGridResponse } from "./service";

export const GRADEBOOK_XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function addEraporSheet(workbook: ExcelJS.Workbook, grid: GradebookGridResponse): void {
  const sheet = workbook.addWorksheet("Impor e-Rapor", {
    views: [{ state: "frozen", ySplit: 7 }],
  });

  sheet.addRow(["Sekolah", escapeExcelFormulaCell(grid.school.name)]);
  sheet.addRow(["Kelas", escapeExcelFormulaCell(grid.classroom.name)]);
  sheet.addRow([
    "Mata Pelajaran",
    escapeExcelFormulaCell(`${grid.subject.name} (${grid.subject.code})`),
  ]);
  sheet.addRow([
    "Tahun Ajaran / Semester",
    escapeExcelFormulaCell(`${grid.academic_year.label} - Semester ${grid.semester}`),
  ]);
  sheet.addRow(["KKTP", grid.kktp_threshold]);
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    "No",
    "NIS / NISN",
    "Nama Siswa",
    "Nilai Akhir",
    "Status KKTP",
    "Deskripsi Capaian Kompetensi",
  ]);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEFF6FF" },
  };

  sheet.getColumn(1).width = 8;
  sheet.getColumn(2).width = 20;
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(3).width = 32;
  sheet.getColumn(4).width = 14;
  sheet.getColumn(5).width = 16;
  sheet.getColumn(6).width = 64;

  grid.students.forEach((student, idx) => {
    sheet.addRow([
      idx + 1,
      escapeExcelFormulaCell(student.student_number ?? "-"),
      escapeExcelFormulaCell(student.full_name),
      student.weighted_average !== null ? student.weighted_average : "",
      escapeExcelFormulaCell(student.kktp_status),
      escapeExcelFormulaCell(student.competency_description),
    ]);
  });
}

function addFullRecapSheets(workbook: ExcelJS.Workbook, grid: GradebookGridResponse): void {
  const sheet = workbook.addWorksheet("Rekap Buku Nilai", {
    views: [{ state: "frozen", ySplit: 7, xSplit: 3 }],
  });

  sheet.addRow(["Sekolah", escapeExcelFormulaCell(grid.school.name)]);
  sheet.addRow(["Kelas", escapeExcelFormulaCell(grid.classroom.name)]);
  sheet.addRow([
    "Mata Pelajaran",
    escapeExcelFormulaCell(`${grid.subject.name} (${grid.subject.code})`),
  ]);
  sheet.addRow([
    "Tahun Ajaran / Semester",
    escapeExcelFormulaCell(`${grid.academic_year.label} - Semester ${grid.semester}`),
  ]);
  sheet.addRow(["KKTP", grid.kktp_threshold]);
  sheet.addRow([]);

  const dynamicHeaders = grid.columns.map((col) =>
    escapeExcelFormulaCell(`${col.title} (${col.category}, Bobot ${col.weight})`)
  );

  const headerRow = sheet.addRow([
    "No",
    "NIS / NISN",
    "Nama Siswa",
    ...dynamicHeaders,
    "Nilai Akhir",
    "Status KKTP",
    "Hadir",
    "Sakit",
    "Izin",
    "Alpa",
    "Kehadiran (%)",
    "Deskripsi Capaian Kompetensi",
  ]);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEFF6FF" },
  };

  sheet.getColumn(1).width = 8;
  sheet.getColumn(2).width = 20;
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(3).width = 30;

  const baseDynamicOffset = 4;
  grid.columns.forEach((_, idx) => {
    sheet.getColumn(baseDynamicOffset + idx).width = 22;
  });

  const tailOffset = baseDynamicOffset + grid.columns.length;
  sheet.getColumn(tailOffset).width = 14;
  sheet.getColumn(tailOffset + 1).width = 16;
  sheet.getColumn(tailOffset + 2).width = 10;
  sheet.getColumn(tailOffset + 3).width = 10;
  sheet.getColumn(tailOffset + 4).width = 10;
  sheet.getColumn(tailOffset + 5).width = 10;
  sheet.getColumn(tailOffset + 6).width = 14;
  sheet.getColumn(tailOffset + 7).width = 60;

  grid.students.forEach((student, idx) => {
    const colValues = grid.columns.map((col) => {
      const entry = student.entries_by_column_id[col.id];
      return entry && entry.score !== null ? entry.score : "";
    });

    sheet.addRow([
      idx + 1,
      escapeExcelFormulaCell(student.student_number ?? "-"),
      escapeExcelFormulaCell(student.full_name),
      ...colValues,
      student.weighted_average !== null ? student.weighted_average : "",
      escapeExcelFormulaCell(student.kktp_status),
      student.attendance_summary.hadir,
      student.attendance_summary.sakit,
      student.attendance_summary.izin,
      student.attendance_summary.alpa,
      student.attendance_summary.attendance_pct !== null
        ? student.attendance_summary.attendance_pct
        : "",
      escapeExcelFormulaCell(student.competency_description),
    ]);
  });

  const avgRow = sheet.addRow([
    "",
    "",
    "Rata-Rata Kelas",
    ...grid.columns.map((col) => (col.class_average !== null ? col.class_average : "")),
    grid.summary.class_average !== null ? grid.summary.class_average : "",
    escapeExcelFormulaCell(`${grid.summary.tuntas_count}/${grid.summary.total_students} Tuntas`),
    "",
    "",
    "",
    "",
    "",
    grid.summary.pass_rate_pct !== null
      ? escapeExcelFormulaCell(`Ketuntasan kelas ${grid.summary.pass_rate_pct.toFixed(2)}%`)
      : "",
  ]);
  avgRow.font = { bold: true };

  // Include clean e-Rapor import sheet as Sheet 2
  addEraporSheet(workbook, grid);

  // Include cell notes sheet when any notes exist
  const notesRows: Array<{
    studentNumber: string;
    fullName: string;
    colTitle: string;
    score: number | "";
    notes: string;
  }> = [];

  for (const student of grid.students) {
    for (const col of grid.columns) {
      const entry = student.entries_by_column_id[col.id];
      if (entry?.notes) {
        notesRows.push({
          studentNumber: student.student_number ?? "-",
          fullName: student.full_name,
          colTitle: col.title,
          score: entry.score !== null ? entry.score : "",
          notes: entry.notes,
        });
      }
    }
  }

  if (notesRows.length > 0) {
    const notesSheet = workbook.addWorksheet("Catatan Penilaian", {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    notesSheet.columns = [
      { header: "No", key: "no", width: 8 },
      { header: "NIS / NISN", key: "nis", width: 20 },
      { header: "Nama Siswa", key: "name", width: 30 },
      { header: "Kolom Penilaian", key: "col", width: 28 },
      { header: "Nilai", key: "score", width: 12 },
      { header: "Catatan Guru", key: "notes", width: 48 },
    ];
    notesSheet.getRow(1).font = { bold: true };
    notesSheet.getColumn(2).numFmt = "@";

    notesRows.forEach((item, idx) => {
      notesSheet.addRow({
        no: idx + 1,
        nis: escapeExcelFormulaCell(item.studentNumber),
        name: escapeExcelFormulaCell(item.fullName),
        col: escapeExcelFormulaCell(item.colTitle),
        score: item.score,
        notes: escapeExcelFormulaCell(item.notes),
      });
    });
  }
}

/**
 * Builds an ExcelJS `.xlsx` buffer for `erapor` or `full`/`full_recap` formats (`FR-015`, `SEC-004`).
 * Every string cell is neutralized through `escapeExcelFormulaCell` against leading `=`, `+`, `-`, `@`.
 */
export async function buildGradebookXlsxBuffer(
  grid: GradebookGridResponse,
  format: GradebookExportFormat
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LokaAjar";
  workbook.created = new Date();

  if (format === "erapor") {
    addEraporSheet(workbook, grid);
  } else {
    addFullRecapSheets(workbook, grid);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildGradebookExportFilename(
  grid: GradebookGridResponse,
  format: GradebookExportFormat
): string {
  const clean = (val: string) =>
    sanitizePlainText(val)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);

  const prefix = format === "erapor" ? "erapor" : "buku-nilai";
  const cls = clean(grid.classroom.name) || "kelas";
  const sub = clean(grid.subject.code || grid.subject.name) || "mapel";
  return `${prefix}-${cls}-${sub}-sem${grid.semester}.xlsx`;
}

export async function exportGradebookWorkbook(
  context: VerifiedStaffContext,
  query: GradebookExportQueryInput
): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const grid = await getGradebookGrid(context, {
    classroom_id: query.classroom_id,
    subject_id: query.subject_id,
    academic_year_id: query.academic_year_id,
    semester: query.semester,
  });

  const buffer = await buildGradebookXlsxBuffer(grid, query.format);
  return {
    buffer,
    filename: buildGradebookExportFilename(grid, query.format),
    mimeType: GRADEBOOK_XLSX_MIME_TYPE,
  };
}
