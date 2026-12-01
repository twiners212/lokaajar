import { BookOpenCheck, ClipboardCheck, Gamepad2, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const CORE_PILLARS = [
  {
    title: "Kurikulum & Dokumen",
    description:
      "Penyusunan Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD terstruktur sesuai referensi CP Permendikdasmen No. 13 Tahun 2025 serta Pustaka Bersama sekolah.",
    icon: BookOpenCheck,
    tag: "Pilar 1",
  },
  {
    title: "Bank Soal & Ujian Tahan Sinyal",
    description:
      "Ujian berbasis peramban ponsel dengan penyimpanan lokal IndexedDB, sinkronisasi bertahap, pengawasan 3-strike, dan orkestrasi ruang PTS/PAS.",
    icon: ClipboardCheck,
    tag: "Pilar 2",
  },
  {
    title: "Analisis CTT & Buku Nilai",
    description:
      "Penilaian otomatis objektif, koreksi esai terpadu, analisis butir soal CTT deterministik, pengelompokan KKTP, dan ekspor format e-Rapor.",
    icon: ShieldCheck,
    tag: "Pilar 3",
  },
  {
    title: "Permainan Kelas Interaktif",
    description:
      "Tiga mode permainan terfokus — Kuis Serentak, Tarik Tambang Tim, dan Tantangan Kelas — lengkap dengan rekap topik paling banyak salah.",
    icon: Gamepad2,
    tag: "Pilar 4",
  },
] as const;

export default function HomePage() {
  return (
    <div className="bg-canvas text-text-primary min-h-screen">
      <header className="border-hairline bg-elevated border-b">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="bg-brand text-primary-foreground inline-flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold">
              LA
            </span>
            <span className="text-base font-semibold tracking-tight">LokaAjar</span>
            <Badge variant="brand">Fondasi M0</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="success">Status Sistem Aktif</Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <section className="max-w-3xl space-y-4">
          <Badge variant="info">Editorial Academic Clarity · Phase 1 MVP</Badge>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Ruang Kerja Akademik Terpadu untuk Sekolah Indonesia
          </h1>
          <p className="text-text-secondary text-base leading-relaxed">
            LokaAjar menyatukan perencanaan kurikulum, evaluasi ujian ponsel yang tahan gangguan
            sinyal, analisis psikometri CTT deterministik, dan permainan kelas dalam satu lingkungan
            multi-tenant yang terisolasi.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button>Ajukan Uji Coba 30 Hari</Button>
            <Button variant="secondary">Masuk Ruang Kerja Staf</Button>
          </div>
        </section>

        <section
          aria-label="Empat Pilar Utama LokaAjar"
          className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {CORE_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <Card key={pillar.title} className="flex flex-col justify-between">
                <CardHeader className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="border-hairline bg-subtle text-brand inline-flex h-9 w-9 items-center justify-center rounded-md border">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <Badge variant="outline">{pillar.tag}</Badge>
                  </div>
                  <CardTitle>{pillar.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription className="leading-relaxed">
                    {pillar.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </section>

        <section className="mt-10">
          <Card className="bg-elevated">
            <CardContent className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-text-primary font-serif text-xl">
                  Kop Dokumen Akademik Resmi Siap Cetak A4
                </p>
                <p className="text-text-secondary text-sm">
                  Seluruh angka evaluasi, kuota AI, dan waktu ujian dirender dengan presisi{" "}
                  <span className="tabular-nums">tabular-nums</span> serta kontras WCAG 2.1 AA.
                </p>
              </div>
              <div className="border-hairline flex items-center gap-4 border-t pt-3 sm:border-t-0 sm:pt-0">
                <div className="text-right">
                  <p className="text-text-secondary text-xs font-medium">Uji Coba Sekolah</p>
                  <p className="text-brand text-lg font-semibold tabular-nums">
                    30 Hari · 100 Unit AI
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
