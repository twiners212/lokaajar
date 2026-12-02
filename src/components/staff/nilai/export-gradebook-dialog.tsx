"use client";

import * as React from "react";
import { Download, FileSpreadsheet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiClientError } from "../providers";
import { downloadGradebookExport, formatScoreId, type GradebookGridStudentRow } from "./types";

export interface ExportGradebookDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classroomId: string;
  classroomName: string;
  subjectId: string;
  subjectName: string;
  academicYearId: string;
  academicYearLabel: string;
  semester: 1 | 2;
  students: readonly GradebookGridStudentRow[];
}

/**
 * Export modal for e-Rapor template vs full gradebook recap `.xlsx`,
 * displaying deterministic auto-generated competency description previews.
 */
export function ExportGradebookDialog({
  open,
  onOpenChange,
  classroomId,
  classroomName,
  subjectId,
  subjectName,
  academicYearId,
  academicYearLabel,
  semester,
  students,
}: ExportGradebookDialogProps) {
  const [format, setFormat] = React.useState<"erapor" | "full">("erapor");
  const [isDownloading, setIsDownloading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setErrorMessage(null);
    }
  }, [open]);

  const handleDownload = async () => {
    setIsDownloading(true);
    setErrorMessage(null);
    try {
      await downloadGradebookExport({
        classroom_id: classroomId,
        subject_id: subjectId,
        academic_year_id: academicYearId,
        semester,
        format,
        fallbackLabel: `${format}-${classroomName}-${subjectName}-sem${semester}`,
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Gagal mengunduh berkas Excel Buku Nilai."
      );
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="text-brand h-5 w-5" aria-hidden="true" />
            <span>Ekspor Excel (Format e-Rapor / Rekap Lengkap)</span>
          </DialogTitle>
          <DialogDescription>
            {classroomName} · {subjectName} · TA {academicYearLabel} (Semester{" "}
            {semester === 1 ? "Ganjil" : "Genap"})
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          {errorMessage && (
            <div
              role="alert"
              className="border-danger/40 bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs font-medium"
            >
              {errorMessage}
            </div>
          )}

          <div
            role="radiogroup"
            aria-label="Pilih format ekspor Excel"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          >
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-colors ${
                format === "erapor"
                  ? "border-brand bg-brand-tint"
                  : "border-hairline bg-elevated hover:bg-subtle"
              }`}
            >
              <input
                type="radio"
                name="gradebook-export-format"
                value="erapor"
                checked={format === "erapor"}
                onChange={() => setFormat("erapor")}
                className="text-brand focus:ring-brand mt-0.5"
              />
              <div className="flex flex-col gap-0.5">
                <span className="text-text-primary text-xs font-semibold">
                  Template Impor e-Rapor
                </span>
                <span className="text-text-secondary text-xs">
                  NIS, Nama Siswa, Nilai Akhir, dan Deskripsi Capaian siap unggah ke e-Rapor
                  Kemendikdasmen.
                </span>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-colors ${
                format === "full"
                  ? "border-brand bg-brand-tint"
                  : "border-hairline bg-elevated hover:bg-subtle"
              }`}
            >
              <input
                type="radio"
                name="gradebook-export-format"
                value="full"
                checked={format === "full"}
                onChange={() => setFormat("full")}
                className="text-brand focus:ring-brand mt-0.5"
              />
              <div className="flex flex-col gap-0.5">
                <span className="text-text-primary text-xs font-semibold">
                  Rekap Buku Nilai Lengkap
                </span>
                <span className="text-text-secondary text-xs">
                  Rincian semua kolom Harian, Tugas, Sumatif, PAS, bobot, presensi, status KKTP, dan
                  deskripsi.
                </span>
              </div>
            </label>
          </div>

          <div className="border-hairline flex flex-col gap-2 rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-text-primary text-xs font-semibold">
                Pratinjau Deskripsi Capaian Kompetensi Otomatis (0 Kuota AI)
              </h3>
              <Badge variant="outline" className="tabular-nums">
                {students.length} Siswa
              </Badge>
            </div>

            {students.length === 0 ? (
              <p className="text-text-secondary py-3 text-center text-xs">
                Belum ada siswa aktif pada kelas ini.
              </p>
            ) : (
              <div className="divide-hairline max-h-56 divide-y overflow-y-auto pr-1">
                {students.slice(0, 12).map((stu) => (
                  <div key={stu.student_id} className="flex flex-col gap-1 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-primary font-semibold">
                        {stu.full_name}
                        {stu.student_number ? (
                          <span className="text-text-secondary ml-1.5 font-normal tabular-nums">
                            · {stu.student_number}
                          </span>
                        ) : null}
                      </span>
                      <div className="flex items-center gap-1.5 tabular-nums">
                        <span className="text-text-primary font-semibold">
                          {formatScoreId(stu.weighted_average)}
                        </span>
                        <Badge
                          variant={
                            stu.kktp_status === "TUNTAS"
                              ? "success"
                              : stu.kktp_status === "REMEDIAL"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {stu.kktp_status === "TUNTAS"
                            ? "Tuntas"
                            : stu.kktp_status === "REMEDIAL"
                              ? "Remedial"
                              : "Belum Lengkap"}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-text-secondary leading-relaxed">
                      {stu.competency_description}
                    </p>
                  </div>
                ))}
                {students.length > 12 && (
                  <p className="text-text-secondary pt-2 text-center text-[11px] tabular-nums">
                    +{students.length - 12} siswa lainnya akan disertakan penuh di berkas Excel.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={isDownloading}
          >
            Tutup
          </Button>
          <Button
            type="button"
            onClick={() => void handleDownload()}
            disabled={isDownloading || students.length === 0}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{isDownloading ? "Mengunduh..." : "Unduh File Excel (.xlsx)"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
