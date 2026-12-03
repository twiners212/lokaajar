"use client";

import * as React from "react";
import { CheckCircle2, QrCode } from "lucide-react";
import Link from "next/link";

import { JoinByCodeForm } from "@/components/auth/join-by-code-form";
import { RegisterSchoolForm } from "@/components/auth/register-school-form";
import { SignInForm } from "@/components/auth/sign-in-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEditorialGsap } from "@/lib/gsap";
import { cn } from "@/lib/utils";

export type AuthPortalTab = "masuk" | "daftar" | "kode";

export interface AuthPortalProps {
  defaultTab: AuthPortalTab;
}

const ARCHIPELAGO_DOTS = [
  { cx: 32, cy: 40, r: 3, opacity: 0.45 },
  { cx: 42, cy: 48, r: 3, opacity: 0.5 },
  { cx: 50, cy: 58, r: 3, opacity: 0.55 },
  { cx: 58, cy: 66, r: 4, opacity: 0.8 },
  { cx: 68, cy: 76, r: 3, opacity: 0.52 },
  { cx: 78, cy: 86, r: 3, opacity: 0.48 },
  { cx: 88, cy: 96, r: 3, opacity: 0.55 },
  { cx: 98, cy: 106, r: 3, opacity: 0.46 },
  { cx: 114, cy: 122, r: 3, opacity: 0.5 },
  { cx: 128, cy: 124, r: 3, opacity: 0.56 },
  { cx: 142, cy: 126, r: 4.5, opacity: 0.85 },
  { cx: 156, cy: 128, r: 3, opacity: 0.6 },
  { cx: 170, cy: 130, r: 3, opacity: 0.52 },
  { cx: 186, cy: 136, r: 3.5, opacity: 0.72 },
  { cx: 204, cy: 138, r: 3, opacity: 0.48 },
  { cx: 222, cy: 138, r: 3, opacity: 0.45 },
  { cx: 146, cy: 54, r: 3, opacity: 0.46 },
  { cx: 158, cy: 58, r: 3, opacity: 0.52 },
  { cx: 170, cy: 54, r: 3, opacity: 0.48 },
  { cx: 158, cy: 78, r: 4, opacity: 0.78 },
  { cx: 172, cy: 70, r: 3, opacity: 0.55 },
  { cx: 204, cy: 54, r: 3, opacity: 0.48 },
  { cx: 216, cy: 58, r: 3, opacity: 0.52 },
  { cx: 210, cy: 72, r: 4, opacity: 0.82 },
  { cx: 206, cy: 86, r: 3, opacity: 0.52 },
  { cx: 274, cy: 78, r: 3.5, opacity: 0.72 },
  { cx: 308, cy: 86, r: 3, opacity: 0.46 },
  { cx: 322, cy: 90, r: 3, opacity: 0.52 },
  { cx: 336, cy: 94, r: 3, opacity: 0.56 },
  { cx: 348, cy: 102, r: 4, opacity: 0.82 },
  { cx: 362, cy: 106, r: 3, opacity: 0.52 },
] as const;

const TRUST_BULLETS = [
  "1 Email Multi-Peran",
  "Ujian Siswa Tanpa Aplikasi & Tanpa Akun",
  "Siap Cetak PDF Berkop & e-Rapor",
] as const;

/**
 * Centered 2-column SCR-01 authentication and onboarding portal.
 */
