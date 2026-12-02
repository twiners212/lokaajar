import pdfmake from "pdfmake";
import type { Column, Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type { ExamAttemptStatus, ExamProctorEventType } from "../../db/schema/types";
import { detectMagicBytesFileType } from "../../lib/storage";
import type { ExamPrintDocType } from "../exam-engine/schemas";
import { ensurePdfMakeConfigured, PDF_MARGIN_20MM_PT } from "./pdf-exporter";
import { sanitizeExportLine } from "./types";

export interface ExamPrintParticipantRow {
  student_id: string;
  full_name: string;
  student_number: string | null;
  attempt_status: ExamAttemptStatus;
  strike_count: number;
  total_away_seconds: number;
  submitted_at: string | null;
}

export interface ExamPrintProctorLogRow {
  student_name: string;
  actor_type: string;
  event_type: ExamProctorEventType;
  duration_seconds: number | null;
  note: string | null;
  created_at: string;
}

export interface ExamPrintPdfInput {
  docType: ExamPrintDocType;
  school: {
    name: string;
    address: string | null;
    npsn: string | null;
    principal_name: string | null;
    principal_nip: string | null;
    logoBytes: Uint8Array | null;
  };
  session: {
    id: string;
    title: string;
    event_title: string | null;
    room_label: string | null;
    session_code: string;
    active_token: string | null;
    classroom_name: string;
    subject_name: string;
    proctor_name: string | null;
    proctor_nip: string | null;
    duration_minutes: number;
    scheduled_start_at: string | null;
  };
  participants: readonly ExamPrintParticipantRow[];
  proctorLogs: readonly ExamPrintProctorLogRow[];
  generatedAtIso: string;
}

const COLORS = {
  accent: "#1E40AF",
  ink: "#0F172A",
  body: "#1E293B",
  muted: "#475569",
  border: "#CBD5E1",
  headerFill: "#EFF6FF",
  altFill: "#F8FAFC",
} as const;

const GRID_LAYOUT = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => COLORS.border,
  vLineColor: () => COLORS.border,
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 5,
  paddingBottom: () => 5,
} as const;

function buildLetterhead(
  school: ExamPrintPdfInput["school"],
  logoBytes: Uint8Array | null,
  logoType: "png" | "jpg" | null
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
      color: COLORS.ink,
      alignment: "center" as const,
    },
    ...(metaParts.length > 0
      ? [
          {
            text: metaParts.join(" | "),
            fontSize: 8.5,
            color: COLORS.muted,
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
      { type: "line", x1: 0, y1: 0, x2: 481, y2: 0, lineWidth: 1.5, lineColor: COLORS.ink },
      { type: "line", x1: 0, y1: 2.5, x2: 481, y2: 2.5, lineWidth: 0.5, lineColor: COLORS.ink },
    ],
    margin: [0, 0, 0, 12],
  };

  return [headerBlock, divider];
}

function buildMetadataTable(session: ExamPrintPdfInput["session"]): Content {
  const rows: [string, string][] = [
    ["Acara Ujian", sanitizeExportLine(session.event_title, "Ujian Kelas / Evaluasi")],
    ["Sesi Ujian", sanitizeExportLine(session.title, "-")],
    ["Ruang Ujian", sanitizeExportLine(session.room_label, "Ruang Utama")],
    [
      "Kelas / Mata Pelajaran",
      `${sanitizeExportLine(session.classroom_name, "-")} / ${sanitizeExportLine(session.subject_name, "-")}`,
    ],
    ["Kode Sesi", sanitizeExportLine(session.session_code, "-")],
    ["Durasi", `${session.duration_minutes} menit`],
    ["Pengawas Ruang", sanitizeExportLine(session.proctor_name, "-")],
  ];

  return {
    table: {
      dontBreakRows: true,
      widths: ["28%", "72%"],
      body: rows.map(([label, value]) => [
        { text: label, bold: true, fontSize: 9, color: COLORS.ink, fillColor: COLORS.altFill },
        { text: value, fontSize: 9, color: COLORS.body },
      ]),
    },
    layout: GRID_LAYOUT,
    margin: [0, 0, 0, 12],
  };
}

