import type { MetadataRoute } from "next";

/**
 * Web App Manifest referencing LokaAjar Gerbang LA icons in public/.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LokaAjar — Ruang Kerja Akademik Terpadu K-12",
    short_name: "LokaAjar",
    description:
      "Platform ruang kerja akademik untuk sekolah Indonesia: kurikulum Permendikdasmen 13/2025, bank soal & ujian tahan sinyal, analisis CTT, buku nilai, dan permainan kelas.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF9F6",
    theme_color: "#1E40AF",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
