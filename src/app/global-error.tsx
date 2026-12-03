"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { initSentryClient } from "@/lib/sentry";
import "./globals.css";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    if (initSentryClient()) {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <html lang="id">
      <body className="bg-canvas text-text-primary min-h-screen font-sans antialiased">
        <main className="flex min-h-screen items-center justify-center px-4 py-12">
          <section
            role="alert"
            className="border-hairline bg-elevated w-full max-w-md rounded-lg border p-6 sm:p-8"
          >
            <div className="bg-danger-bg text-danger-fg mb-4 inline-flex h-10 w-10 items-center justify-center rounded-md">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-text-primary text-xl font-bold tracking-tight">
              Terjadi gangguan tak terduga
            </h1>
            <p className="text-text-secondary mt-2 text-sm leading-relaxed">
              Sistem mengalami kendala sementara saat memuat halaman ini. Silakan muat ulang halaman
              untuk melanjutkan aktivitas Anda.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => reset()}
                className="bg-brand text-primary-foreground hover:bg-brand-hover focus-visible:outline-ring inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Muat Ulang Halaman
              </button>
              <Link
                href="/"
                className="border-hairline bg-elevated text-text-primary hover:bg-subtle focus-visible:outline-ring inline-flex h-10 items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                Kembali ke Beranda
              </Link>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
