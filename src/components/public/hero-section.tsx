"use client";

import * as React from "react";
import { BarChart3, CheckCircle2, Cloud, ShieldCheck, Smartphone, WifiOff } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { useEditorialGsap } from "@/lib/gsap";
import { cn } from "@/lib/utils";

const HERO_TRUST_CAPABILITIES = [
  {
    title: "Tanpa Instalasi Siswa",
    detail: "Akses browser via QR & kode sesi",
    icon: Smartphone,
  },
  {
    title: "Offline Auto-Save",
    detail: "Antrean IndexedDB & 3-strike lock",
    icon: WifiOff,
  },
  {
    title: "Analisis CTT & e-Rapor",
    detail: "Psikometri otomatis, 0 biaya AI",
    icon: BarChart3,
  },
  {
    title: "Tanpa Tagihan Otomatis",
    detail: "Uji coba 30 hari penuh sekolah",
    icon: CheckCircle2,
  },
] as const;

const SAMPLE_PROCTOR_ROWS = [
  {
    name: "Nadia Kusuma",
    progress: "Soal 18/30",
    statusLabel: "Tersinkron",
    variant: "success" as const,
  },
  {
    name: "Bagas Pratama",
    progress: "Soal 14/30",
    statusLabel: "Offline Save",
    variant: "warning" as const,
  },
  {
    name: "Raka Wijaya",
    progress: "Keluar 3x",
    statusLabel: "Terkunci",
    variant: "danger" as const,
  },
] as const;

/**
 * Asymmetric 2-column hero on a flat bg-subtle/40 surface with a 4-item bottom capability strip.
 */
