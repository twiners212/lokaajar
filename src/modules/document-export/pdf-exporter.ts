import pdfmake from "pdfmake";
import type {
  Column,
  Content,
  ContentStack,
  TableCell,
  TDocumentDefinitions,
  TFontDictionary,
} from "pdfmake/interfaces";
import {
  normalizeCurriculumExportData,
  type DocumentExportInput,
  type DocumentExportOptions,
  type NormalizedCurriculumExportData,
} from "./types";

/**
 * 20mm in PDF points (`20 * 72 / 25.4 ≈ 56.693pt`).
 */
export const PDF_MARGIN_20MM_PT = 56.7;
const PORTRAIT_CONTENT_WIDTH_PT = 481;
const LANDSCAPE_CONTENT_WIDTH_PT = 728;

const STANDARD_PDF_FONTS: TFontDictionary = {
  Helvetica: {
    normal: "Helvetica",
    bold: "Helvetica-Bold",
    italics: "Helvetica-Oblique",
    bolditalics: "Helvetica-BoldOblique",
  },
  Times: {
    normal: "Times-Roman",
    bold: "Times-Bold",
    italics: "Times-Italic",
    bolditalics: "Times-BoldItalic",
  },
};

const ALLOWED_STANDARD_FONT_PATHS = new Set<string>([
  "Helvetica",
  "Helvetica-Bold",
  "Helvetica-Oblique",
  "Helvetica-BoldOblique",
  "Times-Roman",
  "Times-Bold",
  "Times-Italic",
  "Times-BoldItalic",
]);

let pdfMakeConfigured = false;

export function ensurePdfMakeConfigured(): void {
  if (pdfMakeConfigured) {
    return;
  }
  pdfmake.setFonts(STANDARD_PDF_FONTS);
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((resourcePath) => ALLOWED_STANDARD_FONT_PATHS.has(resourcePath));
  pdfMakeConfigured = true;
}

const PDF_COLORS = {
  accent: "#1E40AF",
  ink: "#0F172A",
  body: "#1E293B",
  muted: "#475569",
  border: "#CBD5E1",
  headerFill: "#EFF6FF",
  altFill: "#F8FAFC",
} as const;

const GRID_TABLE_LAYOUT = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => PDF_COLORS.border,
  vLineColor: () => PDF_COLORS.border,
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 5,
  paddingBottom: () => 5,
} as const;

function buildSectionHeading(title: string): Content {
  return {
    text: title,
    style: "sectionHeading",
    margin: [0, 14, 0, 6],
  };
}

function buildSubHeading(title: string): Content {
  return {
    text: title,
    style: "subHeading",
    margin: [0, 8, 0, 3],
  };
}

function buildParagraphContent(text: string): Content {
  return {
    text: text || "-",
    style: "bodyText",
    margin: [0, 0, 0, 4],
  };
}

function buildStyledTable(
  widths: (string | number)[],
  headers: readonly { text: string; alignment?: "left" | "center" | "right" }[],
  rows: readonly (readonly {
    text: string;
    bold?: boolean;
    alignment?: "left" | "center" | "right";
  }[])[],
  footerRow?: readonly { text: string; bold?: boolean; alignment?: "left" | "center" | "right" }[]
): Content {
  const body: TableCell[][] = [
    headers.map((col) => ({
      text: col.text,
      bold: true,
      fontSize: 9,
      color: PDF_COLORS.accent,
      fillColor: PDF_COLORS.headerFill,
      alignment: col.alignment ?? "left",
    })),
    ...rows.map((cells) =>
      cells.map((cell) => ({
        text: cell.text || "-",
        bold: cell.bold ?? false,
        fontSize: 9,
        color: PDF_COLORS.body,
        alignment: cell.alignment ?? "left",
      }))
    ),
  ];

  if (footerRow) {
    body.push(
      footerRow.map((cell) => ({
        text: cell.text,
        bold: cell.bold ?? true,
        fontSize: 9,
        color: PDF_COLORS.ink,
        fillColor: PDF_COLORS.altFill,
        alignment: cell.alignment ?? "left",
      }))
    );
  }

  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths,
      body,
    },
    layout: GRID_TABLE_LAYOUT,
    margin: [0, 2, 0, 8],
  };
}

