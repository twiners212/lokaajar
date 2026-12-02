import * as React from "react";
import type { Metadata } from "next";

import { UjianWorkspace } from "@/components/staff/ujian/ujian-workspace";

export const metadata: Metadata = {
  title: "Ujian Kelas & Pengawasan",
};

/**
 * Staff Exam Configuration & Session Management page (`SCR-07`, `FR-010`, `FR-012`).
 */
export default function UjianPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat daftar ujian...</div>}
    >
      <UjianWorkspace />
    </React.Suspense>
  );
}