function buildSignatureBlock(
  school: ExamPrintPdfInput["school"],
  session: ExamPrintPdfInput["session"]
): Content {
  const principalName = sanitizeExportLine(school.principal_name, "__________________________");
  const principalNip = sanitizeExportLine(school.principal_nip, "-");
  const proctorName = sanitizeExportLine(session.proctor_name, "__________________________");
  const proctorNip = sanitizeExportLine(session.proctor_nip, "-");

  const makeCol = (topLabel: string, roleTitle: string, name: string, nip: string): Column => ({
    width: "50%",
    alignment: "center",
    stack: [
      { text: topLabel, fontSize: 9.5, color: COLORS.body },
      { text: roleTitle, fontSize: 9.5, bold: true, color: COLORS.ink, margin: [0, 2, 0, 38] },
      { text: name, fontSize: 9.5, bold: true, decoration: "underline", color: COLORS.ink },
      { text: `NIP / ID: ${nip}`, fontSize: 8.5, color: COLORS.muted, margin: [0, 2, 0, 0] },
    ],
  });

  return {
    unbreakable: true,
    margin: [0, 18, 0, 0],
    columns: [
      makeCol("Mengetahui,", "Kepala Sekolah", principalName, principalNip),
      makeCol("Pelaksana Pengawasan,", "Pengawas Ruang", proctorName, proctorNip),
    ],
  };
}

function formatAttemptStatusId(status: ExamAttemptStatus): string {
  switch (status) {
    case "SUBMITTED":
      return "Hadir (Selesai)";
    case "IN_PROGRESS":
      return "Hadir (Mengerjakan)";
    case "LOCKED":
      return "Hadir (Terkunci)";
    case "ABSENT":
      return "Tidak Hadir (Absen)";
    case "NOT_STARTED":
    default:
      return "Belum Masuk";
  }
}

function buildBeritaAcaraContent(input: ExamPrintPdfInput): Content[] {
  const { session, participants, proctorLogs, school, generatedAtIso } = input;
  const totalRegistered = participants.length;
  const absentList = participants.filter((p) => p.attempt_status === "ABSENT");
  const presentList = participants.filter(
    (p) =>
      p.attempt_status === "SUBMITTED" ||
      p.attempt_status === "IN_PROGRESS" ||
      p.attempt_status === "LOCKED"
  );
  const notStartedCount = participants.filter((p) => p.attempt_status === "NOT_STARTED").length;

  const content: Content[] = [
    {
      text: "BERITA ACARA PELAKSANAAN UJIAN",
      fontSize: 13,
      bold: true,
      color: COLORS.ink,
      alignment: "center",
      margin: [0, 0, 0, 10],
    },
    buildMetadataTable(session),
    {
      text: "A. Rekapitulasi Kehadiran Peserta",
      fontSize: 10.5,
      bold: true,
      color: COLORS.accent,
      margin: [0, 4, 0, 6],
    },
    {
      table: {
        dontBreakRows: true,
        headerRows: 1,
        widths: ["25%", "25%", "25%", "25%"],
        body: [
          [
            {
              text: "Peserta Terdaftar",
              bold: true,
              fontSize: 9,
              color: COLORS.accent,
              fillColor: COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Hadir",
              bold: true,
              fontSize: 9,
              color: COLORS.accent,
              fillColor: COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Tidak Hadir (Absen)",
              bold: true,
              fontSize: 9,
              color: COLORS.accent,
              fillColor: COLORS.headerFill,
              alignment: "center",
            },
            {
              text: "Belum Memulai",
              bold: true,
              fontSize: 9,
              color: COLORS.accent,
              fillColor: COLORS.headerFill,
              alignment: "center",
            },
          ],
          [
            { text: String(totalRegistered), fontSize: 10, bold: true, alignment: "center" },
            { text: String(presentList.length), fontSize: 10, bold: true, alignment: "center" },
            { text: String(absentList.length), fontSize: 10, bold: true, alignment: "center" },
            { text: String(notStartedCount), fontSize: 10, bold: true, alignment: "center" },
          ],
        ],
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 8],
    },
    {
      text:
        absentList.length > 0
          ? `Daftar Peserta Tidak Hadir: ${absentList
              .map((s) => sanitizeExportLine(s.full_name, "Siswa"))
              .join(", ")}.`
          : "Daftar Peserta Tidak Hadir: Nihil (tidak ada peserta ditandai absen).",
      fontSize: 9,
      color: COLORS.body,
      margin: [0, 0, 0, 10],
    },
    {
      text: "B. Catatan Pengawasan & Kejadian Selama Ujian",
      fontSize: 10.5,
      bold: true,
      color: COLORS.accent,
      margin: [0, 4, 0, 6],
    },
  ];

  if (proctorLogs.length === 0) {
    content.push({
      text: "Pelaksanaan ujian berjalan tertib tanpa catatan pelanggaran atau tindakan pengawasan khusus.",
      fontSize: 9,
      color: COLORS.body,
      margin: [0, 0, 0, 10],
    });
  } else {
    const logBody: TableCell[][] = [
      [
        {
          text: "No",
          bold: true,
          fontSize: 8.5,
          color: COLORS.accent,
          fillColor: COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Nama Siswa",
          bold: true,
          fontSize: 8.5,
          color: COLORS.accent,
          fillColor: COLORS.headerFill,
        },
        {
          text: "Kejadian",
          bold: true,
          fontSize: 8.5,
          color: COLORS.accent,
          fillColor: COLORS.headerFill,
        },
        {
          text: "Durasi",
          bold: true,
          fontSize: 8.5,
          color: COLORS.accent,
          fillColor: COLORS.headerFill,
          alignment: "center",
        },
        {
          text: "Catatan / Keterangan",
          bold: true,
          fontSize: 8.5,
          color: COLORS.accent,
          fillColor: COLORS.headerFill,
        },
      ],
      ...proctorLogs.slice(0, 100).map((log, idx) => [
        { text: String(idx + 1), fontSize: 8.5, alignment: "center" as const },
        { text: sanitizeExportLine(log.student_name, "-"), fontSize: 8.5 },
        { text: log.event_type, fontSize: 8.5, bold: true },
        {
          text: log.duration_seconds !== null ? `${log.duration_seconds} dtk` : "-",
          fontSize: 8.5,
          alignment: "center" as const,
        },
        { text: sanitizeExportLine(log.note, "-"), fontSize: 8.5 },
      ]),
    ];

    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ["6%", "25%", "18%", "11%", "40%"],
        body: logBody,
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 10],
    });
  }

  content.push({
    text: `Berita acara ini dibuat dengan sebenar-benarnya pada ${generatedAtIso} (UTC).`,
    fontSize: 9,
    color: COLORS.muted,
    margin: [0, 4, 0, 4],
  });
  content.push(buildSignatureBlock(school, session));

  return content;
}

