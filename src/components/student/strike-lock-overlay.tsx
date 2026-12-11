"use client";

import * as React from "react";
import { CloudDoneIcon, HandRaisedIcon, LockIcon } from "@/components/student/icons";

export interface StrikeLockOverlayProps {
  examTitle: string;
  formattedTimer: string;
  strikeCount: number;
  maxStrikes: number;
  answeredCount: number;
  totalQuestions: number;
  studentName: string;
}

/**
 * Unbypassable SCR-13B 3-strike lock screen (`FR-012`, `DESIGN.md` §5.2).
 * Intentionally contains ZERO self-unlock, close, or bypass buttons.
 */
export function StrikeLockOverlay({
  examTitle,
  formattedTimer,
  strikeCount,
  maxStrikes,
  answeredCount,
  totalQuestions,
  studentName,
}: StrikeLockOverlayProps) {
  return (
    <div
      data-testid="strike-lock-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="strike-lock-heading"
      className="bg-danger-bg fixed inset-0 z-50 flex flex-col overflow-y-auto dark:bg-[#7F1D1D]"
    >
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col md:max-w-[680px]">
        <header className="bg-elevated border-hairline sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-text-primary truncate text-sm font-semibold">{examTitle}</span>
            <span className="text-brand shrink-0 text-sm font-semibold tabular-nums">
              {formattedTimer}
            </span>
          </div>

          <span className="bg-success-bg text-success-fg inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap">
            <CloudDoneIcon className="h-3.5 w-3.5 shrink-0" />
            <span>Jawaban Aman Tersimpan</span>
          </span>
        </header>

        <main className="bg-danger-bg flex flex-1 items-center justify-center px-4 py-6 dark:bg-[#7F1D1D]">
          <section className="bg-elevated border-danger flex w-full flex-col items-center gap-4 rounded-lg border-2 p-6 text-center shadow-none dark:border-[#FCA5A5]">
            <div className="flex flex-col items-center gap-3">
              <div className="bg-danger-bg text-danger flex h-16 w-16 items-center justify-center rounded-full dark:bg-[#7F1D1D] dark:text-[#FCA5A5]">
                <LockIcon className="h-8 w-8" />
              </div>
              <span className="bg-danger inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold text-white tabular-nums dark:bg-[#FCA5A5] dark:text-[#7F1D1D]">
                Pelanggaran {strikeCount} / {maxStrikes}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <h1
                id="strike-lock-heading"
                className="text-danger text-xl font-semibold dark:text-[#FCA5A5]"
              >
                Ujian Dikunci Sementara
              </h1>
              <p className="text-text-primary text-sm leading-relaxed tabular-nums">
                Sistem mendeteksi Anda keluar dari halaman ujian sebanyak {strikeCount} kali. Jangan
                panik — seluruh jawaban yang sudah Anda isi ({answeredCount} dari {totalQuestions}{" "}
                soal) tetap tersimpan aman.
              </p>
            </div>

            <div className="bg-subtle border-hairline flex w-full items-start gap-2.5 rounded-md border p-3 text-left">
              <HandRaisedIcon className="text-brand mt-0.5 h-5 w-5 shrink-0" />
              <p className="text-text-primary text-sm leading-relaxed">
                Angkat tangan dan minta guru atau pengawas menekan tombol &lsquo;Buka Kunci&rsquo;
                pada nama Anda ({studentName}). Layar ini akan terbuka otomatis setelah kunci
                dibuka.
              </p>
            </div>

            <div className="border-hairline flex w-full items-center justify-center gap-2 border-t pt-3">
              <span
                className="border-hairline border-t-brand inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2"
                aria-hidden="true"
              />
              <span className="text-text-secondary text-xs font-medium">
                Menunggu konfirmasi buka kunci dari pengawas...
              </span>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
