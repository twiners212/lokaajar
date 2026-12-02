import * as React from "react";
import type { Metadata } from "next";

import { GradebookWorkspace } from "@/components/staff/nilai/gradebook-workspace";

export const metadata: Metadata = {
  title: "Buku Nilai & e-Rapor",
};

/**
 * Staff Gradebook & e-Rapor Export page (`SCR-10`, `FR-015`).
 */
export default function NilaiPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat Buku Nilai...</div>}
    >
      <GradebookWorkspace />
    </React.Suspense>
  );
}
