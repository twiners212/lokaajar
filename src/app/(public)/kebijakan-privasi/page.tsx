import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Database, FileText, Lock, ShieldCheck, Trash2, UserX } from "lucide-react";

import { LandingFooter } from "@/components/public/landing-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Kebijakan Privasi (UU PDP & PP TUNAS) — LokaAjar",
  description:
    "Kebijakan privasi dan pelindungan data pribadi anak serta satuan pendidikan LokaAjar sesuai UU No. 27 Tahun 2022 (UU PDP), PP No. 33 Tahun 2026, dan PP TUNAS.",
};

const PRIVACY_PILLARS = [
  {
    icon: UserX,
    title: "Minimisasi Data Anak (PP TUNAS)",
    description:
      "Siswa tidak dibuatkan akun permanen, tidak dimintai email atau nomor telepon, dan tidak dikenai pelacakan iklan maupun profiling komersial.",
  },
  {
    icon: ShieldCheck,
    title: "Zero Student PII ke AI / LLM",
    description:
      "Modul AI terpisah dari tabel siswa, hasil ujian, dan buku nilai. Seluruh input guru melewati allowlist kurikulum dan penyaringan PII.",
  },
  {
    icon: Database,
    title: "PostgreSQL FORCE RLS Multi-Tenant",
    description:
      "Data setiap sekolah diisolasi di lapisan server dan database menggunakan FORCE ROW LEVEL SECURITY serta penyimpanan berkas berprefiks tenant.",
  },
  {
    icon: Trash2,
    title: "Hak Hapus Data 7 Hari (Right to Erasure)",
    description:
      "Admin Sekolah dapat mengekspor arsip data sekolah dan mengajukan penghapusan permanen dengan jendela pembatalan 7 hari kalender.",
  },
] as const;

const PRIVACY_SECTIONS = [
  {
    number: "1",
    title: "Dasar Hukum & Peran Pengendali vs. Pemroses Data",
    paragraphs: [
      "Kebijakan Privasi ini disusun selaras dengan Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP), Peraturan Pemerintah Nomor 33 Tahun 2026, serta Peraturan Pemerintah Nomor 17 Tahun 2025 tentang Pelindungan Anak di Ruang Digital (PP TUNAS).",
      "Dalam operasional platform, Sekolah / Lembaga Pendidikan bertindak sebagai Pengendali Data Pribadi atas data pendidik, peserta didik, dan nilai akademik. LokaAjar bertindak sebagai Pemroses Data Pribadi yang memproses data hanya sesuai instruksi terdokumentasi dari Sekolah. Admin Sekolah dapat mengunduh dokumen Perjanjian Pemrosesan Data Sekolah (School DPA) resmi langsung melalui menu Pengaturan → Privasi & Data.",
    ],
  },
  {
    number: "2",
    title: "Minimisasi Data Peserta Didik (Pasal 25 UU PDP & PP TUNAS)",
    paragraphs: [
      "LokaAjar merancang gerbang ujian dan permainan kelas siswa tanpa akun permanen. Siswa tidak diminta mendaftar akun, tidak diminta alamat email, nomor telepon, maupun kata sandi, serta bebas dari iklan dan pelacak perilaku komersial.",
      "Untuk mengikuti ujian atau 3 mode permainan kelas resmi (Kuis Serentak, Tarik Tambang Tim, dan Tantangan Kelas), siswa hanya menggunakan Kode Sesi/Ruang sementara, PIN sesi dari guru, serta pemilihan nama kelas atau nama tampilan yang diizinkan guru dengan token sesi berjangka pendek.",
    ],
  },
  {
    number: "3",
    title: "Kebijakan Privasi AI (Zero Student PII to LLM)",
    paragraphs: [
      "Lapisan ai-gateway LokaAjar secara arsitektural tidak memiliki akses baca ke tabel data siswa (students), jawaban ujian (exam_answers), percobaan ujian (exam_attempts), maupun buku nilai (gradebook_entries). Nama siswa, NIS/NISN, dan nilai akademik tidak pernah dikirimkan ke penyedia model AI eksternal.",
      "Sebelum permintaan pembuatan draf dokumen kurikulum atau draf butir soal dikirimkan, sistem hanya meneruskan field kurikulum terstruktur melalui allowlist dan menjalankan penyaringan pola PII (email, nomor telepon, NIK/NISN). Pemrosesan AI memakai konfigurasi komersial tanpa pelatihan ulang model (zero training).",
    ],
  },
  {
    number: "4",
    title: "Isolasi Multi-Tenant, Penyimpanan Privat & Keamanan Log",
    paragraphs: [
      "Setiap permintaan terautentikasi memverifikasi tenant_id dari sesi server yang ditandatangani (bukan dari input klien) dan mengeksekusi kueri di dalam transaksi database yang menerapkan PostgreSQL FORCE ROW LEVEL SECURITY.",
      "Berkas sekolah seperti logo kop surat dan gambar soal disimpan pada bucket privat dengan prefiks khusus tenant dan diakses hanya menggunakan Signed URL berumur pendek (maksimal 120 detik). Seluruh catatan log aplikasi dan pemantauan error secara otomatis menyensor kata sandi, token, cookie, PIN, email, serta nama/NIS siswa.",
    ],
  },
  {
    number: "5",
    title: "Hak Akses, Portabilitas & Hak Penghapusan Data (7-Day Erasure)",
    paragraphs: [
      "Admin Sekolah berhak mengunduh salinan lengkap data operasional sekolah (profil sekolah, daftar kelas, mata pelajaran, ringkasan dokumen kurikulum, dan rekap nilai) dalam format terstruktur kapan saja melalui menu Pengaturan → Privasi & Data.",
      "Admin Sekolah juga berhak mengajukan penghapusan akun dan data instansi (Right to Erasure) dengan konfirmasi ulang kata sandi. Permintaan penghapusan masuk ke status menunggu (DELETION_PENDING) selama 7 (tujuh) hari kalender agar sekolah dapat membatalkan jika terjadi kesalahan; setelah 7 hari, seluruh baris data sekolah pada database dan seluruh berkas Storage milik tenant dihapus permanen.",
    ],
  },
  {
    number: "6",
    title: "Pemberitahuan Insiden Pelindungan Data",
    paragraphs: [
      "Apabila terjadi insiden kegagalan pelindungan data pribadi yang berdampak pada data sekolah, LokaAjar berkomitmen menyampaikan pemberitahuan tertulis kepada Admin Sekolah terdampak dan otoritas pelindungan data yang berwenang paling lambat 3×24 jam (72 jam) sejak insiden teridentifikasi.",
    ],
  },
] as const;

