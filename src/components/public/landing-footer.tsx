import Link from "next/link";

/**
 * Clean minimal footer for public pages.
 */
export function LandingFooter() {
  return (
    <footer className="border-hairline bg-elevated border-t">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 sm:flex-row sm:px-6 lg:px-8">
        <p className="text-text-secondary text-[13px] font-medium">© 2026 LokaAjar</p>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <Link
            href="/masuk"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-[13px] font-medium transition-colors duration-150"
          >
            Masuk Ruang Kerja
          </Link>
          <Link
            href="/syarat-ketentuan"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-[13px] font-medium transition-colors duration-150"
          >
            Syarat &amp; Ketentuan
          </Link>
          <Link
            href="/kebijakan-privasi"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-[13px] font-medium transition-colors duration-150"
          >
            Kebijakan Privasi (UU PDP)
          </Link>
        </div>
      </div>
    </footer>
  );
}
