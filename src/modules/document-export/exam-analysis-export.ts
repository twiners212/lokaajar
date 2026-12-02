import ExcelJS from "exceljs";
import pdfmake from "pdfmake";
import type { Column, Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type {
  ExamItemMetricJson,
  ItemDifficultyCategory,
  ItemDiscriminationCategory,
  ItemRecommendation,
  QuestionType,
  ReliabilityMethod,
} from "../../db/schema/types";
import { escapeExcelFormulaCell } from "../../lib/excel";
import { detectMagicBytesFileType } from "../../lib/storage";
import type { getExamSessionAnalysis } from "../psychometrics-ctt/service";
import { ensurePdfMakeConfigured, PDF_MARGIN_20MM_PT } from "./pdf-exporter";
import { sanitizeExportLine } from "./types";

export const EXAM_ANALYSIS_EXPORT_FORMATS = ["pdf", "xlsx"] as const;
export type ExamAnalysisExportFormat = (typeof EXAM_ANALYSIS_EXPORT_FORMATS)[number];

export const EXAM_ANALYSIS_MIME_TYPES: Record<ExamAnalysisExportFormat, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export type HydratedExamSessionAnalysis = Awaited<ReturnType<typeof getExamSessionAnalysis>>;

export interface ExamAnalysisExportSchoolMeta {
  name: string;
  address: string | null;
  npsn: string | null;
  principal_name: string | null;
  principal_nip: string | null;
  teacher_name: string | null;
  teacher_nip: string | null;
  logoBytes: Uint8Array | null;
}

export interface ExamAnalysisExportInput {
  school: ExamAnalysisExportSchoolMeta;
  data: HydratedExamSessionAnalysis;
  orientation?: "portrait" | "landscape";
}

const PDF_COLORS = {
  accent: "#1E40AF",
  ink: "#0F172A",
  body: "#1E293B",
  muted: "#475569",
  border: "#CBD5E1",
  headerFill: "#EFF6FF",
  altFill: "#F8FAFC",
  warnFill: "#FFFBEB",
  warnBorder: "#F59E0B",
  warnInk: "#92400E",
  successInk: "#047857",
  dangerInk: "#B91C1C",
} as const;

const GRID_LAYOUT = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => PDF_COLORS.border,
  vLineColor: () => PDF_COLORS.border,
  paddingLeft: () => 5,
  paddingRight: () => 5,
  paddingTop: () => 4,
  paddingBottom: () => 4,
} as const;

const PORTRAIT_CONTENT_WIDTH_PT = 481;
const LANDSCAPE_CONTENT_WIDTH_PT = 728;

export function formatRecommendationLabel(rec: ItemRecommendation): string {
  switch (rec) {
    case "REUSE":
      return "Pakai Lagi";
    case "FIX":
      return "Perbaiki";
    case "REPLACE":
      return "Ganti";
  }
}

export function formatDifficultyLabel(cat: ItemDifficultyCategory): string {
  switch (cat) {
    case "SUKAR":
      return "Sukar";
    case "SEDANG":
      return "Sedang";
    case "MUDAH":
      return "Mudah";
  }
}

export function formatDiscriminationLabel(cat: ItemDiscriminationCategory): string {
  switch (cat) {
    case "BAIK":
      return "Baik";
    case "CUKUP":
      return "Cukup";
    case "REVISI_BURUK":
      return "Revisi/Buruk";
  }
}

export function formatQuestionTypeLabel(qType: QuestionType): string {
  switch (qType) {
    case "MCQ":
      return "PG";
    case "SHORT_ANSWER":
      return "Isian";
    case "MATCHING":
      return "Jodoh";
    case "ESSAY":
      return "Esai";
  }
}

export function formatReliabilityMethodLabel(method: ReliabilityMethod): string {
  return method === "KR20" ? "KR-20" : "Cronbach's Alpha";
}

function formatDistractorSummary(item: ExamItemMetricJson): string {
  if (item.question_type !== "MCQ" || !item.distractors || item.distractors.length === 0) {
    return "-";
  }
  return item.distractors
    .map((d) => {
      const marker = d.is_correct ? "*" : d.is_effective_distractor === false ? "!" : "";
      return `${d.key}${marker}:${d.selection_pct.toFixed(0)}%`;
    })
    .join(" ");
}

