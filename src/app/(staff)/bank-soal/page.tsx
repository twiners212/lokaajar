import * as React from "react";
import type { Metadata } from "next";

import { BankSoalWorkspace } from "@/components/staff/bank-soal/bank-soal-workspace";

export const metadata: Metadata = {
  title: "Bank Soal & Impor Word/Excel",
};

/**
 * Staff Question Bank & Word/Excel Import page (`SCR-06`, `FR-009`).
 */
export default function BankSoalPage() {
  return (
    <React.Suspense
      fallback={<div className="text-text-secondary py-8 text-sm">Memuat Bank Soal...</div>}
    >
      <BankSoalWorkspace />
    </React.Suspense>
  );
}