export function HeroSection() {
  const sectionRef = React.useRef<HTMLElement>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from("[data-gsap-hero]", {
      y: 12,
      opacity: 0,
      duration: 0.24,
      ease: "power2.out",
      stagger: 0.025,
      clearProps: "transform,opacity",
    });
  });

  return (
    <section ref={sectionRef} className="border-hairline bg-subtle/40 border-b">
      <div className="mx-auto max-w-7xl px-4 pt-12 pb-12 sm:px-6 lg:px-8 lg:pt-14 lg:pb-14">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="flex flex-col items-start gap-6 lg:col-span-6">
            <Badge
              variant="brand"
              role="status"
              data-gsap-hero=""
              className="border-hairline border px-3 py-1"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mendukung Permendikdasmen No. 13 Tahun 2025</span>
            </Badge>

            <h1
              data-gsap-hero=""
              className="text-text-primary text-[28px] leading-[36px] font-bold tracking-tight text-balance md:text-[38px] md:leading-[46px]"
            >
              Ujian Anti-Curang Tanpa Aplikasi,{" "}
              <span className="text-brand">Analisis Soal Otomatis</span>, dan Administrasi Guru
              dalam Satu Ruang Kerja
            </h1>

            <p
              data-gsap-hero=""
              className="text-text-secondary max-w-prose text-base leading-relaxed text-pretty"
            >
              Susun Prota hingga RPM terhubung, jalankan CBT ponsel tahan sinyal putus, analisis
              butir soal otomatis, dan ekspor langsung ke e-Rapor.
            </p>

            <div data-gsap-hero="" className="flex flex-wrap items-center gap-3">
              <a href="#uji-coba" className={cn(buttonVariants({ size: "lg" }), "min-h-11")}>
                Ajukan Uji Coba Gratis 30 Hari
              </a>
              <a
                href="#harga-sekolah"
                className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "min-h-11")}
              >
                Lihat Paket Sekolah
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div
              data-gsap-hero=""
              className="border-hairline bg-elevated flex flex-col gap-3 rounded-2xl border p-3 shadow-md sm:p-4"
            >
              <div className="border-hairline bg-elevated overflow-hidden rounded-xl border">
                <div className="border-hairline bg-elevated flex items-center justify-between gap-2 border-b px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="bg-brand text-primary-foreground inline-flex h-5 w-5 items-center justify-center rounded text-xs font-semibold">
                      LA
                    </span>
                    <span className="text-text-primary text-xs font-medium">SMPN 1 Nusantara</span>
                  </div>
                  <div className="hidden items-center gap-3 sm:flex">
                    <span className="text-text-secondary text-xs font-medium">
                      Kurikulum &amp; Dokumen
                    </span>
                    <span className="text-brand border-brand border-b-2 py-1 text-xs font-semibold">
                      Bank Soal &amp; Ujian
                    </span>
                    <span className="text-text-secondary text-xs font-medium">
                      Analisis &amp; Nilai
                    </span>
                    <span className="text-text-secondary text-xs font-medium">Permainan Kelas</span>
                  </div>
                  <span className="border-hairline bg-subtle text-text-secondary rounded border px-2 py-0.5 font-mono text-xs font-medium tabular-nums">
                    340/500 AI
                  </span>
                </div>

                <div className="border-hairline bg-subtle flex flex-wrap items-center gap-4 border-b px-4 py-1.5">
                  <span className="text-text-secondary text-xs font-medium">Bank Soal</span>
                  <span className="text-brand-on-tint text-xs font-semibold">
                    Pantau Ujian (Live)
                  </span>
                  <span className="text-text-secondary text-xs font-medium">
                    Analisis Butir Soal
                  </span>
                  <span className="text-text-secondary text-xs font-medium">Ekspor e-Rapor</span>
                </div>

                <div className="bg-canvas flex flex-col gap-3 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-text-primary text-[15px] font-semibold">
                        PTS Matematika Kelas VIII-A
                      </p>
                      <p className="text-text-secondary font-mono text-xs font-medium tabular-nums">
                        Token Sesi: 482-910 · 32 Peserta
                      </p>
                    </div>
                    <Badge variant="success" className="tabular-nums">
                      <span className="bg-success h-1.5 w-1.5 rounded-full" aria-hidden="true" />
                      29 Aktif
                    </Badge>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="border-hairline bg-elevated rounded-md border p-3">
                      <p className="text-text-secondary text-xs font-medium">Tersinkron</p>
                      <p className="text-text-primary text-lg font-semibold tabular-nums">29/32</p>
                    </div>
                    <div className="border-hairline bg-elevated rounded-md border p-3">
                      <p className="text-text-secondary text-xs font-medium">Simpan Lokal</p>
                      <p className="text-warning text-lg font-semibold tabular-nums">2</p>
                    </div>
                    <div className="border-hairline bg-elevated rounded-md border p-3">
                      <p className="text-text-secondary text-xs font-medium">3-Strike Lock</p>
                      <p className="text-danger text-lg font-semibold tabular-nums">1</p>
                    </div>
                  </div>

                  <div className="border-hairline bg-elevated divide-hairline divide-y rounded-md border">
                    {SAMPLE_PROCTOR_ROWS.map((row) => (
                      <div
                        key={row.name}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="text-text-primary text-[13px] font-medium">
                          {row.name}
                        </span>
                        <span className="text-text-secondary text-xs font-medium tabular-nums">
                          {row.progress}
                        </span>
                        <Badge variant={row.variant}>{row.statusLabel}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-hairline bg-elevated w-full overflow-hidden rounded-xl border md:w-72 md:self-end">
                <div className="border-hairline bg-elevated flex items-center justify-between gap-2 border-b px-3 py-2">
                  <span className="text-text-primary font-mono text-xs font-semibold tabular-nums">
                    No. 18 · 42:15
                  </span>
                  <Badge variant="success" role="status">
                    <Cloud className="h-3 w-3" aria-hidden="true" />
                    <span>Tersinkron</span>
                  </Badge>
                </div>
                <div className="bg-canvas flex flex-col gap-2 p-3">
                  <p className="text-text-primary text-[13px] leading-snug">
                    Jika gradien garis melalui (2, 4) dan (6, 12), maka nilainya adalah...
                  </p>
                  <div className="flex flex-col gap-1.5 text-xs font-medium tabular-nums">
                    <div className="border-hairline bg-elevated text-text-primary rounded border px-3 py-1.5">
                      A. 1
                    </div>
                    <div className="border-brand bg-brand-tint text-brand-on-tint rounded border px-3 py-1.5 font-semibold">
                      B. 2
                    </div>
                    <div className="border-hairline bg-elevated text-text-primary rounded border px-3 py-1.5">
                      C. 4
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <ul
          data-gsap-hero=""
          aria-label="Keunggulan inti LokaAjar"
          className="border-hairline mt-10 grid grid-cols-1 gap-4 border-t pt-8 sm:grid-cols-2 lg:grid-cols-4"
        >
          {HERO_TRUST_CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="border-hairline bg-elevated flex items-center gap-3 rounded-xl border px-4 py-3 shadow-2xs"
              >
                <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-text-primary text-[13px] font-semibold">{item.title}</p>
                  <p className="text-text-secondary text-xs leading-snug">{item.detail}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
