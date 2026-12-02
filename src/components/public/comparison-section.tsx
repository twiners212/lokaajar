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
  return (
    <section
      id="perbandingan"
      className="border-hairline mx-auto max-w-7xl border-t px-4 py-16 sm:px-6 lg:px-8"
    >
      <div className="mb-8 max-w-2xl">
        <h2 className="text-text-primary mb-2 text-2xl font-semibold tracking-tight">
          Pekerjaan rutin sekolah, jauh lebih ringkas
        </h2>
        <p className="text-text-secondary text-base leading-relaxed text-pretty">
          Perbandingan alur kerja guru dan panitia ujian setiap semester.
        </p>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Tabel perbandingan alur kerja"
        className="border-hairline bg-elevated focus-visible:outline-ring w-full overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2"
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
                className="bg-brand-tint text-brand w-5/12 px-6 py-4 text-[13px] font-semibold"
              >
                Dengan LokaAjar
              </th>
            </tr>
          </thead>
          <tbody className="divide-hairline divide-y">
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.task}>
                <td className="text-text-primary px-6 py-4 text-base font-semibold">{row.task}</td>
                <td className="text-text-secondary px-6 py-4 text-[15px] leading-relaxed">
                  {row.manual}
                </td>
                <td className="bg-brand-tint text-text-primary px-6 py-4 text-[15px] leading-relaxed">
                  {row.lokaajar}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