export function AuthPortal({ defaultTab }: AuthPortalProps) {
  const [activeTab, setActiveTab] = React.useState<AuthPortalTab>(defaultTab);
  const [showStudentNote, setShowStudentNote] = React.useState(false);
  const portalRef = React.useRef<HTMLDivElement>(null);
  const prevTabRef = React.useRef<AuthPortalTab>(defaultTab);

  useEditorialGsap(portalRef, ({ gsap }) => {
    gsap.from("[data-gsap-auth-enter]", {
      y: 12,
      opacity: 0,
      duration: 0.45,
      ease: "power2.out",
      clearProps: "transform,opacity",
    });
  });

  useEditorialGsap(
    portalRef,
    ({ gsap }) => {
      if (prevTabRef.current === activeTab) {
        return;
      }
      prevTabRef.current = activeTab;
      gsap.fromTo(
        "[data-gsap-auth-panel]",
        { y: 6, opacity: 0.45 },
        {
          y: 0,
          opacity: 1,
          duration: 0.28,
          ease: "power2.out",
          clearProps: "transform,opacity",
        }
      );
    },
    activeTab
  );

  return (
    <div
      ref={portalRef}
      className="flex min-h-screen w-full flex-col items-center justify-center gap-6 px-4 py-8"
    >
      <main
        data-gsap-auth-enter=""
        className="border-hairline bg-elevated grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-lg border md:grid-cols-2"
      >
        <aside className="border-hairline bg-subtle relative flex flex-col justify-center overflow-hidden border-b p-8 md:border-r md:border-b-0">
          <svg
            viewBox="0 0 400 180"
            fill="none"
            aria-hidden="true"
            className="text-brand mb-6 h-auto w-full select-none"
          >
            <g className="opacity-[0.38] dark:opacity-[0.28]">
              <path
                d="M58 66 L142 126 L210 72 L274 78 L348 102"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
              <path
                d="M142 126 L186 136 L222 138"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
              <path d="M158 78 L210 72" stroke="currentColor" strokeWidth="1.25" />
            </g>
            {ARCHIPELAGO_DOTS.map((dot, idx) => (
              <circle
                key={idx}
                cx={dot.cx}
                cy={dot.cy}
                r={dot.r}
                fill="currentColor"
                fillOpacity={dot.opacity}
              />
            ))}
          </svg>

          <div className="relative z-10 flex flex-col items-start gap-4">
            <div className="flex flex-col gap-1">
              <Link href="/" className="flex min-h-11 items-center gap-2.5">
                <svg width="32" height="32" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <rect width="28" height="28" rx="6" fill="#1E40AF" />
                  <rect x="6" y="7" width="7" height="14" rx="1.5" fill="#FFFFFF" />
                  <rect x="15" y="7" width="7" height="6" rx="1.5" fill="#FFFFFF" />
                  <rect x="15" y="15" width="7" height="6" rx="1.5" fill="#93C5FD" />
                </svg>
                <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
                  LokaAjar
                </h1>
              </Link>
              <p className="text-text-secondary text-[15px]">
                Ruang Kerja Digital Sekolah &amp; Bimbel
              </p>
            </div>

            <ul className="border-hairline flex w-full flex-col gap-3 border-t pt-4">
              {TRUST_BULLETS.map((bullet) => (
                <li
                  key={bullet}
                  className="text-text-primary flex items-center gap-2 text-[13px] font-medium"
                >
                  <CheckCircle2 className="text-success h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="bg-elevated flex flex-col">
          <Tabs
            value={activeTab}
            onValueChange={(next) => setActiveTab(next as AuthPortalTab)}
            className="flex h-full flex-col"
          >
            <TabsList aria-label="Pilihan akses akun" className="w-full">
              <TabsTrigger
                value="masuk"
                className="min-h-11 shrink-0 px-3 text-xs sm:px-4 sm:text-[13px]"
              >
                Masuk
              </TabsTrigger>
              <TabsTrigger
                value="daftar"
                className="min-h-11 min-w-0 flex-1 px-2 text-xs sm:text-[13px]"
              >
                Daftar Sekolah
                <span className="hidden md:inline">&nbsp;(Uji Coba 30 Hari)</span>
              </TabsTrigger>
              <TabsTrigger
                value="kode"
                className="min-h-11 shrink-0 px-2.5 text-xs sm:px-3 sm:text-[13px]"
              >
                Gabung via Kode
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-1 flex-col justify-center gap-5 p-6 sm:p-8">
              <div data-gsap-auth-panel="">
                <TabsContent value="masuk">
                  <SignInForm />
                </TabsContent>

                <TabsContent value="daftar">
                  <RegisterSchoolForm />
                </TabsContent>

                <TabsContent value="kode">
                  <JoinByCodeForm />
                </TabsContent>
              </div>

              <div className="flex items-center gap-3">
                <div className="border-hairline flex-1 border-t" aria-hidden="true" />
                <span className="text-text-secondary text-xs font-medium whitespace-nowrap">
                  Siswa ingin ikut ujian atau game?
                </span>
                <div className="border-hairline flex-1 border-t" aria-hidden="true" />
              </div>

              <div className="flex flex-col gap-2">
                <Link
                  href="/masuk-ujian"
                  onClick={() => setShowStudentNote(true)}
                  className={cn(buttonVariants({ variant: "secondary" }), "min-h-11 w-full")}
                >
                  <QrCode className="text-brand h-4 w-4" aria-hidden="true" />
                  <span>Masuk sebagai Siswa (Kode Sesi / QR)</span>
                </Link>
                <p className="text-text-secondary text-center text-xs">
                  {showStudentNote
                    ? "Mengarahkan ke gerbang ujian siswa (/masuk-ujian)..."
                    : "Gerbang siswa (/masuk-ujian) menerima Kode Sesi & PIN tanpa perlu akun permanen."}
                </p>
              </div>
            </div>
          </Tabs>
        </div>
      </main>

      <footer className="flex w-full max-w-4xl items-center justify-between gap-4 px-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link
            href="/"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-xs font-medium transition-colors duration-150"
          >
            Beranda
          </Link>
          <Link
            href="/syarat-ketentuan"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-xs font-medium transition-colors duration-150"
          >
            Syarat &amp; Ketentuan
          </Link>
          <Link
            href="/kebijakan-privasi"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center text-xs font-medium transition-colors duration-150"
          >
            Kebijakan Privasi
          </Link>
        </div>

        <ThemeToggle className="h-11 w-11 md:h-9 md:w-9" />
      </footer>
    </div>
  );
}