function formatDecimal(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return "-";
  }
  return value.toFixed(digits);
}

function buildLetterhead(
  school: ExamAnalysisExportSchoolMeta,
  logoBytes: Uint8Array | null,
  logoType: "png" | "jpg" | null,
  contentWidth: number
): Content[] {
  const schoolName = sanitizeExportLine(school.name, "Satuan Pendidikan").toUpperCase();
  const metaParts = [
    sanitizeExportLine(school.address, ""),
    school.npsn ? `NPSN: ${sanitizeExportLine(school.npsn, "")}` : "",
  ].filter((part) => part.length > 0);

  const textStack = [
    {
      text: schoolName,
      fontSize: 13,
      bold: true,
      color: PDF_COLORS.ink,
      alignment: "center" as const,
    },
    ...(metaParts.length > 0
      ? [
          {
            text: metaParts.join(" | "),
            fontSize: 8.5,
            color: PDF_COLORS.muted,
            alignment: "center" as const,
            margin: [0, 2, 0, 0] as [number, number, number, number],
          },
        ]
      : []),
  ];

  const headerBlock: Content =
    logoBytes && logoType
      ? {
          columns: [
            {
              image: `data:${logoType === "png" ? "image/png" : "image/jpeg"};base64,${Buffer.from(
                logoBytes
              ).toString("base64")}`,
              fit: [44, 44],
              width: 52,
            },
            { stack: textStack, width: "*" } satisfies Column,
          ],
          columnGap: 10,
          margin: [0, 0, 0, 6],
        }
      : { stack: textStack, margin: [0, 0, 0, 6] };

  const divider: Content = {
    canvas: [
      {
        type: "line",
        x1: 0,
        y1: 0,
        x2: contentWidth,
        y2: 0,
        lineWidth: 1.5,
        lineColor: PDF_COLORS.ink,
      },
      {
        type: "line",
        x1: 0,
        y1: 2.5,
        x2: contentWidth,
        y2: 2.5,
        lineWidth: 0.5,
        lineColor: PDF_COLORS.ink,
      },
    ],
    margin: [0, 0, 0, 10],
  };

  return [headerBlock, divider];
}

function buildSignatureBlock(school: ExamAnalysisExportSchoolMeta): Content {
  const principalName = sanitizeExportLine(school.principal_name, "__________________________");
  const principalNip = sanitizeExportLine(school.principal_nip, "-");
  const teacherName = sanitizeExportLine(school.teacher_name, "Guru Mata Pelajaran");
  const teacherNip = sanitizeExportLine(school.teacher_nip, "-");

  const makeCol = (topLabel: string, roleTitle: string, name: string, nip: string): Column => ({
    width: "50%",
    alignment: "center",
    stack: [
      { text: topLabel, fontSize: 9.5, color: PDF_COLORS.body },
      { text: roleTitle, fontSize: 9.5, bold: true, color: PDF_COLORS.ink, margin: [0, 2, 0, 36] },
      { text: name, fontSize: 9.5, bold: true, decoration: "underline", color: PDF_COLORS.ink },
      { text: `NIP / ID: ${nip}`, fontSize: 8.5, color: PDF_COLORS.muted, margin: [0, 2, 0, 0] },
    ],
  });

  return {
    unbreakable: true,
    margin: [0, 16, 0, 0],
    columns: [
      makeCol("Mengetahui,", "Kepala Sekolah", principalName, principalNip),
      makeCol("Penyusun Analisis,", "Guru Mata Pelajaran", teacherName, teacherNip),
    ],
  };
}

