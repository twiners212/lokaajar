import * as React from "react";
import type { Metadata } from "next";

import { SettingsWorkspace } from "@/components/staff/settings/settings-workspace";

export const metadata: Metadata = {
  title: "Pengaturan Sekolah",
};

/**
 * School administration settings page (SCR-03).
 */
export default function PengaturanPage() {
  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary py-8 text-sm">Memuat pengaturan sekolah...</div>
      }
    >
      <SettingsWorkspace />
    </React.Suspense>
  );
}
