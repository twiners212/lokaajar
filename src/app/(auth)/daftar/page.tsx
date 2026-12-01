import type { Metadata } from "next";

import { AuthPortal } from "@/components/auth/auth-portal";

export const metadata: Metadata = {
  title: "Daftar Sekolah (Uji Coba 30 Hari)",
  description:
    "Daftarkan instansi sekolah atau bimbel Anda untuk uji coba gratis LokaAjar selama 30 hari.",
};

/**
 * School trial registration page (SCR-01) defaulting to the Daftar Sekolah tab.
 */
export default function DaftarPage() {
  return <AuthPortal defaultTab="daftar" />;
}
