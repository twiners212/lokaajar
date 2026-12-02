import * as React from "react";
import type { Metadata } from "next";

import { PresensiWorkspace } from "@/components/staff/nilai/presensi-workspace";

export const metadata: Metadata = {
  title: "Presensi Kelas",
};

/**
 * Staff Classroom Attendance page (`Presensi Kelas`, `FR-015`).
 */
export default function PresensiPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat Presensi Kelas...</div>}
    >
      <PresensiWorkspace />
    </React.Suspense>
  );
}
