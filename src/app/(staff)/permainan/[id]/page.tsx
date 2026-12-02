import * as React from "react";
import type { Metadata } from "next";

import { GameArenaView } from "@/components/staff/permainan/game-arena-view";

export const metadata: Metadata = {
  title: "Arena Proyektor Permainan Kelas",
};

/**
 * Staff Classroom Games 16:9 Projector Arena & Post-Game Summary page (`SCR-11`, `FR-016`).
 */
export default async function PermainanArenaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat arena permainan...</div>}
    >
      <GameArenaView sessionId={id} />
    </React.Suspense>
  );
}
