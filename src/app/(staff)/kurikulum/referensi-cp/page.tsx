import type { Metadata } from "next";

import { CpReferencesView } from "@/components/staff/cp-references-view";

export const metadata: Metadata = {
  title: "Referensi CP Permendikdasmen 13/2025",
};

/**
 * Permendikdasmen No. 13/2025 CP & 8 Dimensi Profil Lulusan reference page (`FR-004`).
 */
export default function ReferensiCpPage() {
  return <CpReferencesView />;
}
