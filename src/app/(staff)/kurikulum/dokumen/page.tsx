import * as React from "react";
import type { Metadata } from "next";

import { CurriculumEditorWorkspace } from "@/components/staff/kurikulum/curriculum-editor-workspace";

export const metadata: Metadata = {
  title: "Dokumen Saya — Kurikulum 13/2025",
};

/**
 * Staff Curriculum Document Generator & Structured Editor page (`SCR-04`, `FR-006`, `FR-007`).
 */
export default function DokumenKurikulumPage() {
  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary py-8 text-sm">
          Memuat Generator &amp; Editor Dokumen Kurikulum...
        </div>
      }
    >
      <CurriculumEditorWorkspace />
    </React.Suspense>
  );
}
