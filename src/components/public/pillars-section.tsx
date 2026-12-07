"use client";

import * as React from "react";
import { BarChart3, FileText, Gamepad2, Smartphone } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useEditorialGsap } from "@/lib/gsap";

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
 * Four integrated Phase 1 MVP pillars displayed in a 2x2 bordered grid.
 */
export function PillarsSection() {
  const sectionRef = React.useRef<HTMLElement>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".pillar-card", {
      y: 16,
      opacity: 0,
      duration: 0.5,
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
    <section id="fitur" ref={sectionRef} className="border-hairline bg-subtle/50 border-t">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <h2 className="text-text-primary mb-2 text-2xl font-semibold tracking-tight">
            Empat pilar ruang kerja sekolah dalam satu langganan
          </h2>
          <p className="text-text-secondary text-base leading-relaxed text-pretty">
            Setiap modul berbagi data mata pelajaran, kelas, dan siswa yang sama tanpa salin-tempel
            antar aplikasi.
          </p>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <Card
                key={pillar.title}
                className="pillar-card hover:border-brand/50 flex h-full flex-col transition-colors duration-150"
              >
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-3">
                  <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <CardTitle className="text-lg font-semibold">{pillar.title}</CardTitle>
                    <p className="text-text-secondary text-[13px] font-medium">{pillar.subtitle}</p>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-text-secondary text-[15px] leading-relaxed text-pretty">
                    {pillar.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
