"use client";

import * as React from "react";
import { Menu, X } from "lucide-react";
import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV_ANCHORS = [
  { href: "#fitur", label: "Fitur" },
  { href: "#perbandingan", label: "Perbandingan" },
  { href: "#harga-sekolah", label: "Harga Sekolah" },
  { href: "#tanya-jawab", label: "Tanya Jawab" },
] as const;

/**
 * Sticky public top navigation bar following Editorial Academic Clarity tokens.
 */
export function LandingHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const toggleButtonRef = React.useRef<HTMLButtonElement>(null);

  const closeMobileMenu = React.useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        toggleButtonRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  return (
    <header className="border-hairline bg-elevated sticky top-0 z-30 border-b">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2.5">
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
          {NAV_ANCHORS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-text-secondary hover:text-text-primary text-sm font-semibold transition-colors duration-150"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <ThemeToggle className="h-11 w-11 md:h-9 md:w-9" />

          <a
            href="#uji-coba"
            className={cn(
              buttonVariants({ variant: "default", size: "default" }),
              "min-h-11 px-3 text-xs sm:px-4 sm:text-sm md:hidden"
            )}
          >
            Coba Gratis
          </a>

          <button
            ref={toggleButtonRef}
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="landing-mobile-menu"
            aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className={cn(
              buttonVariants({ variant: "outline", size: "icon" }),
              "border-hairline bg-elevated text-text-primary h-11 w-11 md:hidden"
            )}
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>

          <div className="hidden items-center gap-2 md:flex">
            <Link href="/masuk" className={buttonVariants({ variant: "ghost", size: "default" })}>
              Masuk
            </Link>
            <Link
              href="/daftar"
              className={buttonVariants({ variant: "default", size: "default" })}
            >
              Uji Coba 30 Hari
            </Link>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div
          id="landing-mobile-menu"
          className="border-hairline bg-elevated border-t px-4 pt-2 pb-4 md:hidden"
        >
          <nav aria-label="Navigasi seluler" className="flex flex-col gap-1">
            {NAV_ANCHORS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={closeMobileMenu}
                className="text-text-primary hover:bg-subtle flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors duration-150"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="border-hairline mt-3 border-t pt-3">
            <Link
              href="/masuk"
              onClick={closeMobileMenu}
              className={cn(
                buttonVariants({ variant: "secondary", size: "default" }),
                "min-h-11 w-full"
              )}
            >
              Masuk
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
