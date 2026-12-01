import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

/**
 * Sticky public top navigation bar following Editorial Academic Clarity tokens.
 */
export function LandingHeader() {
  return (
    <header className="border-hairline bg-elevated sticky top-0 z-30 border-b">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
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

        <nav aria-label="Navigasi utama" className="hidden items-center gap-8 md:flex">
          <a
            href="#fitur"
            className="text-text-secondary hover:text-text-primary text-sm font-semibold transition-colors duration-150"
          >
            Fitur
          </a>
          <a
            href="#perbandingan"
            className="text-text-secondary hover:text-text-primary text-sm font-semibold transition-colors duration-150"
          >
            Perbandingan
          </a>
          <a
            href="#harga-sekolah"
            className="text-text-secondary hover:text-text-primary text-sm font-semibold transition-colors duration-150"
          >
            Harga Sekolah
          </a>
          <a
            href="#tanya-jawab"
            className="text-text-secondary hover:text-text-primary text-sm font-semibold transition-colors duration-150"
          >
            Tanya Jawab
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          <Link href="/masuk">
            <Button variant="ghost" size="default">
              Masuk
            </Button>
          </Link>
          <Link href="/daftar">
            <Button variant="default" size="default">
              Uji Coba 30 Hari
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}
