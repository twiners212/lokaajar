"use client";

import * as React from "react";
import { ArrowRight, BarChart3, FileText, Gamepad2, Smartphone } from "lucide-react";

import { EditorialSectionBadge } from "@/components/public/editorial-section-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useEditorialGsap } from "@/lib/gsap";
import { cn } from "@/lib/utils";

const PILLARS = [
  {
    title: "Administrasi Kurikulum 13/2025",
    subtitle: "Prota, Promes, ATP, RPM, LKPD",
    description:
      "Susun Prota, Promes, ATP, RPM, hingga LKPD dari capaian pembelajaran yang sama, lalu unduh format Word & PDF berkop resmi sekolah.",
    icon: FileText,
  },
  {
    title: "CBT Ponsel Anti-Curang & Offline",
    subtitle: "Akses QR/Kode tanpa akun, PTS/PAS",
    description:
      "Siswa masuk lewat QR atau kode sesi tanpa membuat akun. Jawaban tersimpan otomatis di IndexedDB saat sinyal putus, lengkap dengan 3-strike lock.",
    icon: Smartphone,
  },
  {
    title: "Analisis Butir Soal CTT & e-Rapor",
    subtitle: "Tingkat kesukaran, daya beda, KKTP",
    description:
      "Hitung tingkat kesukaran dan daya beda otomatis setelah ujian selesai, cetak daftar remedial KKTP PDF, dan ekspor nilai ke format Excel e-Rapor.",
    icon: BarChart3,
  },
  {
    title: "3 Mode Permainan Kelas",
    subtitle: "Kuis Serentak, Tarik Tambang Tim, Tantangan Kelas",
    description:
      "Ubah soal dari bank soal menjadi Kuis Serentak, Tarik Tambang Tim, atau Tantangan Kelas. Tersedia Mode Tanpa Proyektor dan penugasan PR.",
    icon: Gamepad2,
  },
] as const;

/**
 * Four integrated Phase 1 MVP pillars ([01]) in an asymmetric split + 4-column card grid.
 */
export function PillarsSection() {
  const sectionRef = React.useRef<HTMLElement>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".pillar-card", {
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
    <section id="fitur" ref={sectionRef} className="bg-canvas">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="flex flex-col items-start gap-4 lg:sticky lg:top-24 lg:col-span-4">
            <EditorialSectionBadge number="01" label="Empat Pilar Terpadu" />
            <h2 className="text-text-primary text-2xl leading-tight font-semibold tracking-tight sm:text-[26px] sm:leading-[34px]">
              Empat pilar ruang kerja sekolah dalam satu langganan
            </h2>
            <p className="text-text-secondary text-[15px] leading-relaxed text-pretty">
              Setiap modul berbagi data mata pelajaran, kelas, dan siswa yang sama tanpa
              salin-tempel antar aplikasi.
            </p>
            <a
              href="#perbandingan"
              className={cn(
                buttonVariants({ variant: "outline", size: "default" }),
                "mt-1 min-h-11"
              )}
            >
              <span>Lihat Perbandingan Alur</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:col-span-8 lg:grid-cols-4 lg:gap-4">
            {PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card
                  key={pillar.title}
                  className="pillar-card hover:border-brand/60 flex h-full flex-col transition-colors duration-150"
                >
                  <CardHeader className="flex flex-col items-start gap-3 space-y-0 p-5 pb-3">
                    <div className="bg-brand-tint text-brand-on-tint flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <CardTitle className="text-[16px] leading-snug font-semibold">
                        {pillar.title}
                      </CardTitle>
                      <p className="text-text-secondary text-xs font-medium">{pillar.subtitle}</p>
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <p className="text-text-secondary text-sm leading-relaxed text-pretty">
                      {pillar.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
