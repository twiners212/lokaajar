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
 * Minimal public topbar (64px desktop / 56px mobile): transparent over Warm Paper at the
 * top of the page, transitioning to Pure White + 1px hairline border once scrolled.
 */
export function LandingHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);
  const toggleButtonRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 8);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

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
    <header
      className={cn(
        "sticky top-0 z-30 transition-colors duration-200",
        scrolled || mobileMenuOpen
          ? "border-hairline bg-elevated border-b"
          : "border-b border-transparent bg-transparent"
      )}
    >
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 md:h-16 lg:px-8">
        <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="bg-brand text-primary-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[13px] font-bold tracking-wide"
          >
            LA
          </span>
          <span className="text-text-primary text-lg leading-tight font-bold tracking-tight">
            LokaAjar
          </span>
          <span className="sr-only"> — Beranda</span>
        </Link>

        <nav aria-label="Navigasi utama" className="hidden items-center gap-7 md:flex">
          {NAV_ANCHORS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-text-secondary hover:text-text-primary after:bg-brand relative py-1.5 text-sm font-semibold transition-colors duration-150 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:rounded-full after:transition-transform after:duration-150 hover:after:scale-x-100 focus-visible:after:scale-x-100"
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
              "h-10 min-h-10 px-3 text-xs sm:px-4 sm:text-sm md:hidden"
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