export default function KebijakanPrivasiPage() {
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
              href="/syarat-ketentuan"
              className="text-text-secondary hover:text-text-primary hidden px-2 text-sm font-medium transition-colors sm:inline-block"
            >
              Syarat &amp; Ketentuan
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
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">UU No. 27/2022 (UU PDP)</Badge>
            <Badge variant="info">PP No. 33/2026 &amp; PP TUNAS</Badge>
          </div>
        </div>

        <section className="border-hairline bg-elevated mb-8 rounded-lg border p-6 sm:p-8">
          <div className="mb-3 flex items-center gap-2">
            <Lock className="text-brand h-5 w-5" aria-hidden="true" />
            <span className="text-brand text-xs font-semibold tracking-wider uppercase">
              Pelindungan Data Pribadi &amp; Anak
            </span>
          </div>
          <h1 className="text-text-primary mb-3 text-2xl font-semibold tracking-tight sm:text-3xl">
            Kebijakan Privasi LokaAjar
          </h1>
          <p className="text-text-secondary text-[15px] leading-relaxed">
            Komitmen teknis dan tata kelola LokaAjar dalam melindungi data satuan pendidikan serta
            peserta didik K-12 sesuai UU No. 27 Tahun 2022 (UU PDP), PP No. 33 Tahun 2026, dan PP
            No. 17 Tahun 2025 (PP TUNAS).
          </p>
          <div className="border-hairline bg-subtle mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-xs">
            <span className="text-text-secondary">
              School DPA tersedia bagi Admin Sekolah di{" "}
              <strong className="text-text-primary">Pengaturan → Privasi &amp; Data</strong>.
            </span>
            <Link
              href="/syarat-ketentuan"
              className="text-brand hover:text-brand-hover inline-flex items-center gap-1 font-semibold"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Baca Syarat &amp; Ketentuan</span>
            </Link>
          </div>
        </section>

        <section
          aria-label="Ringkasan komitmen privasi LokaAjar"
          className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          {PRIVACY_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="border-hairline bg-elevated flex items-start gap-3 rounded-lg border p-5"
              >
                <div className="bg-brand-tint text-brand shrink-0 rounded-md p-2">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-text-primary text-sm font-semibold">{pillar.title}</h2>
                  <p className="text-text-secondary mt-1 text-xs leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </div>
            );
          })}
        </section>

        <div className="flex flex-col gap-5">
          {PRIVACY_SECTIONS.map((section) => (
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
