import {
  AlignmentType,
  BorderStyle,
  convertMillimetersToTwip,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import {
  normalizeCurriculumExportData,
  type DocumentExportInput,
  type DocumentExportOptions,
  type NormalizedCurriculumExportData,
} from "./types";

const MARGIN_TWIPS = convertMillimetersToTwip(20);
const A4_WIDTH_TWIPS = convertMillimetersToTwip(210);
const A4_HEIGHT_TWIPS = convertMillimetersToTwip(297);

const BORDER_COLOR = "CBD5E1";
const HEADER_FILL = "EFF6FF";
const ACCENT_COLOR = "1E40AF";
const TEXT_MUTED = "475569";

const STANDARD_CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
  left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
  right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
} as const;

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
} as const;

const CELL_MARGINS = {
  top: 80,
  bottom: 80,
  left: 120,
  right: 120,
} as const;

function buildMultilineParagraphs(
  text: string,
  options: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}
): Paragraph[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    return [
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: "-",
            size: options.size ?? 20,
            color: options.color ?? "1E293B",
          }),
        ],
      }),
    ];
  }

  return lines.map(
    (line) =>
      new Paragraph({
        spacing: { after: 70 },
        children: [
          new TextRun({
            text: line,
            bold: options.bold,
            italics: options.italics,
            size: options.size ?? 20,
            color: options.color ?? "1E293B",
          }),
        ],
      })
  );
}

function buildSectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT_COLOR },
    },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 24,
        color: ACCENT_COLOR,
      }),
    ],
  });
}

function buildSubHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 140, after: 60 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 21,
        color: "0F172A",
      }),
    ],
  });
}

function buildStyledCell(
  children: Paragraph[],
  options: {
    widthPercent?: number;
    fill?: string;
    borders?: typeof STANDARD_CELL_BORDERS | typeof NO_BORDERS;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  } = {}
): TableCell {
  return new TableCell({
    verticalAlign: VerticalAlign.TOP,
    margins: CELL_MARGINS,
    borders: options.borders ?? STANDARD_CELL_BORDERS,
    ...(options.widthPercent !== undefined
      ? { width: { size: options.widthPercent, type: WidthType.PERCENTAGE } }
      : {}),
    ...(options.fill
      ? {
          shading: {
            type: ShadingType.CLEAR,
            fill: options.fill,
          },
        }
      : {}),
    children: options.align && children.length > 0 ? children : children,
  });
}

function buildDataTable(
  headers: readonly {
    label: string;
    widthPercent: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  }[],
  rows: readonly (readonly {
    text: string;
    bold?: boolean;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  }[])[],
  footerRow?: readonly {
    text: string;
    bold?: boolean;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  }[]
): Table {
  const headerTableRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map((col) =>
      buildStyledCell(
        [
          new Paragraph({
            alignment: col.align ?? AlignmentType.LEFT,
            children: [
              new TextRun({
                text: col.label,
                bold: true,
                size: 19,
                color: ACCENT_COLOR,
              }),
            ],
          }),
        ],
        {
          widthPercent: col.widthPercent,
          fill: HEADER_FILL,
        }
      )
    ),
  });

  const bodyRows = rows.map(
    (cells) =>
      new TableRow({
        cantSplit: true,
        children: cells.map((cell, idx) =>
          buildStyledCell(buildMultilineParagraphs(cell.text, { bold: cell.bold, size: 19 }), {
            widthPercent: headers[idx]?.widthPercent,
          })
        ),
      })
  );

  const extraRows = footerRow
    ? [
        new TableRow({
          cantSplit: true,
          children: footerRow.map((cell, idx) =>
            buildStyledCell(
              [
                new Paragraph({
                  alignment: cell.align ?? AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: cell.text,
                      bold: cell.bold ?? true,
                      size: 19,
                      color: "0F172A",
                    }),
                  ],
                }),
              ],
              {
                widthPercent: headers[idx]?.widthPercent,
                fill: "F8FAFC",
              }
            )
          ),
        }),
      ]
    : [];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: [headerTableRow, ...bodyRows, ...extraRows],
  });
}

