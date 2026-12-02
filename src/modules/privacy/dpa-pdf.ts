import pdfmake from "pdfmake";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { ensurePdfMakeConfigured, PDF_MARGIN_20MM_PT } from "../document-export/pdf-exporter";
import { sanitizeExportLine } from "../document-export/types";

export interface SchoolDpaSchoolMeta {
  tenant_id: string;
  name: string;
  institution_type: string;
  npsn: string | null;
  address: string | null;
  principal_name: string | null;
  principal_nip: string | null;
}

export interface SchoolDpaClause {
  pasal: string;
  judul: string;
  isi: string;
}

export interface SchoolDpaDocumentMetadata {
  document_code: string;
  version: string;
  effective_regulation: string[];
  controller: {
    role: "PENGENDALI_DATA_PRIBADI";
    tenant_id: string;
    name: string;
    institution_type: string;
    npsn: string | null;
    address: string | null;
    principal_name: string | null;
    principal_nip: string | null;
  };
  processor: {
    role: "PEMROSES_DATA_PRIBADI";
    platform_name: string;
    subprocessors_policy: string;
  };
  data_protection_commitments: {
    child_data_minimization: boolean;
    no_permanent_student_accounts: boolean;
    zero_student_pii_to_llm: boolean;
    breach_notification_sla_hours: number;
    deletion_grace_window_days: number;
    tenant_rls_isolation: boolean;
  };
  clauses: SchoolDpaClause[];
}

export function buildSchoolDpaMetadata(school: SchoolDpaSchoolMeta): SchoolDpaDocumentMetadata {
  return {
    document_code: "LOKAAJAR-DPA-UUPDP-2026",
    version: "1.0.0",
    effective_regulation: [
      "Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)",
      "Peraturan Pemerintah Nomor 33 Tahun 2026 tentang Pelaksanaan UU PDP",
      "Peraturan Pemerintah Nomor 17 Tahun 2025 tentang Tata Kelola Penyelenggaraan Sistem Elektronik dalam Pelindungan Anak (PP TUNAS)",
    ],
    controller: {
      role: "PENGENDALI_DATA_PRIBADI",
      tenant_id: school.tenant_id,
      name: school.name,
      institution_type: school.institution_type,
      npsn: school.npsn,
      address: school.address,
      principal_name: school.principal_name,
      principal_nip: school.principal_nip,
    },
    processor: {
      role: "PEMROSES_DATA_PRIBADI",
      platform_name: "LokaAjar (Platform Administrasi Guru, CBT & Game Pembelajaran K-12)",
      subprocessors_policy:
        "Layanan AI hanya memproses metadata kurikulum/butir soal yang telah dibersihkan (PII-scrubbed) dan dilarang keras mengakses data identitas maupun nilai siswa.",
    },
    data_protection_commitments: {
      child_data_minimization: true,
      no_permanent_student_accounts: true,
      zero_student_pii_to_llm: true,
      breach_notification_sla_hours: 72,
      deletion_grace_window_days: 7,
      tenant_rls_isolation: true,
    },
    clauses: [
      {
        pasal: "Pasal 1",
        judul: "Peran Pengendali dan Pemroses Data",
        isi: "Sekolah / Lembaga Pendidikan bertindak sebagai Pengendali Data Pribadi atas data pendidik, peserta didik, dan nilai akademik. LokaAjar bertindak sebagai Pemroses Data Pribadi yang memproses data semata-mata berdasarkan instruksi terdokumentasi dari Sekolah untuk penyelenggaraan administrasi kurikulum, asesmen CBT, buku nilai, dan permainan kelas.",
      },
      {
        pasal: "Pasal 2",
        judul: "Prinsip Minimisasi Data Anak (UU PDP Pasal 25 & PP TUNAS)",
        isi: "Siswa tidak dibuatkan akun permanen, tidak dimintai alamat email, nomor telepon, maupun kata sandi, dan tidak dikenakan pelacakan iklan atau profiling komersial. Akses ujian dan permainan kelas siswa menggunakan kode sesi sementara dan token terikat perangkat.",
      },
      {
        pasal: "Pasal 3",
        judul: "Kebijakan Privasi AI (Zero Student PII to LLM)",
        isi: "Modul ai-gateway LokaAjar secara arsitektural terpisah dari tabel data siswa, hasil ujian, dan buku nilai. Seluruh input guru melewati allowlist kurikulum dan penyaringan pola PII (email, telepon, NIK/NISN) sebelum diteruskan ke penyedia LLM, dengan kebijakan tanpa pelatihan ulang model (zero training).",
      },
      {
        pasal: "Pasal 4",
        judul: "Keamanan Teknis, Isolasi Tenant & Enkripsi",
        isi: "Data setiap Sekolah diisolasi secara berlapis melalui validasi sesi server dan PostgreSQL FORCE ROW LEVEL SECURITY. Berkas sekolah disimpan pada bucket privat berprefiks tenant dengan akses Signed URL berumur maksimal 120 detik, serta catatan log disensor dari data sensitif.",
      },
      {
        pasal: "Pasal 5",
        judul: "Hak Portabilitas & Hak Penghapusan Data (Right to Erasure)",
        isi: "Admin Sekolah dapat mengunduh arsip lengkap data sekolah kapan saja melalui endpoint ekspor privasi, serta mengajukan penghapusan akun dan data sekolah dengan masa tunggu pembatalan 7 (tujuh) hari kalender sebelum seluruh baris basis data dan berkas Storage milik sekolah dihapus permanen.",
      },
      {
        pasal: "Pasal 6",
        judul: "Notifikasi Insiden Kegagalan Pelindungan Data",
        isi: "Dalam hal terjadi insiden kebocoran atau kegagalan pelindungan data pribadi, LokaAjar wajib menyampaikan pemberitahuan tertulis kepada Sekolah terdampak dan otoritas pelindungan data berwenang dalam waktu paling lambat 3x24 jam (72 jam) sejak insiden teridentifikasi.",
      },
    ],
  };
}

