import type { Metadata } from "next";
import { Instrument_Serif, Plus_Jakarta_Sans } from "next/font/google";

import { ThemeProvider } from "@/components/theme-provider";

import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-instrument-serif",
  display: "swap",
});

const DEFAULT_METADATA_DESCRIPTION =
  "Platform ruang kerja akademik untuk sekolah Indonesia: administrasi kurikulum Permendikdasmen 13/2025, bank soal & ujian tahan sinyal, analisis butir soal CTT, buku nilai, dan permainan kelas.";

function resolveMetadataBase(): URL {
  const rawUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (rawUrl) {
    try {
      return new URL(rawUrl);
    } catch {
      // Fallback safely when build environment omits or passes a non-URL placeholder
    }
  }
  return new URL("https://lokaajar.vercel.app");
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "LokaAjar — Ruang Kerja Akademik Terpadu K-12",
    template: "%s | LokaAjar",
  },
  description: DEFAULT_METADATA_DESCRIPTION,
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: "LokaAjar",
    title: "LokaAjar — Ruang Kerja Akademik Terpadu K-12",
    description: DEFAULT_METADATA_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "LokaAjar — Ruang Kerja Akademik Terpadu K-12",
    description: DEFAULT_METADATA_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${instrumentSerif.variable}`}
    >
      <body className="bg-canvas text-text-primary min-h-screen font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
