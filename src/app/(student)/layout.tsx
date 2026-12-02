import type { Metadata } from "next";
import * as React from "react";

export const metadata: Metadata = {
  title: {
    default: "Ruang Ujian Siswa",
    template: "%s | LokaAjar",
  },
  description: "Antarmuka ujian siswa LokaAjar yang ringan, fokus, dan tahan sinyal.",
};

/**
 * Ultra-light zero-chrome layout for student exam routes (`DESIGN.md` §3.2, `NFR-001`).
 */
export default function StudentLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div className="bg-canvas text-text-primary min-h-screen">{children}</div>;
}