function buildAttendanceSheetContent(input: ExamPrintPdfInput): Content[] {
  const { session, participants, school } = input;
  const rows: TableCell[][] = [
    [
      {
        text: "No",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
        alignment: "center",
      },
      {
        text: "NIS / NISN",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
      },
      {
        text: "Nama Lengkap Peserta",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
      },
      {
        text: "Status Ujian",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
      },
      {
        text: "Tanda Tangan / Ket.",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
      },
    ],
    ...participants.map((p, idx) => [
      { text: String(idx + 1), fontSize: 9, alignment: "center" as const },
      { text: sanitizeExportLine(p.student_number, "-"), fontSize: 9 },
      { text: sanitizeExportLine(p.full_name, "-"), fontSize: 9, bold: true },
      { text: formatAttemptStatusId(p.attempt_status), fontSize: 9 },
      { text: "", fontSize: 9 },
    ]),
  ];

  return [
    {
      text: "DAFTAR HADIR PESERTA UJIAN",
      fontSize: 13,
      bold: true,
      color: COLORS.ink,
      alignment: "center",
      margin: [0, 0, 0, 10],
    },
    buildMetadataTable(session),
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ["7%", "18%", "35%", "22%", "18%"],
        body: rows,
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 12],
    },
    buildSignatureBlock(school, session),
  ];
}

