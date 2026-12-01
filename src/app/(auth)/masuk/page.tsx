import type { Metadata } from "next";

import { AuthPortal } from "@/components/auth/auth-portal";

export const metadata: Metadata = {
  title: "Masuk — Ruang Kerja Digital Sekolah",
  description:
    "Masuk ke ruang kerja staf LokaAjar atau bergabung menggunakan kode undangan sekolah.",
};

/**
 * Staff sign-in page (SCR-01) defaulting to the Masuk tab.
 */
export default function MasukPage() {
  return <AuthPortal defaultTab="masuk" />;
}
