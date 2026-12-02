import pdfmake from "pdfmake";
import type { Column, Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type { PaymentChannel, PaymentTxStatus, PaymentTxType } from "../../db/schema/types";
import { detectMagicBytesFileType } from "../../lib/storage";
import { ensurePdfMakeConfigured, PDF_MARGIN_20MM_PT } from "./pdf-exporter";
import { sanitizeExportLine } from "./types";

export type BillingSpjPdfType = "quotation" | "invoice" | "receipt";

export const BILLING_SPJ_PDF_LABELS: Record<BillingSpjPdfType, string> = {
  quotation: "SURAT PENAWARAN HARGA",
  invoice: "INVOICE / TAGIHAN RESMI",
  receipt: "KWITANSI PEMBAYARAN SPJ",
};

export interface BillingSpjSchoolMeta {
  name: string;
  institution_type: string;
  npsn: string | null;
  address: string | null;
  principal_name: string | null;
  principal_nip: string | null;
  logoBytes?: Uint8Array | null;
}

export interface BillingSpjTransactionMeta {
  id: string;
  invoice_number: string;
  tx_type: PaymentTxType;
  amount_idr: number;
  payment_channel: PaymentChannel;
  status: PaymentTxStatus;
  paid_at: string | null;
  expires_at: string | null;
  created_at: string;
  item_title: string;
  item_description: string;
  quantity_label: string;
  unit_price_idr: number;
}

export interface BillingSpjPdfInput {
  docType: BillingSpjPdfType;
  school: BillingSpjSchoolMeta;
  transaction: BillingSpjTransactionMeta;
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
  successBg: "#ECFDF5",
  successInk: "#047857",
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

const PAYMENT_CHANNEL_LABELS: Record<PaymentChannel, string> = {
  VA_SANDBOX: "Virtual Account Bank Mitra (Sandbox)",
  QRIS_SANDBOX: "QRIS Nasional (Sandbox)",
  DEMO_SIMULATION: "Simulasi Pembayaran Demo",
};

const PAYMENT_STATUS_LABELS: Record<PaymentTxStatus, string> = {
  PENDING: "MENUNGGU PEMBAYARAN (PENDING)",
  PAID: "LUNAS (PAID)",
  EXPIRED: "KEDALUWARSA (EXPIRED)",
  FAILED: "GAGAL (FAILED)",
};

const ONES_WORDS = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas",
] as const;

function convertIntegerToIndonesianWords(n: number): string {
  const value = Math.floor(Math.abs(n));
  if (value === 0) {
    return "Nol";
  }
  if (value < 12) {
    return ONES_WORDS[value] ?? "";
  }
  if (value < 20) {
    return `${ONES_WORDS[value - 10] ?? ""} Belas`;
  }
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const rem = value % 10;
    return [ONES_WORDS[tens] ?? "", "Puluh", rem > 0 ? convertIntegerToIndonesianWords(rem) : ""]
      .filter(Boolean)
      .join(" ");
  }
  if (value < 200) {
    const rem = value % 100;
    return ["Seratus", rem > 0 ? convertIntegerToIndonesianWords(rem) : ""]
      .filter(Boolean)
      .join(" ");
  }
  if (value < 1_000) {
    const hundreds = Math.floor(value / 100);
    const rem = value % 100;
    return [
      ONES_WORDS[hundreds] ?? "",
      "Ratus",
      rem > 0 ? convertIntegerToIndonesianWords(rem) : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (value < 2_000) {
    const rem = value % 1_000;
    return ["Seribu", rem > 0 ? convertIntegerToIndonesianWords(rem) : ""]
      .filter(Boolean)
      .join(" ");
  }
  if (value < 1_000_000) {
    const thousands = Math.floor(value / 1_000);
    const rem = value % 1_000;
    return [
      convertIntegerToIndonesianWords(thousands),
      "Ribu",
      rem > 0 ? convertIntegerToIndonesianWords(rem) : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (value < 1_000_000_000) {
    const millions = Math.floor(value / 1_000_000);
    const rem = value % 1_000_000;
    return [
      convertIntegerToIndonesianWords(millions),
      "Juta",
      rem > 0 ? convertIntegerToIndonesianWords(rem) : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const billions = Math.floor(value / 1_000_000_000);
  const rem = value % 1_000_000_000;
  return [
    convertIntegerToIndonesianWords(billions),
    "Miliar",
    rem > 0 ? convertIntegerToIndonesianWords(rem) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function terbilangRupiah(amountIdr: number): string {
  if (!Number.isFinite(amountIdr) || amountIdr < 0) {
    return "Nol Rupiah";
  }
  return `${convertIntegerToIndonesianWords(Math.floor(amountIdr))} Rupiah`;
}

export function formatRupiahIdr(amountIdr: number): string {
  return `Rp${new Intl.NumberFormat("id-ID").format(Math.floor(amountIdr))}`;
}

export function buildBillingSpjFilename(docType: BillingSpjPdfType, invoiceNumber: string): string {
  const prefixMap: Record<BillingSpjPdfType, string> = {
    quotation: "surat-penawaran",
    invoice: "invoice",
    receipt: "kwitansi-spj",
  };
  const cleanInvoice = invoiceNumber
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return `${prefixMap[docType]}-${cleanInvoice || "lokaajar"}.pdf`;
}

function formatDateIndonesian(iso: string | null | undefined): string {
  if (!iso) {
    return "-";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(parsed);
}

function resolveLogoAttachment(bytes?: Uint8Array | null): {
  logoBytes: Uint8Array | null;
  logoType: "png" | "jpg" | null;
} {
  if (!bytes || bytes.byteLength === 0) {
    return { logoBytes: null, logoType: null };
  }
  const detected = detectMagicBytesFileType(bytes);
  if (detected === "png" || detected === "jpg") {
    return { logoBytes: bytes, logoType: detected };
  }
  return { logoBytes: null, logoType: null };
}

function buildSchoolLetterhead(
  school: BillingSpjSchoolMeta,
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
    margin: [0, 0, 0, 14],
  };

  return [headerBlock, divider];
}

function buildKeyValueTable(rows: readonly [string, string][]): Content {
  return {
    table: {
      dontBreakRows: true,
      widths: ["32%", "68%"],
      body: rows.map(([label, value]) => [
        {
          text: label,
          bold: true,
          fontSize: 9,
          color: COLORS.ink,
          fillColor: COLORS.altFill,
        },
        {
          text: value || "-",
          fontSize: 9,
          color: COLORS.body,
        },
      ]),
    },
    layout: GRID_LAYOUT,
    margin: [0, 0, 0, 12],
  };
}

function buildLineItemTable(tx: BillingSpjTransactionMeta): Content {
  const body: TableCell[][] = [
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
        text: "Uraian Layanan / Produk",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
      },
      {
        text: "Kuantitas",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
        alignment: "center",
      },
      {
        text: "Harga Satuan",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
        alignment: "right",
      },
      {
        text: "Subtotal",
        bold: true,
        fontSize: 9,
        color: COLORS.accent,
        fillColor: COLORS.headerFill,
        alignment: "right",
      },
    ],
    [
      { text: "1", fontSize: 9, alignment: "center" },
      {
        stack: [
          {
            text: sanitizeExportLine(tx.item_title, "Layanan LokaAjar"),
            bold: true,
            fontSize: 9,
            color: COLORS.ink,
          },
          {
            text: sanitizeExportLine(tx.item_description, "-"),
            fontSize: 8.5,
            color: COLORS.muted,
            margin: [0, 2, 0, 0],
          },
        ],
      },
      { text: sanitizeExportLine(tx.quantity_label, "1 paket"), fontSize: 9, alignment: "center" },
      { text: formatRupiahIdr(tx.unit_price_idr), fontSize: 9, alignment: "right" },
      { text: formatRupiahIdr(tx.amount_idr), fontSize: 9, bold: true, alignment: "right" },
    ],
    [
      { text: "", fillColor: COLORS.altFill },
      {
        text: "Total Tagihan (IDR)",
        bold: true,
        fontSize: 9.5,
        color: COLORS.ink,
        fillColor: COLORS.altFill,
        colSpan: 3,
        alignment: "right",
      },
      { text: "", fillColor: COLORS.altFill },
      { text: "", fillColor: COLORS.altFill },
      {
        text: formatRupiahIdr(tx.amount_idr),
        bold: true,
        fontSize: 9.5,
        color: COLORS.accent,
        fillColor: COLORS.altFill,
        alignment: "right",
      },
    ],
  ];

  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: ["7%", "41%", "16%", "18%", "18%"],
      body,
    },
    layout: GRID_LAYOUT,
    margin: [0, 0, 0, 10],
  };
}

function buildSignatureColumns(
  school: BillingSpjSchoolMeta,
  docType: BillingSpjPdfType,
  issuedDateLabel: string
): Content {
  const schoolName = sanitizeExportLine(school.name, "Satuan Pendidikan");
  const principalName = sanitizeExportLine(
    school.principal_name,
    "(........................................)"
  );
  const principalNip = sanitizeExportLine(school.principal_nip, "-");

  return {
    unbreakable: true,
    margin: [0, 18, 0, 0],
    columns: [
      {
        width: "50%",
        alignment: "center",
        stack: [
          {
            text: docType === "receipt" ? "Yang Menerima / Penyedia Layanan," : "Hormat Kami,",
            fontSize: 9,
            color: COLORS.body,
          },
          {
            text: "Pengelola Platform LokaAjar",
            fontSize: 9,
            bold: true,
            color: COLORS.ink,
            margin: [0, 2, 0, 36],
          },
          {
            text: "LokaAjar Billing & Administrasi",
            fontSize: 9,
            bold: true,
            decoration: "underline",
            color: COLORS.ink,
          },
          {
            text: "Platform Administrasi Guru, CBT & Permainan Kelas",
            fontSize: 8,
            color: COLORS.muted,
            margin: [0, 2, 0, 0],
          },
        ],
      },
      {
        width: "50%",
        alignment: "center",
        stack: [
          { text: `Diterbitkan tanggal ${issuedDateLabel}`, fontSize: 9, color: COLORS.body },
          {
            text: `Mengetahui, Kepala ${schoolName}`,
            fontSize: 9,
            bold: true,
            color: COLORS.ink,
            margin: [0, 2, 0, 36],
          },
          {
            text: principalName,
            fontSize: 9,
            bold: true,
            decoration: "underline",
            color: COLORS.ink,
          },
          {
            text: `NIP / ID: ${principalNip}`,
            fontSize: 8,
            color: COLORS.muted,
            margin: [0, 2, 0, 0],
          },
        ],
      },
    ],
  };
}

function buildSpjDocDefinition(
  input: BillingSpjPdfInput,
  includeLogoImage: boolean
): TDocumentDefinitions {
  const { docType, school, transaction, generatedAtIso } = input;
  const { logoBytes, logoType } = resolveLogoAttachment(school.logoBytes);
  const schoolName = sanitizeExportLine(school.name, "Satuan Pendidikan");
  const schoolAddress = sanitizeExportLine(school.address, "-");
  const schoolNpsn = sanitizeExportLine(school.npsn, "-");
  const invoiceNumber = sanitizeExportLine(transaction.invoice_number, transaction.id);
  const issuedDate = formatDateIndonesian(generatedAtIso);
  const createdDate = formatDateIndonesian(transaction.created_at);
  const paidDate = formatDateIndonesian(transaction.paid_at);
  const expiresDate = formatDateIndonesian(transaction.expires_at);
  const channelLabel =
    PAYMENT_CHANNEL_LABELS[transaction.payment_channel] ?? transaction.payment_channel;
  const statusLabel = PAYMENT_STATUS_LABELS[transaction.status] ?? transaction.status;
  const terbilangText = terbilangRupiah(transaction.amount_idr);

  const content: Content[] = [
    ...buildSchoolLetterhead(
      school,
      includeLogoImage ? logoBytes : null,
      includeLogoImage ? logoType : null
    ),
    {
      text: BILLING_SPJ_PDF_LABELS[docType],
      fontSize: 13,
      bold: true,
      color: COLORS.accent,
      alignment: "center",
      margin: [0, 0, 0, 3],
    },
    {
      text: `Nomor Referensi: ${invoiceNumber}`,
      fontSize: 9.5,
      bold: true,
      color: COLORS.ink,
      alignment: "center",
      margin: [0, 0, 0, 14],
    },
  ];

  if (docType === "quotation") {
    content.push({
      text: `Kepada Yth. Kepala / Bendahara ${schoolName}\n${schoolAddress} (NPSN: ${schoolNpsn})`,
      fontSize: 9.5,
      color: COLORS.body,
      margin: [0, 0, 0, 10],
    });
    content.push({
      text: "Dengan hormat, bersama ini kami sampaikan penawaran harga resmi layanan platform digital LokaAjar sebagai dasar perencanaan pengadaan dan administrasi keuangan sekolah:",
      fontSize: 9.5,
      color: COLORS.body,
      margin: [0, 0, 0, 10],
    });
    content.push(
      buildKeyValueTable([
        ["Nomor Penawaran", `SPH-${invoiceNumber}`],
        ["Tanggal Penawaran", issuedDate],
        ["Berlaku Hingga", expiresDate !== "-" ? expiresDate : issuedDate],
        ["Model Biaya", "Tarif datar per sekolah (tanpa biaya per siswa)"],
        ["Pembaruan", "Manual (tanpa perpanjangan otomatis / non-auto-renew)"],
      ])
    );
    content.push(buildLineItemTable(transaction));
    content.push({
      text: `Terbilang: ${terbilangText}`,
      fontSize: 9.5,
      bold: true,
      italics: true,
      color: COLORS.ink,
      margin: [0, 0, 0, 8],
    });
    content.push({
      text: "Catatan Pengadaan: Harga di atas sudah bersifat final tanpa biaya tersembunyi. Dokumen Invoice dan Kwitansi SPJ tersedia otomatis pada menu Pengaturan Sekolah -> Langganan & Kuota.",
      fontSize: 8.5,
      color: COLORS.muted,
      margin: [0, 0, 0, 4],
    });
  } else if (docType === "invoice") {
    content.push(
      buildKeyValueTable([
        ["Nomor Invoice", invoiceNumber],
        ["Tanggal Terbit", createdDate],
        ["Batas Pembayaran", expiresDate],
        ["Status Tagihan", statusLabel],
        ["Ditagihkan Kepada", `${schoolName} (NPSN: ${schoolNpsn})`],
        ["Alamat Instansi", schoolAddress],
        ["Kanal Pembayaran", channelLabel],
      ])
    );
    content.push(buildLineItemTable(transaction));
    content.push({
      text: `Terbilang: ${terbilangText}`,
      fontSize: 9.5,
      bold: true,
      italics: true,
      color: COLORS.ink,
      margin: [0, 0, 0, 8],
    });
    if (transaction.status === "PAID") {
      content.push({
        text: `Status Pembayaran: LUNAS pada tanggal ${paidDate}. Kwitansi SPJ resmi dapat diunduh sebagai bukti pertanggungjawaban keuangan sekolah.`,
        fontSize: 9,
        bold: true,
        color: COLORS.successInk,
        margin: [0, 0, 0, 4],
      });
    }
  } else {
    content.push({
      table: {
        dontBreakRows: true,
        widths: ["100%"],
        body: [
          [
            {
              text: `STATUS PEMBAYARAN: ${statusLabel} · TANGGAL PELUNASAN: ${paidDate}`,
              bold: true,
              fontSize: 9.5,
              color: COLORS.successInk,
              fillColor: COLORS.successBg,
              alignment: "center",
            },
          ],
        ],
      },
      layout: GRID_LAYOUT,
      margin: [0, 0, 0, 12],
    });
    content.push(
      buildKeyValueTable([
        ["Nomor Kwitansi / Invoice", invoiceNumber],
        ["Sudah Terima Dari", `${schoolName} (NPSN: ${schoolNpsn})`],
        ["Alamat Instansi", schoolAddress],
        ["Uang Sejumlah", `${formatRupiahIdr(transaction.amount_idr)} (${terbilangText})`],
        [
          "Untuk Pembayaran",
          `${sanitizeExportLine(transaction.item_title, "Layanan LokaAjar")} — ${sanitizeExportLine(transaction.item_description, "-")}`,
        ],
        ["Kanal Pembayaran", channelLabel],
        ["Tanggal Lunas", paidDate],
      ])
    );
    content.push(buildLineItemTable(transaction));
  }

  content.push(buildSignatureColumns(school, docType, issuedDate));

  return {
    info: {
      title: `${BILLING_SPJ_PDF_LABELS[docType]} - ${invoiceNumber}`,
      author: "LokaAjar",
      subject: BILLING_SPJ_PDF_LABELS[docType],
      creator: "LokaAjar",
      producer: "LokaAjar Billing SPJ Export",
    },
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT],
    defaultStyle: {
      font: "Helvetica",
      fontSize: 9.5,
      color: COLORS.body,
      lineHeight: 1.3,
    },
    footer: (currentPage, pageCount) => ({
      margin: [PDF_MARGIN_20MM_PT, 8, PDF_MARGIN_20MM_PT, 0],
      columns: [
        {
          text: `${schoolName} | Dokumen SPJ Resmi LokaAjar`,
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
    content,
  };
}

/**
 * Generates an A4 Portrait school-letterhead PDF (`%PDF-`) for
 * Surat Penawaran Harga (`quotation`), Invoice (`invoice`), or Kwitansi SPJ (`receipt`).
 * Enforces `PAID` status before rendering `receipt`.
 */
export async function generateBillingSpjPdf(input: BillingSpjPdfInput): Promise<Buffer> {
  if (input.docType === "receipt" && input.transaction.status !== "PAID") {
    throw new Error("Kwitansi SPJ hanya dapat diterbitkan untuk transaksi berstatus PAID.");
  }

  ensurePdfMakeConfigured();

  const { logoBytes, logoType } = resolveLogoAttachment(input.school.logoBytes);
  if (logoBytes && logoType) {
    try {
      const defWithLogo = buildSpjDocDefinition(input, true);
      return await pdfmake.createPdf(defWithLogo).getBuffer();
    } catch {
      // Fall back gracefully to text-only letterhead if image decoding fails.
    }
  }

  const defWithoutLogo = buildSpjDocDefinition(input, false);
  return pdfmake.createPdf(defWithoutLogo).getBuffer();
}