function buildAnalysisPdfDefinition(
  input: ExamAnalysisExportInput,
  includeLogoImage: boolean
): TDocumentDefinitions {
  const isLandscape = input.orientation !== "portrait";
  const contentWidth = isLandscape ? LANDSCAPE_CONTENT_WIDTH_PT : PORTRAIT_CONTENT_WIDTH_PT;

  const rawBytes = includeLogoImage ? input.school.logoBytes : null;
  const detected = rawBytes && rawBytes.byteLength > 0 ? detectMagicBytesFileType(rawBytes) : null;
  const validLogoType = detected === "png" || detected === "jpg" ? detected : null;
  const validLogoBytes = validLogoType ? rawBytes : null;

  const { exam_session: session, analysis } = input.data;
  const { topic_mastery: topicMastery } = analysis;

  const metaRows: TableCell[][] = [
    [
      { text: "Sesi Ujian", bold: true, fontSize: 8.5, fillColor: PDF_COLORS.altFill },
      { text: sanitizeExportLine(session.title, "-"), fontSize: 8.5 },
      { text: "Kelas / Mapel", bold: true, fontSize: 8.5, fillColor: PDF_COLORS.altFill },
      {
        text: `${sanitizeExportLine(session.classroom_name, "-")} / ${sanitizeExportLine(session.subject_name, "-")}`,
        fontSize: 8.5,
      },
    ],
    [
      { text: "KKTP", bold: true, fontSize: 8.5, fillColor: PDF_COLORS.altFill },
      { text: formatDecimal(session.kktp_threshold), fontSize: 8.5 },
      { text: "Dihitung Pada", bold: true, fontSize: 8.5, fillColor: PDF_COLORS.altFill },
      { text: sanitizeExportLine(analysis.computed_at, "-"), fontSize: 8.5 },
    ],
  ];

  const summaryTable: Content = {
    table: {
      dontBreakRows: true,
      headerRows: 1,
      widths: ["14%", "14%", "14%", "14%", "18%", "26%"],
      body: [
        [
          {
            text: "Peserta (N)",
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
          {
            text: "Rata-Rata",
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
          {
            text: "Tertinggi",
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
          {
            text: "Terendah",
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
          {
            text: "Ketuntasan KKTP",
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
          {
            text: `Reliabilitas (${formatReliabilityMethodLabel(analysis.reliability_method)})`,
            bold: true,
            fontSize: 8.5,
            color: PDF_COLORS.accent,
            fillColor: PDF_COLORS.headerFill,
            alignment: "center",
          },
        ],
        [
          { text: String(analysis.sample_size_n), fontSize: 9.5, bold: true, alignment: "center" },
          {
            text: formatDecimal(analysis.mean_score),
            fontSize: 9.5,
            bold: true,
            alignment: "center",
          },
          {
            text: formatDecimal(analysis.highest_score),
            fontSize: 9.5,
            bold: true,
            alignment: "center",
          },
          {
            text: formatDecimal(analysis.lowest_score),
            fontSize: 9.5,
            bold: true,
            alignment: "center",
          },
          {
            text: analysis.pass_rate_pct !== null ? `${analysis.pass_rate_pct.toFixed(2)}%` : "-",
            fontSize: 9.5,
            bold: true,
            alignment: "center",
          },
          {
            text: `${analysis.reliability_coeff.toFixed(4)} (${analysis.reliability_predicate})`,
            fontSize: 9.5,
            bold: true,
            alignment: "center",
          },
        ],
      ],
    },
    layout: GRID_LAYOUT,
    margin: [0, 0, 0, 8],
  };

  const content: Content[] = [
    ...buildLetterhead(input.school, validLogoBytes, validLogoType, contentWidth),
    {
      text: "LAPORAN ANALISIS BUTIR SOAL (CTT) & KETUNTASAN KKTP",
      fontSize: 12,
      bold: true,
      color: PDF_COLORS.ink,
      alignment: "center",
      margin: [0, 0, 0, 8],
    },
    {
      table: {
        dontBreakRows: true,
        widths: ["16%", "34%", "16%", "34%"],
        body: metaRows,
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 8],
    },
    summaryTable,
  ];

  if (analysis.small_sample_warning && analysis.small_sample_warning_message) {
    content.push({
      table: {
        dontBreakRows: true,
        widths: ["*"],
        body: [
          [
            {
              text: `Catatan Statistik: ${sanitizeExportLine(analysis.small_sample_warning_message, "")}`,
              fontSize: 8.5,
              bold: true,
              color: PDF_COLORS.warnInk,
              fillColor: PDF_COLORS.warnFill,
            },
          ],
        ],
      },
      layout: {
        hLineWidth: () => 0.8,
        vLineWidth: () => 0.8,
        hLineColor: () => PDF_COLORS.warnBorder,
        vLineColor: () => PDF_COLORS.warnBorder,
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 4,
        paddingBottom: () => 4,
      },
      margin: [0, 0, 0, 8],
    });
  }

  // Item Analysis Table
  content.push({
    text: "A. Analisis Butir Soal (Classical Test Theory)",
    fontSize: 10.5,
    bold: true,
    color: PDF_COLORS.accent,
    margin: [0, 4, 0, 4],
  });

  if (analysis.items_metrics.length === 0) {
    content.push({
      text: "Belum ada butir soal pada sesi ujian ini.",
      fontSize: 9,
      color: PDF_COLORS.muted,
      margin: [0, 0, 0, 8],
    });
  } else {
    const itemRows: TableCell[][] = [
      [
        {
          text: "#",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Topik",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
        },
        {
          text: "Tipe",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Kesukaran (P)",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Daya Beda (D)",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Pengecoh (*=Kunci, !=<5%)",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
        },
        {
          text: "Rekomendasi",
          bold: true,
          fontSize: 8,
          color: PDF_COLORS.accent,
          fillColor: PDF_COLORS.headerFill,
          alignment: "center",
        },
      ],
      ...analysis.items_metrics.map((item) => {
        const recColor =
          item.recommendation === "REUSE"
            ? PDF_COLORS.successInk
            : item.recommendation === "REPLACE"
              ? PDF_COLORS.dangerInk
              : PDF_COLORS.warnInk;

        return [
          { text: String(item.order_index), fontSize: 8, alignment: "center" as const },
          { text: sanitizeExportLine(item.topic_tag, "-"), fontSize: 8 },
          {
            text: formatQuestionTypeLabel(item.question_type),
            fontSize: 8,
            alignment: "center" as const,
          },
          {
            text: `${item.difficulty_p.toFixed(2)} (${formatDifficultyLabel(item.difficulty_category)})`,
            fontSize: 8,
            alignment: "center" as const,
          },
          {
            text: `${item.discrimination_d.toFixed(2)} (${formatDiscriminationLabel(item.discrimination_category)})`,
            fontSize: 8,
            alignment: "center" as const,
          },
          { text: formatDistractorSummary(item), fontSize: 7.5 },
          {
            text: formatRecommendationLabel(item.recommendation),
            fontSize: 8,
            bold: true,
            color: recColor,
            alignment: "center" as const,
          },
        ];
      }),
    ];

    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ["5%", "20%", "8%", "15%", "16%", "23%", "13%"],
        body: itemRows,
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 10],
    });
  }

  // KKTP Mastery Summary
  content.push({
    text: "B. Penguasaan Materi & Daftar Tuntas / Remedial KKTP",
    fontSize: 10.5,
    bold: true,
    color: PDF_COLORS.accent,
    margin: [0, 4, 0, 4],
  });

  if (topicMastery.topics.length > 0) {
    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ["38%", "14%", "12%", "16%", "10%", "10%"],
        body: [
          [
            {
              text: "Topik / Materi",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
            },
            {
              text: "Jml Soal",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Bobot",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Rata2 Penguasaan",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Tuntas",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Remedial",
              bold: true,
              fontSize: 8,
              color: PDF_COLORS.accent,
              fillColor: PDF_COLORS.headerFill,
              alignment: "center",
            },
          ],
          ...topicMastery.topics.map((t) => [
            { text: sanitizeExportLine(t.topic_tag, "-"), fontSize: 8 },
            { text: String(t.question_count), fontSize: 8, alignment: "center" as const },
            { text: t.total_weight.toFixed(2), fontSize: 8, alignment: "center" as const },
            {
              text: t.avg_mastery_pct !== null ? `${t.avg_mastery_pct.toFixed(2)}%` : "-",
              fontSize: 8,
              alignment: "center" as const,
            },
            {
              text: String(t.mastered_student_count),
              fontSize: 8,
              alignment: "center" as const,
            },
            {
              text: String(t.remedial_student_count),
              fontSize: 8,
              alignment: "center" as const,
            },
          ]),
        ],
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 8],
    });
  }

  const kktpRows: TableCell[][] = [
    [
      {
        text: "No",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
        alignment: "center",
      },
      {
        text: "Nama Siswa",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
      },
      {
        text: "NIS / ID",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
      },
      {
        text: "Nilai Akhir",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
        alignment: "center",
      },
      {
        text: "Status KKTP",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
        alignment: "center",
      },
      {
        text: "Topik Belum Dikuasai (Remedial)",
        bold: true,
        fontSize: 8,
        color: PDF_COLORS.accent,
        fillColor: PDF_COLORS.headerFill,
      },
    ],
  ];

  const combinedKktpStudents = [
    ...topicMastery.remedial_students.map((s) => ({ ...s, status: "REMEDIAL" as const })),
    ...topicMastery.tuntas_students.map((s) => ({ ...s, status: "TUNTAS" as const })),
  ];

  combinedKktpStudents.forEach((student, idx) => {
    kktpRows.push([
      { text: String(idx + 1), fontSize: 8, alignment: "center" },
      { text: sanitizeExportLine(student.full_name, "-"), fontSize: 8, bold: true },
      { text: sanitizeExportLine(student.student_number, "-"), fontSize: 8 },
      { text: student.final_score_100.toFixed(2), fontSize: 8, alignment: "center" },
      {
        text: student.status,
        fontSize: 8,
        bold: true,
        color: student.status === "TUNTAS" ? PDF_COLORS.successInk : PDF_COLORS.dangerInk,
        alignment: "center",
      },
      {
        text:
          student.unmastered_topics.length > 0
            ? student.unmastered_topics.map((t) => sanitizeExportLine(t, "")).join(", ")
            : "-",
        fontSize: 8,
      },
    ]);
  });

  if (combinedKktpStudents.length === 0) {
    content.push({
      text: "Belum ada peserta dengan nilai akhir terhitung untuk pengelompokan KKTP.",
      fontSize: 9,
      color: PDF_COLORS.muted,
      margin: [0, 0, 0, 6],
    });
  } else {
    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ["6%", "26%", "14%", "11%", "12%", "31%"],
        body: kktpRows,
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 8],
    });
  }

  if (topicMastery.pending_essay_students.length > 0) {
    content.push({
      text: `Menunggu Penilaian Esai Manual (${topicMastery.pending_essay_students.length} siswa): ${topicMastery.pending_essay_students
        .map(
          (s) => `${sanitizeExportLine(s.full_name, "Siswa")} (Auto: ${s.auto_score.toFixed(2)})`
        )
        .join(", ")}.`,
      fontSize: 8.5,
      color: PDF_COLORS.warnInk,
      margin: [0, 0, 0, 6],
    });
  }

  content.push(buildSignatureBlock(input.school));

  return {
    info: {
      title: `Analisis CTT - ${sanitizeExportLine(session.title, "Sesi Ujian")}`,
      author: sanitizeExportLine(input.school.name, "LokaAjar"),
      creator: "LokaAjar",
      producer: "LokaAjar Psychometrics CTT",
    },
    pageSize: "A4",
    pageOrientation: isLandscape ? "landscape" : "portrait",
    pageMargins: [PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT],
    defaultStyle: {
      font: "Helvetica",
      fontSize: 9,
      color: PDF_COLORS.body,
      lineHeight: 1.25,
    },
    footer: (currentPage, pageCount) => ({
      margin: [PDF_MARGIN_20MM_PT, 6, PDF_MARGIN_20MM_PT, 0],
      columns: [
        {
          text: `${sanitizeExportLine(input.school.name, "LokaAjar")} | ${sanitizeExportLine(session.title, "")}`,
          fontSize: 7.5,
          color: PDF_COLORS.muted,
          alignment: "left",
        },
        {
          text: `Halaman ${currentPage} dari ${pageCount}`,
          fontSize: 7.5,
          color: PDF_COLORS.muted,
          alignment: "right",
        },
      ],
    }),
    content,
  };
}