function buildLetterheadBlock(data: NormalizedCurriculumExportData): (Paragraph | Table)[] {
  const schoolInfoParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: data.school.name.toUpperCase(),
          bold: true,
          size: 28,
          color: "0F172A",
        }),
      ],
    }),
  ];

  const metaLineParts = [
    data.school.address,
    data.school.npsn ? `NPSN: ${data.school.npsn}` : null,
  ].filter((part): part is string => Boolean(part && part.length > 0));

  if (metaLineParts.length > 0) {
    schoolInfoParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: metaLineParts.join(" | "),
            size: 18,
            color: TEXT_MUTED,
          }),
        ],
      })
    );
  }

  let logoImageRun: ImageRun | null = null;
  if (data.school.logoBytes && data.school.logoType) {
    try {
      logoImageRun = new ImageRun({
        type: data.school.logoType,
        data: data.school.logoBytes,
        transformation: { width: 52, height: 52 },
      });
    } catch {
      logoImageRun = null;
    }
  }

  const letterheadTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: logoImageRun
          ? [
              new TableCell({
                width: { size: 14, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: NO_BORDERS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [logoImageRun],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 86, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: NO_BORDERS,
                children: schoolInfoParagraphs,
              }),
            ]
          : [
              new TableCell({
                width: { size: 100, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: NO_BORDERS,
                children: schoolInfoParagraphs,
              }),
            ],
      }),
    ],
  });

  const dividerParagraph = new Paragraph({
    spacing: { before: 40, after: 180 },
    border: {
      bottom: { style: BorderStyle.DOUBLE, size: 12, color: "0F172A" },
    },
    children: [],
  });

  return [letterheadTable, dividerParagraph];
}

function buildIdentityTable(data: NormalizedCurriculumExportData): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: data.identityRows.map(
      ([label, value]) =>
        new TableRow({
          cantSplit: true,
          children: [
            buildStyledCell(
              [
                new Paragraph({
                  children: [new TextRun({ text: label, bold: true, size: 19, color: "0F172A" })],
                }),
              ],
              { widthPercent: 28, fill: "F8FAFC" }
            ),
            buildStyledCell(
              [
                new Paragraph({
                  children: [new TextRun({ text: value, size: 19, color: "1E293B" })],
                }),
              ],
              { widthPercent: 72 }
            ),
          ],
        })
    ),
  });
}

function buildSignatureBlock(data: NormalizedCurriculumExportData): Table {
  const { principalTitle, principalName, principalNip, teacherTitle, teacherName, teacherNip } =
    data.signature;

  const makeSignatureColumn = (
    topLabel: string,
    roleTitle: string,
    personName: string,
    nip: string | null
  ) =>
    new TableCell({
      width: { size: 50, type: WidthType.PERCENTAGE },
      borders: NO_BORDERS,
      margins: { top: 160, bottom: 80, left: 120, right: 120 },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 30 },
          children: [new TextRun({ text: topLabel, size: 19, color: "1E293B" })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 560 },
          children: [new TextRun({ text: roleTitle, bold: true, size: 19, color: "0F172A" })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: personName,
              bold: true,
              underline: {},
              size: 19,
              color: "0F172A",
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: nip ? `NIP / ID: ${nip}` : "NIP / ID: -",
              size: 18,
              color: TEXT_MUTED,
            }),
          ],
        }),
      ],
    });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeSignatureColumn("Mengetahui,", principalTitle, principalName, principalNip),
          makeSignatureColumn("Penyusun,", teacherTitle, teacherName, teacherNip),
        ],
      }),
    ],
  });
}

/**
 * Generates an editable Microsoft Word (`.docx`) Buffer for a curriculum document
 * complete with A4 page layout, school letterhead, identity metadata table,
 * Prota/Promes/ATP & 5-tab curriculum sections, and Guru/Kepala Sekolah signatures (`FR-007`).
 */