function toImageDataUrl(bytes: Uint8Array, type: "png" | "jpg"): string {
  const mime = type === "png" ? "image/png" : "image/jpeg";
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function buildLetterheadContent(
  data: NormalizedCurriculumExportData,
  includeLogoImage: boolean
): Content[] {
  const contentWidth = data.isLandscape ? LANDSCAPE_CONTENT_WIDTH_PT : PORTRAIT_CONTENT_WIDTH_PT;

  const metaParts = [
    data.school.address,
    data.school.npsn ? `NPSN: ${data.school.npsn}` : null,
  ].filter((part): part is string => Boolean(part && part.length > 0));

  const schoolTextStack: ContentStack = {
    stack: [
      {
        text: data.school.name.toUpperCase(),
        fontSize: 13,
        bold: true,
        color: PDF_COLORS.ink,
        alignment: "center",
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
    ],
  };

  const hasValidLogo =
    includeLogoImage && data.school.logoBytes !== null && data.school.logoType !== null;

  const headerBlock: Content =
    hasValidLogo && data.school.logoBytes && data.school.logoType
      ? {
          columns: [
            {
              image: toImageDataUrl(data.school.logoBytes, data.school.logoType),
              fit: [44, 44],
              width: 52,
            },
            {
              stack: schoolTextStack.stack,
              width: "*",
            } satisfies Column,
          ],
          columnGap: 10,
          margin: [0, 0, 0, 6],
        }
      : {
          stack: schoolTextStack.stack,
          margin: [0, 0, 0, 6],
        };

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
    margin: [0, 0, 0, 12],
  };

  return [headerBlock, divider];
}

function buildIdentitySection(data: NormalizedCurriculumExportData): Content {
  return {
    table: {
      dontBreakRows: true,
      widths: ["28%", "72%"],
      body: data.identityRows.map(([label, value]) => [
        {
          text: label,
          bold: true,
          fontSize: 9,
          color: PDF_COLORS.ink,
          fillColor: PDF_COLORS.altFill,
        },
        {
          text: value || "-",
          fontSize: 9,
          color: PDF_COLORS.body,
        },
      ]),
    },
    layout: GRID_TABLE_LAYOUT,
    margin: [0, 2, 0, 8],
  };
}

function buildSignatureSection(data: NormalizedCurriculumExportData): Content {
  const { principalTitle, principalName, principalNip, teacherTitle, teacherName, teacherNip } =
    data.signature;

  const makeSignatureColumn = (
    topLabel: string,
    roleTitle: string,
    personName: string,
    nip: string | null
  ): Column => ({
    width: "50%",
    alignment: "center",
    stack: [
      { text: topLabel, fontSize: 9.5, color: PDF_COLORS.body },
      {
        text: roleTitle,
        fontSize: 9.5,
        bold: true,
        color: PDF_COLORS.ink,
        margin: [0, 2, 0, 38],
      },
      {
        text: personName,
        fontSize: 9.5,
        bold: true,
        decoration: "underline",
        color: PDF_COLORS.ink,
      },
      {
        text: nip ? `NIP / ID: ${nip}` : "NIP / ID: -",
        fontSize: 8.5,
        color: PDF_COLORS.muted,
        margin: [0, 2, 0, 0],
      },
    ],
  });

  return {
    unbreakable: true,
    margin: [0, 18, 0, 0],
    columns: [
      makeSignatureColumn("Mengetahui,", principalTitle, principalName, principalNip),
      makeSignatureColumn("Penyusun,", teacherTitle, teacherName, teacherNip),
    ],
  };
}

function buildPdfDocDefinition(
  data: NormalizedCurriculumExportData,
  includeLogoImage: boolean
): TDocumentDefinitions {
  const content: Content[] = [
    ...buildLetterheadContent(data, includeLogoImage),
    {
      text: data.docTypeLabel.toUpperCase(),
      fontSize: 9.5,
      bold: true,
      color: PDF_COLORS.accent,
      alignment: "center",
    },
    {
      text: data.title,
      fontSize: 13.5,
      bold: true,
      color: PDF_COLORS.ink,
      alignment: "center",
      margin: [0, 2, 0, 12],
    },
    buildSectionHeading("A. Identitas Dokumen & Satuan Pendidikan"),
    buildIdentitySection(data),
  ];

  if (data.graduateDimensions.length > 0) {
    content.push(buildSubHeading("8 Dimensi Profil Lulusan (Permendikdasmen No. 13/2025)"));
    content.push({
      ol: data.graduateDimensions.map((label) => ({ text: label, style: "bodyText" })),
      margin: [0, 0, 0, 6],
    });
  }

  if (data.cpSection) {
    content.push(buildSubHeading(`Capaian Pembelajaran (${data.cpSection.elementName})`));
    content.push(buildParagraphContent(data.cpSection.cpText));
  }

  if (data.learningObjectives.length > 0) {
    content.push(buildSubHeading("Tujuan Pembelajaran"));
    content.push({
      ol: data.learningObjectives.map((obj) => ({ text: obj, style: "bodyText" })),
      margin: [0, 0, 0, 6],
    });
  }

  if (data.protaPromes) {
    content.push(
      buildSectionHeading(`B. Matriks Alokasi Waktu (${data.protaPromes.semesterLabel})`)
    );
    content.push(
      buildStyledTable(
        ["6%", "36%", "11%", "11%", "16%", "20%"],
        [
          { text: "No", alignment: "center" },
          { text: "Materi Pokok" },
          { text: "Minggu", alignment: "center" },
          { text: "Total JP", alignment: "center" },
          { text: "Bulan / Pekan" },
          { text: "Keterangan" },
        ],
        data.protaPromes.rows.map((row) => [
          { text: String(row.no), alignment: "center" },
          { text: row.materiPokok, bold: true },
          { text: `${row.alokasiMinggu} mgg`, alignment: "center" },
          { text: `${row.alokasiJp} JP`, alignment: "center" },
          { text: row.bulanAtauPekan },
          { text: row.keterangan },
        ]),
        [
          { text: "" },
          { text: "Total Alokasi Terjadwal", bold: true },
          { text: `${data.protaPromes.totalMinggu} mgg`, bold: true, alignment: "center" },
          { text: `${data.protaPromes.totalJp} JP`, bold: true, alignment: "center" },
          { text: "" },
          { text: "" },
        ]
      )
    );
  }

  if (data.atpRows.length > 0) {
    content.push(buildSectionHeading("C. Alur Tujuan Pembelajaran (ATP)"));
    content.push(
      buildStyledTable(
        ["12%", "36%", "22%", "10%", "20%"],
        [
          { text: "Kode TP" },
          { text: "Tujuan Pembelajaran" },
          { text: "Materi Pokok" },
          { text: "JP", alignment: "center" },
          { text: "Dimensi Profil Lulusan" },
        ],
        data.atpRows.map((row) => [
          { text: row.kodeTp, bold: true },
          { text: row.tujuanPembelajaran },
          { text: row.materiPokok },
          { text: `${row.estimasiJp} JP`, alignment: "center" },
          { text: row.profilLulusan },
        ])
      )
    );
  }

  // Tab 1: RPM / Modul Ajar
  content.push(buildSectionHeading("1. Rencana Pembelajaran (RPM / Modul Ajar)"));
  content.push(buildSubHeading("Identifikasi"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.identifikasi));
  content.push(buildSubHeading("Desain Pembelajaran"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.desainPembelajaran));
  content.push(buildSubHeading("Pengalaman Belajar - Memahami"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.memahami));
  content.push(buildSubHeading("Pengalaman Belajar - Mengaplikasi"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.mengaplikasi));
  content.push(buildSubHeading("Pengalaman Belajar - Merefleksi"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.merefleksi));
  content.push(buildSubHeading("Asesmen Pembelajaran"));
  content.push(buildParagraphContent(data.tabs.rpmModulAjar.asesmen));

  // Tab 2: LKPD
  content.push(buildSectionHeading(`2. LKPD - ${data.tabs.lkpd.judul}`));
  content.push(buildSubHeading("Petunjuk Belajar"));
  content.push(buildParagraphContent(data.tabs.lkpd.petunjukBelajar));
  if (data.tabs.lkpd.aktivitas.length > 0) {
    content.push(buildSubHeading("Aktivitas Peserta Didik"));
    content.push(
      buildStyledTable(
        ["7%", "25%", "40%", "28%"],
        [
          { text: "No", alignment: "center" },
          { text: "Judul Aktivitas" },
          { text: "Instruksi Kerja" },
          { text: "Hasil yang Diharapkan" },
        ],
        data.tabs.lkpd.aktivitas.map((act) => [
          { text: String(act.nomor), alignment: "center" },
          { text: act.judul, bold: true },
          { text: act.instruksi },
          { text: act.hasilYangDiharapkan },
        ])
      )
    );
  }

  // Tab 3: Rubrik
  content.push(buildSectionHeading("3. Rubrik Penilaian"));
  content.push(buildParagraphContent(`Skala Penilaian: ${data.tabs.rubrik.skalaPenilaian}`));
  if (data.tabs.rubrik.kriteria.length > 0) {
    content.push(
      buildStyledTable(
        ["20%", "24%", "24%", "22%", "10%"],
        [
          { text: "Aspek" },
          { text: "Mahir" },
          { text: "Cakap" },
          { text: "Berkembang" },
          { text: "Bobot", alignment: "center" },
        ],
        data.tabs.rubrik.kriteria.map((crit) => [
          { text: crit.aspek, bold: true },
          { text: crit.indikatorMahir },
          { text: crit.indikatorCakap },
          { text: crit.indikatorBerkembang },
          { text: `${crit.bobotPersen}%`, alignment: "center" },
        ])
      )
    );
  }

  // Tab 4: Instrumen
  content.push(buildSectionHeading("4. Instrumen Asesmen"));
  content.push(buildParagraphContent(data.tabs.instrumen.ringkasan));
  if (data.tabs.instrumen.daftarPertanyaan.length > 0) {
    content.push(
      buildStyledTable(
        ["7%", "18%", "43%", "32%"],
        [
          { text: "No", alignment: "center" },
          { text: "Jenis" },
          { text: "Pertanyaan / Tugas" },
          { text: "Kunci / Panduan Penskoran" },
        ],
        data.tabs.instrumen.daftarPertanyaan.map((item) => [
          { text: String(item.nomor), alignment: "center" },
          { text: item.jenisLabel, bold: true },
          { text: item.pertanyaan },
          { text: item.kunciAtauPanduan },
        ])
      )
    );
  }

  // Tab 5: Refleksi
  content.push(buildSectionHeading("5. Refleksi & Tindak Lanjut"));
  content.push(buildSubHeading("Refleksi Guru"));
  if (data.tabs.refleksi.refleksiGuru.length > 0) {
    content.push({
      ol: data.tabs.refleksi.refleksiGuru.map((item) => ({ text: item, style: "bodyText" })),
      margin: [0, 0, 0, 4],
    });
  } else {
    content.push(buildParagraphContent("-"));
  }

  content.push(buildSubHeading("Refleksi Peserta Didik"));
  if (data.tabs.refleksi.refleksiPesertaDidik.length > 0) {
    content.push({
      ol: data.tabs.refleksi.refleksiPesertaDidik.map((item) => ({
        text: item,
        style: "bodyText",
      })),
      margin: [0, 0, 0, 4],
    });
  } else {
    content.push(buildParagraphContent("-"));
  }

  content.push(buildSubHeading("Rencana Tindak Lanjut"));
  content.push(buildParagraphContent(data.tabs.refleksi.rencanaTindakLanjut));

  // Unbreakable signature block (Guru & Kepala Sekolah)
  content.push(buildSignatureSection(data));

  return {
    info: {
      title: data.title,
      author: data.signature.teacherName,
      subject: data.docTypeLabel,
      creator: "LokaAjar",
      producer: "LokaAjar Document Export",
    },
    pageSize: "A4",
    pageOrientation: data.isLandscape ? "landscape" : "portrait",
    pageMargins: [PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT],
    defaultStyle: {
      font: "Helvetica",
      fontSize: 9.5,
      color: PDF_COLORS.body,
      lineHeight: 1.25,
    },
    styles: {
      sectionHeading: {
        fontSize: 11,
        bold: true,
        color: PDF_COLORS.accent,
      },
      subHeading: {
        fontSize: 9.5,
        bold: true,
        color: PDF_COLORS.ink,
      },
      bodyText: {
        fontSize: 9.5,
        color: PDF_COLORS.body,
      },
    },
    footer: (currentPage, pageCount) => ({
      margin: [PDF_MARGIN_20MM_PT, 8, PDF_MARGIN_20MM_PT, 0],
      columns: [
        {
          text: `${data.school.name} | ${data.reviewStatusNote}`,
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
 * Generates an A4 Portrait or Landscape `.pdf` Buffer using standard PDF fonts (`Helvetica` / `Times-Roman`)
 * with 20mm margins, school letterhead + optional logo, and an unbreakable signature block (`FR-007`).
 */
export async function exportCurriculumToPdf(
  input: DocumentExportInput | NormalizedCurriculumExportData,
  options: DocumentExportOptions = {}
): Promise<Buffer> {
  ensurePdfMakeConfigured();

  const data = "identityRows" in input ? input : normalizeCurriculumExportData(input, options);

  const hasLogo = data.school.logoBytes !== null && data.school.logoType !== null;
  if (hasLogo) {
    try {
      const defWithLogo = buildPdfDocDefinition(data, true);
      return await pdfmake.createPdf(defWithLogo).getBuffer();
    } catch {
      // Fall back gracefully to text-only letterhead if an image fails decoding.
    }
  }

  const defWithoutLogo = buildPdfDocDefinition(data, false);
  return pdfmake.createPdf(defWithoutLogo).getBuffer();
}
