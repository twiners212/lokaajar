"use client";

import * as React from "react";
import { Calculator, Gamepad2, Layers, ShieldCheck, WifiOff } from "lucide-react";

import { EditorialSectionBadge } from "@/components/public/editorial-section-badge";
import { buttonVariants } from "@/components/ui/button";
import { useEditorialGsap } from "@/lib/gsap";
import { cn } from "@/lib/utils";

const FACTUAL_METRICS = [
  {
    value: "4 Pilar",
    label: "Ruang Kerja Terpadu",
    icon: Layers,
  },
  {
    value: "100% Offline",
    label: "Simpan Lokal IndexedDB",
    icon: WifiOff,
  },
  {
    value: "0 Biaya AI",
    label: "Analisis CTT & Impor Soal",
    icon: Calculator,
  },
  {
    value: "3 Mode Game",
    label: "Kuis, Tarik Tambang, Tantangan",
    icon: Gamepad2,
  },
] as const;

/**
 * Full-width dark showcase band ([04]) highlighting factual Phase 1 MVP capabilities and UU PDP privacy.
 */
export function ImpactBandSection() {
  const sectionRef = React.useRef<HTMLElement>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".impact-reveal", {
      y: 16,
      opacity: 0,
      duration: 0.48,
      ease: "power2.out",
      stagger: 0.08,
      immediateRender: false,
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: sectionRef.current,
        start: "top 86%",
        once: true,
      },
    });
  });

  return (
    <section
      id="keunggulan"
      ref={sectionRef}
      className="dark:border-hairline bg-[#0B1E4A] text-white dark:border-y dark:bg-[#161624]"
    >
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="impact-reveal flex flex-col items-start gap-4 lg:col-span-4">
            <EditorialSectionBadge number="04" label="Siap Untuk Satu Sekolah" tone="on-dark" />
            <h2 className="text-2xl leading-tight font-semibold tracking-tight text-white sm:text-[28px] sm:leading-[36px]">
              Dirancang untuk Kondisi Nyata Sekolah Indonesia
            </h2>
            <p className="text-[15px] leading-relaxed text-[#DBEAFE] dark:text-[#D4CCFF]">
              Berjalan ringan di browser ponsel siswa tanpa instalasi APK, tetap menyimpan jawaban
              saat Wi-Fi ruang kelas terputus, dan siap dipakai bersama oleh seluruh guru.
            </p>
            <a
              href="#uji-coba"
              className={cn(
                buttonVariants({ size: "lg" }),
                "dark:bg-brand dark:text-primary-foreground dark:hover:bg-brand-hover mt-1 min-h-11 bg-white text-[#0B1E4A] hover:bg-[#F0F2FF]"
              )}
            >
              Mulai Uji Coba Sekolah
            </a>
          </div>

          <div className="impact-reveal grid grid-cols-2 gap-6 lg:col-span-4">
            {FACTUAL_METRICS.map((metric) => {
              const Icon = metric.icon;
              return (
                <div
                  key={metric.value}
                  className="flex flex-col items-center gap-2.5 text-center sm:items-start sm:text-left"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xl font-bold tracking-tight text-white tabular-nums">
                      {metric.value}
                    </span>
                    <span className="text-xs leading-snug font-medium text-[#DBEAFE] dark:text-[#D4CCFF]">
                      {metric.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <aside
            aria-label="Komitmen akses tanpa akun dan privasi UU PDP"
            className="impact-reveal border-hairline bg-elevated text-text-primary flex flex-col gap-4 rounded-2xl border p-6 shadow-md lg:col-span-4"
          >
            <div className="flex items-center gap-3">
              <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-text-primary text-sm font-semibold">
                  Privasi Siswa Sejak Desain Awal
                </p>
                <p className="text-text-secondary text-xs font-medium">
                  Selaras UU PDP &amp; PP TUNAS
                </p>
              </div>
            </div>

            <p className="text-text-secondary text-[15px] leading-relaxed">
              Siswa mengikuti ujian dan permainan kelas melalui QR/kode sesi tanpa akun permanen,
              tanpa iklan, dan dengan <strong className="text-text-primary">0 PII siswa</strong>{" "}
              yang dikirimkan ke penyedia AI.
            </p>

            <div className="border-hairline bg-subtle flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs">
              <span className="text-text-primary font-semibold">
                School DPA &amp; Isolasi Multi-Tenant
              </span>
              <span className="text-brand-on-tint font-mono font-semibold">RLS Aktif</span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