export async function exportCurriculumToDocx(
  input: DocumentExportInput | NormalizedCurriculumExportData,
  options: DocumentExportOptions = {}
): Promise<Buffer> {
  const data = "identityRows" in input ? input : normalizeCurriculumExportData(input, options);

  const children: (Paragraph | Table)[] = [
    ...buildLetterheadBlock(data),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: data.docTypeLabel.toUpperCase(),
          bold: true,
          size: 20,
          color: ACCENT_COLOR,
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: data.title,
          bold: true,
          size: 28,
          color: "0F172A",
        }),
      ],
    }),
    buildSectionHeading("A. Identitas Dokumen & Satuan Pendidikan"),
    buildIdentityTable(data),
  ];

  if (data.graduateDimensions.length > 0) {
    children.push(buildSubHeading("8 Dimensi Profil Lulusan (Permendikdasmen No. 13/2025)"));
    data.graduateDimensions.forEach((dimLabel, idx) => {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [new TextRun({ text: `${idx + 1}. ${dimLabel}`, size: 19, color: "1E293B" })],
        })
      );
    });
  }

  if (data.cpSection) {
    children.push(buildSubHeading(`Capaian Pembelajaran (${data.cpSection.elementName})`));
    children.push(...buildMultilineParagraphs(data.cpSection.cpText, { size: 19 }));
  }

  if (data.learningObjectives.length > 0) {
    children.push(buildSubHeading("Tujuan Pembelajaran"));
    data.learningObjectives.forEach((obj, idx) => {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [new TextRun({ text: `${idx + 1}. ${obj}`, size: 19, color: "1E293B" })],
        })
      );
    });
  }

  if (data.protaPromes) {
    children.push(
      buildSectionHeading(`B. Matriks Alokasi Waktu (${data.protaPromes.semesterLabel})`)
    );
    children.push(
      buildDataTable(
        [
          { label: "No", widthPercent: 7, align: AlignmentType.CENTER },
          { label: "Materi Pokok", widthPercent: 35 },
          { label: "Minggu", widthPercent: 12, align: AlignmentType.CENTER },
          { label: "Total JP", widthPercent: 12, align: AlignmentType.CENTER },
          { label: "Bulan / Pekan", widthPercent: 16 },
          { label: "Keterangan", widthPercent: 18 },
        ],
        data.protaPromes.rows.map((row) => [
          { text: String(row.no) },
          { text: row.materiPokok, bold: true },
          { text: `${row.alokasiMinggu} mgg` },
          { text: `${row.alokasiJp} JP` },
          { text: row.bulanAtauPekan },
          { text: row.keterangan },
        ]),
        [
          { text: "" },
          { text: "Total Alokasi Terjadwal", bold: true },
          { text: `${data.protaPromes.totalMinggu} mgg`, bold: true },
          { text: `${data.protaPromes.totalJp} JP`, bold: true },
          { text: "" },
          { text: "" },
        ]
      )
    );
  }

  if (data.atpRows.length > 0) {
    children.push(buildSectionHeading("C. Alur Tujuan Pembelajaran (ATP)"));
    children.push(
      buildDataTable(
        [
          { label: "Kode TP", widthPercent: 12 },
          { label: "Tujuan Pembelajaran", widthPercent: 36 },
          { label: "Materi Pokok", widthPercent: 22 },
          { label: "JP", widthPercent: 10, align: AlignmentType.CENTER },
          { label: "Dimensi Profil Lulusan", widthPercent: 20 },
        ],
        data.atpRows.map((row) => [
          { text: row.kodeTp, bold: true },
          { text: row.tujuanPembelajaran },
          { text: row.materiPokok },
          { text: `${row.estimasiJp} JP` },
          { text: row.profilLulusan },
        ])
      )
    );
  }

  // Tab 1: RPM / Modul Ajar
  children.push(buildSectionHeading("1. Rencana Pembelajaran (RPM / Modul Ajar)"));
  children.push(buildSubHeading("Identifikasi"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.identifikasi));
  children.push(buildSubHeading("Desain Pembelajaran"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.desainPembelajaran));
  children.push(buildSubHeading("Pengalaman Belajar - Memahami"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.memahami));
  children.push(buildSubHeading("Pengalaman Belajar - Mengaplikasi"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.mengaplikasi));
  children.push(buildSubHeading("Pengalaman Belajar - Merefleksi"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.merefleksi));
  children.push(buildSubHeading("Asesmen Pembelajaran"));
  children.push(...buildMultilineParagraphs(data.tabs.rpmModulAjar.asesmen));

  // Tab 2: LKPD
  children.push(buildSectionHeading(`2. LKPD - ${data.tabs.lkpd.judul}`));
  children.push(buildSubHeading("Petunjuk Belajar"));
  children.push(...buildMultilineParagraphs(data.tabs.lkpd.petunjukBelajar));
  if (data.tabs.lkpd.aktivitas.length > 0) {
    children.push(buildSubHeading("Aktivitas Peserta Didik"));
    children.push(
      buildDataTable(
        [
          { label: "No", widthPercent: 8, align: AlignmentType.CENTER },
          { label: "Judul Aktivitas", widthPercent: 24 },
          { label: "Instruksi Kerja", widthPercent: 40 },
          { label: "Hasil yang Diharapkan", widthPercent: 28 },
        ],
        data.tabs.lkpd.aktivitas.map((act) => [
          { text: String(act.nomor) },
          { text: act.judul, bold: true },
          { text: act.instruksi },
          { text: act.hasilYangDiharapkan },
        ])
      )
    );
  }

  // Tab 3: Rubrik
  children.push(buildSectionHeading("3. Rubrik Penilaian"));
  children.push(
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({ text: "Skala Penilaian: ", bold: true, size: 19 }),
        new TextRun({ text: data.tabs.rubrik.skalaPenilaian, size: 19 }),
      ],
    })
  );
  if (data.tabs.rubrik.kriteria.length > 0) {
    children.push(
      buildDataTable(
        [
          { label: "Aspek", widthPercent: 20 },
          { label: "Mahir", widthPercent: 24 },
          { label: "Cakap", widthPercent: 24 },
          { label: "Berkembang", widthPercent: 22 },
          { label: "Bobot", widthPercent: 10, align: AlignmentType.CENTER },
        ],
        data.tabs.rubrik.kriteria.map((crit) => [
          { text: crit.aspek, bold: true },
          { text: crit.indikatorMahir },
          { text: crit.indikatorCakap },
          { text: crit.indikatorBerkembang },
          { text: `${crit.bobotPersen}%` },
        ])
      )
    );
  }

  // Tab 4: Instrumen
  children.push(buildSectionHeading("4. Instrumen Asesmen"));
  children.push(...buildMultilineParagraphs(data.tabs.instrumen.ringkasan));
  if (data.tabs.instrumen.daftarPertanyaan.length > 0) {
    children.push(
      buildDataTable(
        [
          { label: "No", widthPercent: 8, align: AlignmentType.CENTER },
          { label: "Jenis", widthPercent: 18 },
          { label: "Pertanyaan / Tugas", widthPercent: 42 },
          { label: "Kunci / Panduan Penskoran", widthPercent: 32 },
        ],
        data.tabs.instrumen.daftarPertanyaan.map((item) => [
          { text: String(item.nomor) },
          { text: item.jenisLabel, bold: true },
          { text: item.pertanyaan },
          { text: item.kunciAtauPanduan },
        ])
      )
    );
  }

  // Tab 5: Refleksi
  children.push(buildSectionHeading("5. Refleksi & Tindak Lanjut"));
  children.push(buildSubHeading("Refleksi Guru"));
  if (data.tabs.refleksi.refleksiGuru.length > 0) {
    data.tabs.refleksi.refleksiGuru.forEach((line, idx) => {
      children.push(...buildMultilineParagraphs(`${idx + 1}. ${line}`));
    });
  } else {
    children.push(...buildMultilineParagraphs("-"));
  }

  children.push(buildSubHeading("Refleksi Peserta Didik"));
  if (data.tabs.refleksi.refleksiPesertaDidik.length > 0) {
    data.tabs.refleksi.refleksiPesertaDidik.forEach((line, idx) => {
      children.push(...buildMultilineParagraphs(`${idx + 1}. ${line}`));
    });
  } else {
    children.push(...buildMultilineParagraphs("-"));
  }

  children.push(buildSubHeading("Rencana Tindak Lanjut"));
  children.push(...buildMultilineParagraphs(data.tabs.refleksi.rencanaTindakLanjut));

  // Signature block (Guru & Kepala Sekolah)
  children.push(new Paragraph({ spacing: { before: 240 }, children: [] }));
  children.push(buildSignatureBlock(data));

  const doc = new Document({
    creator: "LokaAjar",
    title: data.title,
    description: `${data.docTypeLabel} - ${data.school.name}`,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_TWIPS,
              height: A4_HEIGHT_TWIPS,
              orientation: data.isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: {
              top: MARGIN_TWIPS,
              right: MARGIN_TWIPS,
              bottom: MARGIN_TWIPS,
              left: MARGIN_TWIPS,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${data.school.name} | ${data.reviewStatusNote} | Halaman `,
                    size: 16,
                    color: TEXT_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: TEXT_MUTED,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
