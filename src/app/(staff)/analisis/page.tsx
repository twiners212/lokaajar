import * as React from "react";
import type { Metadata } from "next";

import { AnalisisWorkspace } from "@/components/staff/analisis/analisis-workspace";

export const metadata: Metadata = {
  title: "Hasil Ujian, Koreksi Esai & Analisis CTT",
};

/**
 * Exam Results, Manual Essay Grading, CTT Psychometrics & KKTP Mastery page (`SCR-09`, `FR-014`).
 */
export default function AnalisisPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat analisis ujian...</div>}
    >
      <AnalisisWorkspace />
    </React.Suspense>
  );
}
