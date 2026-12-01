import * as React from "react";
import type { Metadata } from "next";

import { TaskHubView } from "@/components/staff/task-hub-view";

export const metadata: Metadata = {
  title: "Beranda Kerja",
};

/**
 * Staff Task Hub page (SCR-02).
 */
export default function BerandaPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat beranda kerja...</div>}
    >
      <TaskHubView />
    </React.Suspense>
  );
}
