import * as React from "react";
import type { Metadata } from "next";

import { StudentGameController } from "@/components/student/game/student-game-controller";

export const metadata: Metadata = {
  title: "Kontroler Permainan Kelas",
  description: "Bergabung ke permainan kelas LokaAjar tanpa akun siswa.",
};

/**
 * Ultra-light zero-chrome student classroom game controller (`SCR-13C`, `NFR-001`, `FR-016`).
 */
export default function StudentGamePage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto flex min-h-screen w-full max-w-md items-center justify-center px-4">
          <p className="text-text-secondary text-sm">Memuat kontroler permainan...</p>
        </div>
      }
    >
      <StudentGameController />
    </React.Suspense>
  );
}
