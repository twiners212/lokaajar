import Link from "next/link";

import { LokaAjarLogoMark } from "@/components/brand/lokaajar-logo";

const FOOTER_NAVIGATION_LINKS = [
  { href: "#fitur", label: "Empat Pilar" },
  { href: "#perbandingan", label: "Perbandingan" },
  { href: "#harga-sekolah", label: "Harga Sekolah" },
  { href: "#keunggulan", label: "Keunggulan" },
  { href: "#tanya-jawab", label: "Tanya Jawab" },
] as const;

const FOOTER_PRODUCT_LINKS = [
  { href: "#fitur", label: "Kurikulum 13/2025" },
  { href: "/masuk-ujian", label: "CBT Ponsel Offline" },
  { href: "#perbandingan", label: "Analisis CTT & e-Rapor" },
  { href: "/main", label: "3 Mode Permainan Kelas" },
] as const;

const FOOTER_LEGAL_LINKS = [
  { href: "/masuk", label: "Masuk Ruang Kerja" },
  { href: "/daftar", label: "Uji Coba 30 Hari" },
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
  { href: "/kebijakan-privasi", label: "Kebijakan Privasi" },
] as const;

/**
 * Structured 4-column editorial footer (2-column compact grid on mobile) with dark copyright bar.
 */
export function LandingFooter() {
  return (
    <footer className="border-hairline bg-subtle/50 border-t">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-6 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:gap-8 lg:px-8 lg:py-12">
        <div className="col-span-2 flex flex-col gap-2.5 lg:col-span-4 lg:gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 self-start">
            <LokaAjarLogoMark size={28} />
            <div className="flex flex-col leading-tight">
              <span className="text-text-primary text-lg font-semibold tracking-tight">
                LokaAjar
              </span>
              <span className="text-text-secondary text-[11px] font-medium">
                Ruang Kerja Akademik K-12
              </span>
            </div>
          </Link>
          <p className="text-text-secondary max-w-sm text-[13px] leading-relaxed sm:text-sm">
            Ruang kerja digital terpadu untuk sekolah dan lembaga bimbel Indonesia: administrasi
            Permendikdasmen 13/2025, CBT tahan sinyal putus, analisis CTT, dan permainan kelas.
          </p>
        </div>

        <nav
          aria-label="Navigasi halaman utama"
          className="col-span-1 flex flex-col gap-1.5 lg:col-span-2 lg:gap-2"
        >
          <h2 className="text-text-primary text-xs font-bold tracking-wider uppercase">Navigasi</h2>
          <ul className="flex flex-col gap-0.5">
            {FOOTER_NAVIGATION_LINKS.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="text-text-secondary hover:text-text-primary inline-flex min-h-9 items-center text-[13px] font-medium transition-colors duration-150 sm:text-sm"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav
          aria-label="Pilar produk LokaAjar"
          className="col-span-1 flex flex-col gap-1.5 lg:col-span-3 lg:gap-2"
        >
          <h2 className="text-text-primary text-xs font-bold tracking-wider uppercase">
            Pilar Produk
          </h2>
          <ul className="flex flex-col gap-0.5">
            {FOOTER_PRODUCT_LINKS.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className="text-text-secondary hover:text-text-primary inline-flex min-h-9 items-center text-[13px] font-medium transition-colors duration-150 sm:text-sm"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav
          aria-label="Akses dan dokumen hukum"
          className="border-hairline col-span-2 flex flex-col gap-2 border-t pt-5 lg:col-span-3 lg:border-t-0 lg:pt-0"
        >
          <h2 className="text-text-primary text-xs font-bold tracking-wider uppercase">
            Legal &amp; Privasi
          </h2>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5 lg:flex lg:flex-col">
            {FOOTER_LEGAL_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="text-text-secondary hover:text-text-primary inline-flex min-h-9 items-center text-[13px] font-medium transition-colors duration-150 sm:text-sm"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="dark:border-hairline dark:text-text-primary bg-[#0B1E4A] text-white dark:border-t dark:bg-[#121216]">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-3.5 sm:flex-row sm:px-6 sm:py-4 lg:px-8">
          <p className="dark:text-text-secondary text-xs font-medium text-[#DBEAFE]">
            © 2026 LokaAjar · Ruang Kerja Akademik K-12
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1">
            <Link
              href="/syarat-ketentuan"
              className="dark:text-text-secondary dark:hover:text-text-primary inline-flex min-h-10 items-center text-xs font-medium text-[#DBEAFE] transition-colors hover:text-white"
            >
              Syarat &amp; Ketentuan
            </Link>
            <Link
              href="/kebijakan-privasi"
              className="dark:text-text-secondary dark:hover:text-text-primary inline-flex min-h-10 items-center text-xs font-medium text-[#DBEAFE] transition-colors hover:text-white"
            >
              Kebijakan Privasi (UU PDP)
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