function buildParticipantCardsContent(input: ExamPrintPdfInput): Content[] {
  const { school, session, participants } = input;
  const schoolName = sanitizeExportLine(school.name, "Satuan Pendidikan");
  const sessionTitle = sanitizeExportLine(session.title, "Sesi Ujian");
  const roomLabel = sanitizeExportLine(session.room_label, "Ruang Utama");

  const cardRows: TableCell[][] = [];
  for (let i = 0; i < participants.length; i += 2) {
    const left = participants[i];
    const right = participants[i + 1];

    const renderCardCell = (p?: ExamPrintParticipantRow): TableCell => {
      if (!p) {
        return { text: "" };
      }
      return {
        stack: [
          { text: schoolName.toUpperCase(), fontSize: 8.5, bold: true, color: COLORS.accent },
          {
            text: "KARTU PESERTA UJIAN",
            fontSize: 9.5,
            bold: true,
            color: COLORS.ink,
            margin: [0, 1, 0, 4],
          },
          {
            text: `Nama: ${sanitizeExportLine(p.full_name, "-")}`,
            fontSize: 9,
            bold: true,
            color: COLORS.ink,
          },
          {
            text: `NIS/ID: ${sanitizeExportLine(p.student_number, "-")}`,
            fontSize: 8.5,
            color: COLORS.body,
          },
          {
            text: `Kelas: ${sanitizeExportLine(session.classroom_name, "-")} | Ruang: ${roomLabel}`,
            fontSize: 8.5,
            color: COLORS.body,
          },
          { text: `Ujian: ${sessionTitle}`, fontSize: 8.5, color: COLORS.body },
          {
            text: `Kode Sesi: ${sanitizeExportLine(session.session_code, "-")}`,
            fontSize: 9,
            bold: true,
            color: COLORS.ink,
            margin: [0, 3, 0, 0],
          },
        ],
        margin: [4, 4, 4, 4],
      };
    };

    cardRows.push([renderCardCell(left), renderCardCell(right)]);
  }

  return [
    {
      text: "KARTU PESERTA UJIAN",
      fontSize: 13,
      bold: true,
      color: COLORS.ink,
      alignment: "center",
      margin: [0, 0, 0, 10],
    },
    ...(cardRows.length > 0
      ? [
          {
            table: {
              dontBreakRows: true,
              widths: ["50%", "50%"],
              body: cardRows,
            },
            layout: GRID_LAYOUT,
          } satisfies Content,
        ]
      : [
          {
            text: "Belum ada peserta terdaftar pada kelas sesi ujian ini.",
            fontSize: 9.5,
            color: COLORS.muted,
          } satisfies Content,
        ]),
  ];
}

function buildExamPrintDocDefinition(
  input: ExamPrintPdfInput,
  includeLogoImage: boolean
): TDocumentDefinitions {
  const rawBytes = includeLogoImage ? input.school.logoBytes : null;
  const detected = rawBytes && rawBytes.byteLength > 0 ? detectMagicBytesFileType(rawBytes) : null;
  const validLogoType = detected === "png" || detected === "jpg" ? detected : null;
  const validLogoBytes = validLogoType ? rawBytes : null;

  let bodyContent: Content[];
  if (input.docType === "attendance_sheet") {
    bodyContent = buildAttendanceSheetContent(input);
  } else if (input.docType === "participant_cards") {
    bodyContent = buildParticipantCardsContent(input);
  } else {
    bodyContent = buildBeritaAcaraContent(input);
  }

  return {
    info: {
      title: `${input.docType} - ${sanitizeExportLine(input.session.title, "Ujian")}`,
      author: sanitizeExportLine(input.school.name, "LokaAjar"),
      creator: "LokaAjar",
      producer: "LokaAjar Exam Print",
    },
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT],
    defaultStyle: {
      font: "Helvetica",
      fontSize: 9.5,
      color: COLORS.body,
      lineHeight: 1.25,
    },
    footer: (currentPage, pageCount) => ({
      margin: [PDF_MARGIN_20MM_PT, 8, PDF_MARGIN_20MM_PT, 0],
      columns: [
        {
          text: `${sanitizeExportLine(input.school.name, "LokaAjar")} | ${sanitizeExportLine(input.session.session_code, "")}`,
          fontSize: 7.5,
          color: COLORS.muted,
          alignment: "left",
        },
        {
          text: `Halaman ${currentPage} dari ${pageCount}`,
          fontSize: 7.5,
          color: COLORS.muted,
          alignment: "right",
        },
      ],
    }),
    content: [...buildLetterhead(input.school, validLogoBytes, validLogoType), ...bodyContent],
  };
}

export async function generateExamPrintPdf(input: ExamPrintPdfInput): Promise<Buffer> {
  ensurePdfMakeConfigured();

  if (input.school.logoBytes && input.school.logoBytes.byteLength > 0) {
    try {
      const defWithLogo = buildExamPrintDocDefinition(input, true);
      return await pdfmake.createPdf(defWithLogo).getBuffer();
    } catch {
      // Fallback safely to text-only letterhead if image decode fails
    }
  }

  const defWithoutLogo = buildExamPrintDocDefinition(input, false);
  return pdfmake.createPdf(defWithoutLogo).getBuffer();
}
