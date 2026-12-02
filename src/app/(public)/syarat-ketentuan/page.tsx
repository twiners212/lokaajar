import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";

import { LandingFooter } from "@/components/public/landing-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Syarat & Ketentuan Layanan — LokaAjar",
  description:
    "Syarat dan ketentuan penggunaan platform administrasi kurikulum, CBT ujian online, buku nilai, dan permainan kelas LokaAjar untuk sekolah K-12 dan lembaga bimbel di Indonesia.",
};

const TERMS_SECTIONS = [
  {
    number: "1",
    title: "Ruang Lingkup Layanan LokaAjar",
    paragraphs: [
      "LokaAjar adalah platform ruang kerja digital bagi satuan pendidikan jenjang SD/MI, SMP/MTs, SMA/MA, SMK/MAK, serta lembaga bimbingan belajar (bimbel) di Indonesia. Layanan mencakup penyusunan dokumen kurikulum (Prota, Promes, ATP, RPM, Modul Ajar, dan LKPD berbasis Permendikdasmen No. 13 Tahun 2025), pengelolaan Bank Soal, penyelenggaraan ujian berbasis browser (CBT) beserta analisis psikometri CTT, Buku Nilai & ekspor e-Rapor, serta 3 mode permainan kelas resmi (Kuis Serentak, Tarik Tambang Tim, dan Tantangan Kelas).",
      "Sekolah dan lembaga pendidikan bertanggung jawab memastikan bahwa seluruh penggunaan platform sesuai dengan peraturan perundang-undangan pendidikan yang berlaku dan tata tertib internal satuan pendidikan.",
    ],
  },
  {
    number: "2",
    title: "Akun Instansi, Multi-Peran & Tanggung Jawab Admin Sekolah",
    paragraphs: [
      "Setiap sekolah dikelola oleh minimal satu Admin Sekolah (SCHOOL_ADMIN) yang berwenang mengatur identitas dan kop surat sekolah, mengundang atau menonaktifkan akun staf/guru, mengelola Kode Gabung Sekolah, serta menetapkan kombinasi peran staf (SCHOOL_ADMIN, TEACHER, PROCTOR) melalui mekanisme 1 Email Multi-Peran.",
      "Admin Sekolah wajib menjaga kerahasiaan kredensial akun, mengaktifkan kata sandi yang kuat, dan segera menonaktifkan keanggotaan guru atau pengawas yang sudah tidak bertugas di instansi terkait. Seluruh tindakan administratif sensitif tercatat dalam jejak audit sekolah.",
    ],
  },
  {
    number: "3",
    title: "Masa Uji Coba Gratis 30 Hari (Non-Auto-Renew)",
    paragraphs: [
      "Setiap instansi baru memperoleh paket Uji Coba Gratis selama 30 hari kalender dengan kuota 100 unit AI, maksimal 10 akun guru aktif, dan maksimal 60 peserta ujian serentak tanpa memerlukan kartu kredit.",
      "Masa uji coba bersifat non-auto-renew: LokaAjar tidak pernah melakukan penagihan otomatis setelah masa uji coba berakhir. Sekolah hanya beralih ke paket berbayar apabila Admin Sekolah secara sadar memilih paket dan menyelesaikan transaksi melalui menu Pengaturan Sekolah → Langganan & Kuota.",
    ],
  },
  {
    number: "4",
    title: "Paket Langganan, Kuota Unit AI & Dokumen SPJ",
    paragraphs: [
      "Paket berbayar tersedia dalam pilihan Hemat (Rp99.000/bulan atau Rp990.000/tahun), Standar (Rp199.000/bulan atau Rp1.990.000/tahun), dan Sekolah Besar (Rp349.000/bulan atau Rp3.490.000/tahun) dengan tarif datar per sekolah tanpa biaya per siswa. Sekolah juga dapat membeli top-up tambahan +100 unit AI seharga Rp25.000 per paket kapan saja.",
      "1 unit AI digunakan untuk membuat 1 dokumen kurikulum lengkap atau hingga 20 draf butir soal AI, sedangkan penulisan manual serta impor soal/siswa melalui Excel dan Word mengonsumsi 0 unit AI. Apabila terjadi gangguan penyedia AI saat proses pembuatan draf, unit AI dikembalikan otomatis ke saldo sekolah. Setiap transaksi menyediakan Surat Penawaran Harga, Invoice, dan Kwitansi SPJ ber-kop sekolah dalam format PDF setelah status lunas (PAID).",
    ],
  },
  {
    number: "5",
    title: "Keamanan Ujian Browser, Anti-Curang & Batas Pengawasan",
    paragraphs: [
      "Ujian CBT LokaAjar menerapkan waktu selesai otoritatif dari server (UTC), pengikatan sesi pada 1 perangkat aktif (1-device session binding), penyimpanan jawaban sementara di perangkat siswa untuk ketahanan jaringan, serta pencatatan aktivitas keluar halaman (3-strike lock) yang dipantau secara langsung oleh Guru/Pengawas.",
      "Sebagai bentuk transparansi teknis, LokaAjar menyampaikan bahwa sistem ujian berjalan di browser standar tanpa instalasi aplikasi khusus tingkat sistem operasi, sehingga fitur aplikasi mengambang (floating apps) bawaan perangkat tetap memerlukan pengawasan ruang secara langsung oleh Pengawas/Guru dan pengaturan Mode Jangan Ganggu pada perangkat siswa.",
    ],
  },
  {
    number: "6",
    title: "Konten Draf AI & Tanggung Jawab Profesional Pendidik",
    paragraphs: [
      "Seluruh dokumen kurikulum dan draf butir soal yang dihasilkan oleh fitur AI ditandai secara eksplisit sebagai Draf AI. Pendidik wajib meninjau, memverifikasi ketepatan materi serta kunci jawaban, dan menyesuaikan konteks pembelajaran sebelum dokumen dicetak atau soal diujikan kepada peserta didik.",
    ],
  },
  {
    number: "7",
    title: "Hak Kekayaan Intelektual & Hukum yang Berlaku",
    paragraphs: [
      "Seluruh materi pembelajaran, bank soal, data nilai, dan dokumen sekolah yang dibuat atau diunggah oleh satuan pendidikan tetap menjadi milik penuh satuan pendidikan yang bersangkutan. Kode sumber, antarmuka, dan merek dagang LokaAjar dilindungi oleh hukum hak kekayaan intelektual Republik Indonesia.",
      "Syarat dan Ketentuan ini tunduk pada dan ditafsirkan sesuai hukum Negara Kesatuan Republik Indonesia.",
    ],
  },
] as const;

