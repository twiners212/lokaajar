import * as React from "react";
import type { Metadata } from "next";

import { ProctorMonitorView } from "@/components/staff/ujian/proctor-monitor-view";

export const metadata: Metadata = {
  title: "Layar Pantau Ujian",
};

/**
 * Distraction-Free Fullscreen Live Proctor page (`SCR-08`, `FR-012`, `FR-013`).
 */
export default async function UjianPantauPage({
  params,
}: Readonly<{
  params: Promise<{ id: string }>;
}>) {
  const { id } = await params;

  return (
    <React.Suspense
      fallback={
        <div className="text-text-secondary flex min-h-screen items-center justify-center p-6 text-sm">
          Memuat layar pantau pengawas...
        </div>
      }
    >
      <ProctorMonitorView sessionId={id} />
    </React.Suspense>
  );
}
