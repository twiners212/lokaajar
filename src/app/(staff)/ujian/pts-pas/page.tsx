import * as React from "react";
import type { Metadata } from "next";

import { PtsPasWorkspace } from "@/components/staff/ujian/pts-pas-workspace";

export const metadata: Metadata = {
  title: "Orkestrasi PTS/PAS Sekolah",
};

/**
 * School-wide PTS/PAS Exam Event & Room Orchestration page (`SCR-07`, `FR-013`).
 */
export default function PtsPasPage() {
  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary py-8 text-sm">Memuat orkestrasi PTS/PAS...</div>
      }
    >
      <PtsPasWorkspace />
    </React.Suspense>
  );
}