export default function SyaratKetentuanPage() {
  return (
    <>
      <header className="border-hairline bg-elevated sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="28" height="28" rx="6" fill="#1E40AF" />
              <rect x="6" y="7" width="7" height="14" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="7" width="7" height="6" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="15" width="7" height="6" rx="1.5" fill="#93C5FD" />
            </svg>
            <span className="text-text-primary text-lg font-semibold tracking-tight">LokaAjar</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/kebijakan-privasi"
              className="text-text-secondary hover:text-text-primary hidden px-2 text-sm font-medium transition-colors sm:inline-block"
            >
              Kebijakan Privasi
            </Link>
            <ThemeToggle />
            <Link href="/masuk">
              <Button variant="ghost" size="sm">
                Masuk
              </Button>
            </Link>
            <Link href="/daftar">
              <Button variant="default" size="sm">
                Uji Coba 30 Hari
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="text-brand hover:text-brand-hover inline-flex items-center gap-1.5 text-sm font-semibold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Beranda</span>
          </Link>
          <Badge variant="brand">Dokumen Resmi · v1.0.0</Badge>
        </div>

        <section className="border-hairline bg-elevated mb-8 rounded-lg border p-6 sm:p-8">
          <div className="mb-3 flex items-center gap-2">
            <FileText className="text-brand h-5 w-5" aria-hidden="true" />
            <span className="text-brand text-xs font-semibold tracking-wider uppercase">
              Ketentuan Penggunaan Layanan
            </span>
          </div>
          <h1 className="text-text-primary mb-3 text-2xl font-semibold tracking-tight sm:text-3xl">
            Syarat &amp; Ketentuan Layanan LokaAjar
          </h1>
          <p className="text-text-secondary text-[15px] leading-relaxed">
            Berlaku efektif mulai 30 November 2026 bagi seluruh satuan pendidikan (SD/MI, SMP/MTs,
            SMA/MA, SMK/MAK) dan lembaga bimbingan belajar yang menggunakan layanan LokaAjar.
          </p>
          <div className="border-hairline bg-subtle mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-xs">
            <span className="text-text-secondary">
              Uji coba 30 hari tidak diperpanjang otomatis (
              <strong className="text-text-primary">non-auto-renew</strong>).
            </span>
            <Link
              href="/kebijakan-privasi"
              className="text-brand hover:text-brand-hover inline-flex items-center gap-1 font-semibold"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Baca Kebijakan Privasi (UU PDP)</span>
            </Link>
          </div>
        </section>

        <div className="flex flex-col gap-5">
          {TERMS_SECTIONS.map((section) => (
            <article
              key={section.number}
              className="border-hairline bg-elevated rounded-lg border p-6"
            >
              <h2 className="text-text-primary mb-3 text-lg font-semibold tracking-tight">
                {section.number}. {section.title}
              </h2>
              <div className="flex flex-col gap-3">
                {section.paragraphs.map((paragraph, idx) => (
                  <p key={idx} className="text-text-secondary text-[15px] leading-relaxed">
                    {paragraph}
                  </p>
                ))}
              </div>
            </article>
          ))}
        </div>
      </main>

      <LandingFooter />
    </>
  );
}