/**
 * Generates an A4 letterhead PDF for deterministic CTT Psychometrics & KKTP Mastery (`FR-014`).
 */
export async function generateExamAnalysisPdf(input: ExamAnalysisExportInput): Promise<Buffer> {
  ensurePdfMakeConfigured();

  if (input.school.logoBytes && input.school.logoBytes.byteLength > 0) {
    try {
      const defWithLogo = buildAnalysisPdfDefinition(input, true);
      return await pdfmake.createPdf(defWithLogo).getBuffer();
    } catch {
      // Fallback to text-only letterhead if image fails decoding
    }
  }

  const defWithoutLogo = buildAnalysisPdfDefinition(input, false);
  return pdfmake.createPdf(defWithoutLogo).getBuffer();
}

/**
 * Generates a 3-sheet `.xlsx` workbook (`Ringkasan & KKTP`, `Analisis Butir Soal`, `Remedial & Pengayaan`)
 * with every string cell escaped via `escapeExcelFormulaCell` (`SEC-004`).
 */
export async function generateExamAnalysisXlsx(input: ExamAnalysisExportInput): Promise<Buffer> {
  const { school, data } = input;
  const { exam_session: session, analysis } = data;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LokaAjar";
  workbook.created = new Date();

  // Sheet 1: Ringkasan & KKTP
  const summarySheet = workbook.addWorksheet("Ringkasan & KKTP", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  summarySheet.columns = [
    { header: "Parameter / Topik", key: "label", width: 34 },
    { header: "Nilai / Soal", key: "v1", width: 22 },
    { header: "Bobot / Keterangan", key: "v2", width: 24 },
    { header: "Rata-Rata Penguasaan (%)", key: "v3", width: 24 },
    { header: "Siswa Tuntas", key: "v4", width: 16 },
    { header: "Siswa Remedial", key: "v5", width: 16 },
  ];
  summarySheet.getRow(1).font = { bold: true };

  const metaPairs: Array<[string, string | number]> = [
    ["Sekolah", escapeExcelFormulaCell(school.name)],
    ["Sesi Ujian", escapeExcelFormulaCell(session.title)],
    ["Kelas", escapeExcelFormulaCell(session.classroom_name)],
    ["Mata Pelajaran", escapeExcelFormulaCell(session.subject_name)],
    ["KKTP", session.kktp_threshold],
    ["Jumlah Peserta (N)", analysis.sample_size_n],
    ["Rata-Rata Nilai", analysis.mean_score ?? "-"],
    ["Nilai Tertinggi", analysis.highest_score ?? "-"],
    ["Nilai Terendah", analysis.lowest_score ?? "-"],
    ["Ketuntasan KKTP (%)", analysis.pass_rate_pct ?? "-"],
    [
      "Reliabilitas",
      escapeExcelFormulaCell(
        `${analysis.reliability_coeff.toFixed(4)} (${formatReliabilityMethodLabel(analysis.reliability_method)} - ${analysis.reliability_predicate})`
      ),
    ],
    [
      "Catatan Sampel",
      escapeExcelFormulaCell(
        analysis.small_sample_warning && analysis.small_sample_warning_message
          ? analysis.small_sample_warning_message
          : "Ukuran sampel memadai (N >= 15)."
      ),
    ],
  ];

  for (const [label, value] of metaPairs) {
    summarySheet.addRow({
      label: escapeExcelFormulaCell(label),
      v1: typeof value === "number" ? value : escapeExcelFormulaCell(value),
    });
  }

  summarySheet.addRow({});
  const topicHeaderRow = summarySheet.addRow({
    label: "Topik / Materi",
    v1: "Jumlah Soal",
    v2: "Total Bobot",
    v3: "Rata-Rata Penguasaan (%)",
    v4: "Siswa Tuntas",
    v5: "Siswa Remedial",
  });
  topicHeaderRow.font = { bold: true };

  for (const topic of analysis.topic_mastery.topics) {
    summarySheet.addRow({
      label: escapeExcelFormulaCell(topic.topic_tag),
      v1: topic.question_count,
      v2: topic.total_weight,
      v3: topic.avg_mastery_pct ?? "-",
      v4: topic.mastered_student_count,
      v5: topic.remedial_student_count,
    });
  }

  // Sheet 2: Analisis Butir Soal
  const itemsSheet = workbook.addWorksheet("Analisis Butir Soal", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  itemsSheet.columns = [
    { header: "No", key: "no", width: 8 },
    { header: "Topik", key: "topic", width: 24 },
    { header: "Tipe Soal", key: "qtype", width: 14 },
    { header: "Bobot", key: "weight", width: 10 },
    { header: "Indeks P", key: "p", width: 12 },
    { header: "Kategori P", key: "p_cat", width: 14 },
    { header: "Daya Beda D", key: "d", width: 12 },
    { header: "Kategori D", key: "d_cat", width: 16 },
    { header: "Rasio Atas", key: "upper", width: 12 },
    { header: "Rasio Bawah", key: "lower", width: 12 },
    { header: "Tidak Menjawab (%)", key: "unanswered", width: 18 },
    { header: "Distribusi Pengecoh", key: "distractors", width: 32 },
    { header: "Pengecoh < 5%", key: "ineffective", width: 18 },
    { header: "Rekomendasi", key: "rec", width: 14 },
    { header: "Alasan Rekomendasi", key: "reasons", width: 46 },
  ];
  itemsSheet.getRow(1).font = { bold: true };

  for (const item of analysis.items_metrics) {
    itemsSheet.addRow({
      no: item.order_index,
      topic: escapeExcelFormulaCell(item.topic_tag),
      qtype: escapeExcelFormulaCell(formatQuestionTypeLabel(item.question_type)),
      weight: item.weight,
      p: item.difficulty_p,
      p_cat: escapeExcelFormulaCell(formatDifficultyLabel(item.difficulty_category)),
      d: item.discrimination_d,
      d_cat: escapeExcelFormulaCell(formatDiscriminationLabel(item.discrimination_category)),
      upper: item.upper_correct_ratio,
      lower: item.lower_correct_ratio,
      unanswered: item.unanswered_pct,
      distractors: escapeExcelFormulaCell(formatDistractorSummary(item)),
      ineffective: escapeExcelFormulaCell(
        item.ineffective_distractor_keys && item.ineffective_distractor_keys.length > 0
          ? item.ineffective_distractor_keys.join(", ")
          : "-"
      ),
      rec: escapeExcelFormulaCell(formatRecommendationLabel(item.recommendation)),
      reasons: escapeExcelFormulaCell(item.recommendation_reasons.join("; ")),
    });
  }

  // Sheet 3: Remedial & Pengayaan
  const kktpSheet = workbook.addWorksheet("Remedial & Pengayaan", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  kktpSheet.columns = [
    { header: "No", key: "no", width: 8 },
    { header: "Nama Siswa", key: "full_name", width: 30 },
    { header: "NIS / ID", key: "student_number", width: 20 },
    { header: "Nilai Akhir", key: "final_score", width: 14 },
    { header: "Status KKTP", key: "status", width: 18 },
    { header: "Topik Dikuasai", key: "mastered", width: 34 },
    { header: "Topik Belum Dikuasai", key: "unmastered", width: 34 },
  ];
  kktpSheet.getRow(1).font = { bold: true };
  kktpSheet.getColumn(3).numFmt = "@";

  let rowIdx = 1;
  for (const student of analysis.topic_mastery.tuntas_students) {
    kktpSheet.addRow({
      no: rowIdx,
      full_name: escapeExcelFormulaCell(student.full_name),
      student_number: escapeExcelFormulaCell(student.student_number ?? "-"),
      final_score: student.final_score_100,
      status: "TUNTAS",
      mastered: escapeExcelFormulaCell(
        student.mastered_topics.length > 0 ? student.mastered_topics.join(", ") : "-"
      ),
      unmastered: "-",
    });
    rowIdx += 1;
  }

  for (const student of analysis.topic_mastery.remedial_students) {
    kktpSheet.addRow({
      no: rowIdx,
      full_name: escapeExcelFormulaCell(student.full_name),
      student_number: escapeExcelFormulaCell(student.student_number ?? "-"),
      final_score: student.final_score_100,
      status: "REMEDIAL",
      mastered: escapeExcelFormulaCell(
        student.mastered_topics.length > 0 ? student.mastered_topics.join(", ") : "-"
      ),
      unmastered: escapeExcelFormulaCell(
        student.unmastered_topics.length > 0 ? student.unmastered_topics.join(", ") : "-"
      ),
    });
    rowIdx += 1;
  }

  for (const pending of analysis.topic_mastery.pending_essay_students) {
    kktpSheet.addRow({
      no: rowIdx,
      full_name: escapeExcelFormulaCell(pending.full_name),
      student_number: escapeExcelFormulaCell(pending.student_number ?? "-"),
      final_score: pending.auto_score,
      status: "MENUNGGU_ESAI",
      mastered: "-",
      unmastered: "-",
    });
    rowIdx += 1;
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildExamAnalysisExportFilename(
  sessionTitle: string,
  format: ExamAnalysisExportFormat
): string {
  const slug = sanitizeExportLine(sessionTitle, "analisis-ujian")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `analisis-ctt-${slug || "ujian"}.${format}`;
}