export async function generateSchoolDpaPdf(
  school: SchoolDpaSchoolMeta,
  generatedAtIso: string
): Promise<Buffer> {
  ensurePdfMakeConfigured();

  const dpa = buildSchoolDpaMetadata(school);
  const content: Content[] = [
    {
      text: "PERJANJIAN PEMROSESAN DATA SEKOLAH (SCHOOL DPA)",
      fontSize: 13,
      bold: true,
      color: "#1E40AF",
      alignment: "center",
      margin: [0, 0, 0, 4],
    },
    {
      text: "Kepatuhan UU No. 27 Tahun 2022 (UU PDP), PP No. 33 Tahun 2026 & PP No. 17 Tahun 2025 (PP TUNAS)",
      fontSize: 8.5,
      color: "#475569",
      alignment: "center",
      margin: [0, 0, 0, 12],
    },
    {
      table: {
        widths: [140, "*"],
        body: [
          [
            { text: "Pengendali Data (Sekolah)", bold: true, fontSize: 9, fillColor: "#EFF6FF" },
            { text: sanitizeExportLine(school.name), fontSize: 9 },
          ],
          [
            { text: "NPSN / Alamat", bold: true, fontSize: 9, fillColor: "#EFF6FF" },
            {
              text: `${sanitizeExportLine(school.npsn ?? "-")} | ${sanitizeExportLine(school.address ?? "-")}`,
              fontSize: 9,
            },
          ],
          [
            { text: "Pemroses Data", bold: true, fontSize: 9, fillColor: "#EFF6FF" },
            { text: sanitizeExportLine(dpa.processor.platform_name), fontSize: 9 },
          ],
          [
            { text: "Kode & Tanggal Dokumen", bold: true, fontSize: 9, fillColor: "#EFF6FF" },
            {
              text: `${dpa.document_code} (v${dpa.version}) | ${generatedAtIso.slice(0, 10)}`,
              fontSize: 9,
            },
          ],
        ],
      },
      layout: {
        hLineWidth: () => 0.6,
        vLineWidth: () => 0.6,
        hLineColor: () => "#CBD5E1",
        vLineColor: () => "#CBD5E1",
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 4,
        paddingBottom: () => 4,
      },
      margin: [0, 0, 0, 12],
    },
  ];

  for (const clause of dpa.clauses) {
    content.push({
      stack: [
        {
          text: `${clause.pasal} — ${clause.judul}`,
          fontSize: 10,
          bold: true,
          color: "#0F172A",
          margin: [0, 6, 0, 2],
        },
        {
          text: clause.isi,
          fontSize: 9,
          color: "#1E293B",
          lineHeight: 1.35,
          margin: [0, 0, 0, 4],
        },
      ],
      unbreakable: true,
    });
  }

  content.push({
    margin: [0, 18, 0, 0],
    unbreakable: true,
    columns: [
      {
        width: "50%",
        stack: [
          { text: "Mengetahui / Pengendali Data,", fontSize: 9, color: "#1E293B" },
          {
            text: `Kepala ${sanitizeExportLine(school.name)}`,
            fontSize: 9,
            bold: true,
            margin: [0, 2, 0, 36],
          },
          {
            text: sanitizeExportLine(
              school.principal_name ?? "(...................................)"
            ),
            fontSize: 9,
            bold: true,
          },
          {
            text: `NIP. ${sanitizeExportLine(school.principal_nip ?? "-")}`,
            fontSize: 8.5,
            color: "#475569",
          },
        ],
      },
      {
        width: "50%",
        stack: [
          { text: "Pemroses Data,", fontSize: 9, color: "#1E293B" },
          { text: "Pengelola Platform LokaAjar", fontSize: 9, bold: true, margin: [0, 2, 0, 36] },
          { text: "Tim Pelindungan Data LokaAjar", fontSize: 9, bold: true },
          { text: "Referensi: LOKAAJAR-DPA-UUPDP-2026", fontSize: 8.5, color: "#475569" },
        ],
      },
    ],
  });

  const docDefinition: TDocumentDefinitions = {
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT, PDF_MARGIN_20MM_PT],
    defaultStyle: {
      font: "Helvetica",
      fontSize: 9.5,
      color: "#1E293B",
    },
    content,
  };

  return pdfmake.createPdf(docDefinition).getBuffer();
}
