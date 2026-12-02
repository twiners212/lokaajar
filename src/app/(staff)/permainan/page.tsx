import * as React from "react";
import type { Metadata } from "next";

import { PermainanWorkspace } from "@/components/staff/permainan/permainan-workspace";

export const metadata: Metadata = {
  title: "Permainan Kelas",
};

/**
 * Staff Classroom Games lobby & launcher page (`SCR-11`, `FR-016`).
 */
export default function PermainanPage() {
  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary py-8 text-sm">Memuat daftar permainan kelas...</div>
      }
    >
      <PermainanWorkspace />
    </React.Suspense>
  );
}
