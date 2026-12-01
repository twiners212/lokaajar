"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ShieldCheck,
  Upload,
} from "lucide-react";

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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiClientError, fetchApiJson } from "../providers";
import {
  DIFFICULTY_LABELS_ID,
  QUESTION_TYPE_LABELS,
  stripHtmlToText,
  type QuestionImportCommitResponse,
  type QuestionImportPreviewResponse,
} from "./types";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface QuestionImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bankId: string;
  bankTitle: string;
  onCompleted?: (insertedCount: number) => void;
}

/**
 * 3-step `.xlsx` / `.docx` question import wizard (`FR-009`, `DESIGN.md` §5.4)
 * consuming 0 AI quota units with row-level validation preview and atomic commit.
 */
export function QuestionImportWizard({
  open,
  onOpenChange,
  bankId,
  bankTitle,
  onCompleted,
}: QuestionImportWizardProps) {
  const queryClient = useQueryClient();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [selectedFileName, setSelectedFileName] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<QuestionImportPreviewResponse | null>(null);
  const [commitResult, setCommitResult] = React.useState<QuestionImportCommitResponse | null>(null);
  const [wizardError, setWizardError] = React.useState<string | null>(null);

  const resetWizard = React.useCallback(() => {
    setStep(1);
    setSelectedFileName(null);
    setPreview(null);
    setCommitResult(null);
    setWizardError(null);
  }, []);

  React.useEffect(() => {
    if (open) {
      resetWizard();
    }
  }, [open, resetWizard]);

  const previewMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return fetchApiJson<QuestionImportPreviewResponse>(
        `/api/v1/question-banks/${bankId}/import/preview`,
        {
          method: "POST",
          body: formData,
        }
      );
    },
    onSuccess: (data) => {
      setWizardError(null);
      setPreview(data);
      setStep(2);
    },
    onError: (err) => {
      setWizardError(
        err instanceof ApiClientError ? err.message : "Gagal memvalidasi berkas impor soal."
      );
    },
  });

  const commitMutation = useMutation({
    mutationFn: async () => {
      if (!preview || preview.valid_items.length === 0) {
        throw new Error("Tidak ada butir soal valid untuk disimpan.");
      }

      const items = preview.valid_items.map((item) => ({
        item_number: item.item_number,
        question_type: item.question_type,
        topic_tag: item.topic_tag,
        difficulty_label: item.difficulty_label,
        weight: item.weight,
        stem_html: item.stem_html,
        options_json: item.options_json,
        answer_key_json: item.answer_key_json,
        rubric_text: item.rubric_text,
        source: item.source,
      }));

      return fetchApiJson<QuestionImportCommitResponse>(
        `/api/v1/question-banks/${bankId}/import/commit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: preview.source,
            items,
          }),
        }
      );
    },
    onSuccess: async (data) => {
      setWizardError(null);
      setCommitResult(data);
      setStep(3);
      await queryClient.invalidateQueries({ queryKey: ["questions", bankId] });
      await queryClient.invalidateQueries({ queryKey: ["question-banks"] });
      onCompleted?.(data.inserted_count);
    },
    onError: (err) => {
      setWizardError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan soal hasil impor."
      );
    },
  });

  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".docx")) {
      setWizardError("Hanya berkas Excel (.xlsx) atau Word (.docx) yang didukung.");
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setWizardError("Ukuran berkas maksimal 5 MB.");
      return;
    }

    setSelectedFileName(file.name);
    setWizardError(null);
    previewMutation.mutate(file);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>Impor Soal dari Word / Excel</DialogTitle>
            <Badge variant="success" className="tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>0 Kuota AI</span>
            </Badge>
          </div>
          <DialogDescription>
            Impor hingga 200 butir soal campuran ke bank{" "}
            <strong className="text-text-primary">{bankTitle}</strong> tanpa mengurangi kuota AI.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-5">
          {/* 3-Step Horizontal Stepper */}
          <div className="border-hairline bg-subtle/40 grid grid-cols-1 gap-3 rounded-lg border p-3.5 md:grid-cols-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  step > 1 ? "bg-success-bg text-success-fg" : "bg-brand text-primary-foreground"
                }`}
              >
                {step > 1 ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : "1"}
              </span>
              <span
                className={`text-xs ${
                  step === 1 ? "text-brand font-semibold" : "text-text-primary font-medium"
                }`}
              >
                1. Template &amp; Unggah
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  step > 2
                    ? "bg-success-bg text-success-fg"
                    : step === 2
                      ? "bg-brand text-primary-foreground"
                      : "border-hairline bg-elevated text-text-secondary border"
                }`}
              >
                {step > 2 ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : "2"}
              </span>
              <span
                className={`text-xs ${
                  step === 2
                    ? "text-brand font-semibold"
                    : step > 2
                      ? "text-text-primary font-medium"
                      : "text-text-secondary font-medium"
                }`}
              >
                2. Pratinjau &amp; Validasi
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  step === 3
                    ? "bg-success-bg text-success-fg"
                    : "border-hairline bg-elevated text-text-secondary border"
                }`}
              >
                {step === 3 ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : "3"}
              </span>
              <span
                className={`text-xs ${
                  step === 3 ? "text-success-fg font-semibold" : "text-text-secondary font-medium"
                }`}
              >
                3. Konfirmasi Impor
              </span>
            </div>
          </div>

          {wizardError && (
            <div
              role="alert"
              className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-4 py-3 text-xs font-medium"
            >
              {wizardError}
            </div>
          )}

          {/* Step 1: Download Template & Upload File */}
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div className="border-hairline bg-subtle/50 flex flex-col justify-between gap-4 rounded-md border p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <FileSpreadsheet
                    className="text-brand mt-0.5 h-5 w-5 shrink-0"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-text-primary text-sm font-semibold">
                      Langkah 1A — Unduh Template Excel Resmi (.xlsx)
                    </p>
                    <p className="text-text-secondary text-xs leading-5">
                      Template sudah memuat contoh 4 tipe soal (<code>MCQ</code>,{" "}
                      <code>SHORT_ANSWER</code>, <code>MATCHING</code>, <code>ESSAY</code>) siap
                      pakai.
                    </p>
                  </div>
                </div>
                <a
                  href={`/api/v1/question-banks/${bankId}/import/template`}
                  download
                  className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex shrink-0 items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Unduh Template .xlsx</span>
                </a>
              </div>

              <div className="border-hairline bg-elevated rounded-md border p-3.5 text-xs">
                <p className="text-text-primary font-semibold">
                  Panduan Singkat Berkas Word (.docx)
                </p>
                <p className="text-text-secondary mt-1 leading-5">
                  Anda dapat mengunggah dokumen <code>.docx</code> berisi tabel berkolom sama dengan
                  Excel, atau daftar bernomor (mis. <code>1. Teks soal...</code>,{" "}
                  <code>Topik: ...</code>, <code>A. ...</code>–<code>D. ...</code>,{" "}
                  <code>Kunci: B</code> atau <code>Rubrik: ...</code>).
                </p>
              </div>

              <div className="border-hairline flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-7 text-center">
                <Upload className="text-brand h-7 w-7" aria-hidden="true" />
                <div className="flex flex-col gap-1">
                  <p className="text-text-primary text-sm font-semibold">
                    Langkah 1B — Unggah Berkas Soal (.xlsx atau .docx)
                  </p>
                  <p className="text-text-secondary text-xs tabular-nums">
                    Maksimal 5 MB dan 200 soal per unggahan · 0 kuota AI.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.docx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleFileSelected}
                  className="sr-only"
                  aria-label="Pilih berkas Excel atau Word soal"
                />
                <Button
                  type="button"
                  disabled={previewMutation.isPending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {previewMutation.isPending
                      ? "Memvalidasi Berkas..."
                      : "Pilih Berkas .xlsx / .docx"}
                  </span>
                </Button>
              </div>
            </div>
          )}

          {/* Step 2: Validation Preview */}
          {step === 2 && preview && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="uppercase tabular-nums">
                    Format: {preview.file_format}
                  </Badge>
                  <Badge variant="success" className="tabular-nums">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{preview.valid_count} Soal Valid</span>
                  </Badge>
                  <Badge
                    variant={preview.invalid_count > 0 ? "danger" : "outline"}
                    className="tabular-nums"
                  >
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{preview.invalid_count} Soal Bermasalah</span>
                  </Badge>
                  <Badge variant="success" className="tabular-nums">
                    0 Kuota AI
                  </Badge>
                </div>
                {selectedFileName && (
                  <span className="text-text-secondary max-w-[220px] truncate text-xs font-medium">
                    {selectedFileName}
                  </span>
                )}
              </div>

              {preview.invalid_items.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-danger-fg text-xs font-semibold">
                    Daftar Baris Bermasalah (Perbaiki atau lanjutkan impor hanya baris valid)
                  </h3>
                  <div className="max-h-48 overflow-y-auto rounded-md">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-16">No.</TableHead>
                          <TableHead>Tipe</TableHead>
                          <TableHead>Cuplikan</TableHead>
                          <TableHead>Alasan Gagal</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.invalid_items.map((row) => (
                          <TableRow key={`inv-${row.item_number}`} className="bg-danger-bg/30">
                            <TableCell className="font-medium tabular-nums">
                              #{row.item_number}
                            </TableCell>
                            <TableCell className="text-xs">
                              {row.question_type_raw || "—"}
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate text-xs">
                              {row.stem_preview || "—"}
                            </TableCell>
                            <TableCell className="text-danger-fg text-xs">
                              {row.reasons.join("; ")}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {preview.valid_items.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-text-primary text-xs font-semibold">
                    Pratinjau Soal Siap Disimpan ({preview.valid_count} butir)
                  </h3>
                  <div className="max-h-56 overflow-y-auto rounded-md">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-14">No.</TableHead>
                          <TableHead>Cuplikan Soal</TableHead>
                          <TableHead>Topik</TableHead>
                          <TableHead>Tipe</TableHead>
                          <TableHead>Kesulitan</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.valid_items.slice(0, 50).map((item) => (
                          <TableRow key={`val-${item.item_number}`}>
                            <TableCell className="text-xs font-medium tabular-nums">
                              {item.item_number}
                            </TableCell>
                            <TableCell className="max-w-[240px] truncate text-xs">
                              {stripHtmlToText(item.stem_html)}
                            </TableCell>
                            <TableCell className="text-text-secondary text-xs">
                              {item.topic_tag}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              {QUESTION_TYPE_LABELS[item.question_type]}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              {DIFFICULTY_LABELS_ID[item.difficulty_label]}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {preview.valid_items.length > 50 && (
                    <p className="text-text-secondary text-xs tabular-nums">
                      Menampilkan 50 soal valid pertama dari {preview.valid_items.length} soal.
                    </p>
                  )}
                </div>
              )}

              <DialogFooter className="mt-2">
                <Button type="button" variant="secondary" onClick={resetWizard}>
                  Unggah Ulang File
                </Button>
                <Button
                  type="button"
                  disabled={preview.valid_count === 0 || commitMutation.isPending}
                  onClick={() => commitMutation.mutate()}
                >
                  {commitMutation.isPending
                    ? "Menyimpan Soal..."
                    : `Impor ${preview.valid_count} Soal Valid (0 Kuota AI)`}
                </Button>
              </DialogFooter>
            </div>
          )}

          {/* Step 3: Commit Confirmation */}
          {step === 3 && commitResult && (
            <div className="border-hairline bg-success-bg/40 flex flex-col items-center gap-3 rounded-lg border p-6 text-center">
              <CheckCircle2 className="text-success-fg h-10 w-10" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <h3 className="text-text-primary text-base font-semibold tabular-nums">
                  {commitResult.inserted_count} Butir Soal Berhasil Diimpor
                </h3>
                <p className="text-text-secondary text-xs leading-5 tabular-nums">
                  Seluruh soal telah ditambahkan ke bank <strong>{bankTitle}</strong> dengan
                  konsumsi <strong className="text-success-fg">0 unit AI</strong>.
                </p>
              </div>
              <Button type="button" className="mt-2" onClick={() => onOpenChange(false)}>
                Tutup &amp; Lihat Bank Soal
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
