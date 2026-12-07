"use client";

import * as React from "react";

import { useEditorialGsap } from "@/lib/gsap";

const COMPARISON_ROWS = [
  {
    task: "Prota, Promes, ATP, dan RPM",
    manual: "Diketik ulang setiap semester di berkas Word terpisah",
    lokaajar: "Terhubung dari satu mapel & CP, unduh Word dan PDF berkop",
  },
  {
    task: "Ujian di Ponsel Siswa",
    manual: "Siswa wajib instal aplikasi, jawaban hilang saat sinyal putus",
    lokaajar: "Buka via browser dengan QR/kode, IndexedDB auto-save & 3-strike lock",
  },
  {
    task: "Analisis Butir Soal & Remedial",
    manual: "Hitung rumus kesukaran dan daya beda manual di Excel",
    lokaajar: "Analisis CTT otomatis, daftar remedial KKTP PDF & ekspor Excel e-Rapor",
  },
  {
    task: "Pelaksanaan PTS / PAS",
    manual: "Jadwal ruang, daftar hadir, dan berita acara dibuat terpisah",
    lokaajar: "Sesi per ruang dengan token, layar pengawas real-time & dokumen siap cetak",
  },
  {
    task: "Kuis & Aktivitas Kelas",
    manual: "Kertas soal terpisah atau tanya jawab lisan tanpa rekap nilai",
    lokaajar: "3 mode permainan kelas langsung dari bank soal, mendukung Mode Tanpa Proyektor",
  },
] as const;

/**
 * Before-vs-after workflow comparison table for teachers and exam committees.
 */
export function ComparisonSection() {
  const sectionRef = React.useRef<HTMLElement>(null);

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".comparison-reveal", {
      y: 14,
      opacity: 0,
      duration: 0.45,
      ease: "power2.out",
      stagger: 0.06,
      immediateRender: false,
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: sectionRef.current,
        start: "top 85%",
        once: true,
      },
    });
  });

  return (
    <section id="perbandingan" ref={sectionRef} className="border-hairline bg-canvas border-t">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <h2 className="text-text-primary mb-2 text-2xl font-semibold tracking-tight">
            Pekerjaan rutin sekolah, jauh lebih ringkas
          </h2>
          <p className="text-text-secondary text-base leading-relaxed text-pretty">
            Perbandingan alur kerja guru dan panitia ujian setiap semester.
          </p>
        </div>

        <div className="flex flex-col gap-4 sm:hidden">
          {COMPARISON_ROWS.map((row) => (
            <article
              key={row.task}
              className="comparison-reveal border-hairline bg-elevated rounded-lg border p-4"
            >
              <h3 className="text-text-primary mb-3 text-base font-semibold">{row.task}</h3>
              <div className="border-hairline mb-2.5 border-b pb-2.5">
                <p className="text-text-secondary mb-1 text-xs font-semibold">
                  Cara Manual Biasanya
                </p>
                <p className="text-text-secondary text-sm leading-relaxed">{row.manual}</p>
              </div>
              <div className="border-brand/25 bg-brand-tint/60 rounded-md border p-3">
                <p className="text-brand-on-tint mb-1 text-xs font-semibold">Dengan LokaAjar</p>
                <p className="text-text-primary text-sm leading-relaxed font-medium">
                  {row.lokaajar}
                </p>
              </div>
            </article>
          ))}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel perbandingan alur kerja"
          className="border-hairline bg-elevated focus-visible:outline-ring hidden w-full overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 sm:block"
        >
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-hairline bg-subtle border-b">
                <th
                  scope="col"
                  className="text-text-primary w-1/4 px-6 py-4 text-[13px] font-semibold"
                >
                  Pekerjaan Sekolah
                </th>
                <th
                  scope="col"
                  className="text-text-secondary w-1/3 px-6 py-4 text-[13px] font-semibold"
                >
                  Cara Manual Biasanya
                </th>
                <th
                  scope="col"
                  className="bg-brand-tint/60 text-brand-on-tint w-5/12 px-6 py-4 text-[13px] font-semibold"
                >
                  Dengan LokaAjar
                </th>
              </tr>
            </thead>
            <tbody className="divide-hairline divide-y">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.task} className="comparison-reveal">
                  <td className="text-text-primary px-6 py-4 text-base font-semibold">
                    {row.task}
                  </td>
                  <td className="text-text-secondary px-6 py-4 text-[15px] leading-relaxed">
                    {row.manual}
                  </td>
                  <td className="bg-brand-tint/60 text-text-primary px-6 py-4 text-[15px] leading-relaxed">
                    {row.lokaajar}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
