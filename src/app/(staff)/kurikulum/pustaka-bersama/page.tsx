import * as React from "react";
import type { Metadata } from "next";

import { SharedLibraryWorkspace } from "@/components/staff/kurikulum/shared-library-workspace";

export const metadata: Metadata = {
  title: "Pustaka Bersama Sekolah",
};

/**
 * Staff Shared Curriculum Library page (`SCR-05`, `FR-008`).
 */
export default function PustakaBersamaPage() {
  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary py-8 text-sm">Memuat Pustaka Bersama Sekolah...</div>
      }
    >
      <SharedLibraryWorkspace />
    </React.Suspense>
  );
}
