"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Upload,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { StudentGender } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";

interface PreviewValidRow {
  row_number: number;
  full_name: string;
  classroom_name: string;
  classroom_id: string | null;
  classroom_exists: boolean;
  student_number: string | null;
  gender: StudentGender | null;
}

interface PreviewInvalidRow {
  row_number: number;
  full_name: string;
  classroom_name: string;
  student_number: string | null;
  gender_raw: string | null;
  reasons: string[];
}

interface StudentImportPreviewResponse {
  total_rows: number;
  valid_count: number;
  invalid_count: number;
  missing_classrooms: string[];
  valid_rows: PreviewValidRow[];
  invalid_rows: PreviewInvalidRow[];
}

interface StudentImportCommitResponse {
  inserted_students: number;
  created_classrooms: Array<{
    id: string;
    name: string;
    grade_level: string;
    phase: string;
  }>;
}

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface StudentImportWizardProps {
  onCompleted?: () => void;
}

/**
 * 3-step `.xlsx` student bulk import wizard (`FR-003`, `DESIGN.md` §5.4):
 * 1. Unduh Template & Unggah File -> 2. Pratinjau & Validasi Baris -> 3. Konfirmasi Impor.
 */
export function StudentImportWizard({ onCompleted }: StudentImportWizardProps) {
  const queryClient = useQueryClient();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [selectedFileName, setSelectedFileName] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<StudentImportPreviewResponse | null>(null);
  const [commitResult, setCommitResult] = React.useState<StudentImportCommitResponse | null>(null);
  const [createMissingClassrooms, setCreateMissingClassrooms] = React.useState(true);
  const [wizardError, setWizardError] = React.useState<string | null>(null);

  const previewMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return fetchApiJson<StudentImportPreviewResponse>("/api/v1/students/import/preview", {
        method: "POST",
        body: formData,
      });
    },
    onSuccess: (data) => {
      setWizardError(null);
      setPreview(data);
      setStep(2);
    },
    onError: (err) => {
      setWizardError(
        err instanceof ApiClientError ? err.message : "Gagal memvalidasi berkas Excel."
      );
    },
  });

  const commitMutation = useMutation({
    mutationFn: async () => {
      if (!preview || preview.valid_rows.length === 0) {
        throw new Error("Tidak ada baris valid untuk diimpor.");
      }

      // Strictly project only fields permitted by commitStudentImportRowSchema (.strict())
      const rows = preview.valid_rows.map((row) => ({
        row_number: row.row_number,
        full_name: row.full_name,
        classroom_name: row.classroom_name,
        student_number: row.student_number,
        gender: row.gender,
      }));

      return fetchApiJson<StudentImportCommitResponse>("/api/v1/students/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          create_missing_classrooms: createMissingClassrooms,
          rows,
        }),
      });
    },
    onSuccess: async (data) => {
      setWizardError(null);
      setCommitResult(data);
      setStep(3);
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      await queryClient.invalidateQueries({ queryKey: ["students-summary"] });
      await queryClient.invalidateQueries({ queryKey: ["classrooms"] });
      await queryClient.invalidateQueries({ queryKey: ["classrooms-summary"] });
    },
    onError: (err) => {
      setWizardError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan data siswa ke database."
      );
    },
  });

  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setWizardError("Hanya berkas Excel (.xlsx) yang didukung.");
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

  const resetWizard = () => {
    setStep(1);
    setSelectedFileName(null);
    setPreview(null);
    setCommitResult(null);
    setWizardError(null);
    setCreateMissingClassrooms(true);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-text-primary text-lg font-semibold">
            Impor Massal Daftar Siswa (Excel .xlsx)
          </h2>
          <p className="text-text-secondary text-xs leading-5">
            Unggah hingga 1.000 baris siswa sekaligus. Siswa yang diimpor tidak dibuatkan akun login
            permanen.
          </p>
        </div>
        {selectedFileName && (
          <span className="text-text-secondary text-xs font-medium tabular-nums">
            Berkas: {selectedFileName}
          </span>
        )}
      </div>

      {/* 3-Step Horizontal Stepper */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 md:grid-cols-3">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                step > 1 ? "bg-success-bg text-success-fg" : "bg-brand text-primary-foreground"
              }`}
            >
              {step > 1 ? <Check className="h-4 w-4" aria-hidden="true" /> : "1"}
            </span>
            <span
              className={`text-[13px] ${
                step === 1 ? "text-brand font-semibold" : "text-text-primary font-medium"
              }`}
            >
              1. Unduh Template &amp; Unggah File
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                step > 2
                  ? "bg-success-bg text-success-fg"
                  : step === 2
                    ? "bg-brand text-primary-foreground"
                    : "border-hairline bg-subtle text-text-secondary border"
              }`}
            >
              {step > 2 ? <Check className="h-4 w-4" aria-hidden="true" /> : "2"}
            </span>
            <span
              className={`text-[13px] ${
                step === 2
                  ? "text-brand font-semibold"
                  : step > 2
                    ? "text-text-primary font-medium"
                    : "text-text-secondary font-medium"
              }`}
            >
              2. Pratinjau &amp; Validasi Baris
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                step === 3
                  ? "bg-success-bg text-success-fg"
                  : "border-hairline bg-subtle text-text-secondary border"
              }`}
            >
              {step === 3 ? <Check className="h-4 w-4" aria-hidden="true" /> : "3"}
            </span>
            <span
              className={`text-[13px] ${
                step === 3 ? "text-success-fg font-semibold" : "text-text-secondary font-medium"
              }`}
            >
              3. Konfirmasi Impor
            </span>
          </div>
        </CardContent>
      </Card>

      {wizardError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {wizardError}
        </div>
      )}

      {/* Step 1: Download Template & Upload */}
      {step === 1 && (
        <Card>
          <CardContent className="flex flex-col gap-5 p-6">
            <div className="border-hairline bg-subtle/50 flex flex-col justify-between gap-4 rounded-md border p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <FileSpreadsheet
                  className="text-brand mt-0.5 h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-text-primary text-sm font-semibold">
                    Langkah 1A — Unduh Template Excel Resmi
                  </p>
                  <p className="text-text-secondary text-xs leading-5">
                    Kolom template: <code>Nama Lengkap</code>, <code>Kelas</code>,{" "}
                    <code>Nomor Induk / NIS</code> (opsional), dan <code>Jenis Kelamin</code> (L/P,
                    opsional).
                  </p>
                </div>
              </div>
              <a
                href="/api/v1/students/import-template"
                download
                className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex shrink-0 items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Unduh Template .xlsx</span>
              </a>
            </div>

            <div className="border-hairline flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-8 text-center">
              <Upload className="text-brand h-7 w-7" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-text-primary text-sm font-semibold">
                  Langkah 1B — Unggah Berkas Daftar Siswa (.xlsx)
                </p>
                <p className="text-text-secondary text-xs">
                  Maksimal 5 MB dan 1.000 baris per unggahan. Baris akan divalidasi sebelum
                  disimpan.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFileSelected}
                className="sr-only"
                aria-label="Pilih berkas Excel daftar siswa"
              />
              <Button
                type="button"
                disabled={previewMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>
                  {previewMutation.isPending ? "Memvalidasi Berkas..." : "Pilih Berkas .xlsx"}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Validation Preview */}
      {step === 2 && preview && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" className="px-3 py-1 text-xs tabular-nums">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{preview.valid_count} Baris Valid</span>
              </Badge>
              <Badge
                variant={preview.invalid_count > 0 ? "danger" : "outline"}
                className="px-3 py-1 text-xs tabular-nums"
              >
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{preview.invalid_count} Baris Bermasalah</span>
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" onClick={resetWizard}>
                Unggah Ulang File
              </Button>
              <Button
                type="button"
                disabled={preview.valid_count === 0 || commitMutation.isPending}
                onClick={() => commitMutation.mutate()}
                className="tabular-nums"
              >
                {commitMutation.isPending
                  ? "Menyimpan..."
                  : preview.invalid_count > 0
                    ? `Impor ${preview.valid_count} Baris Valid Saja`
                    : `Konfirmasi Impor (${preview.valid_count} Siswa)`}
              </Button>
            </div>
          </div>

          {preview.missing_classrooms.length > 0 && (
            <div className="border-hairline bg-info-bg text-info-fg flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    {preview.missing_classrooms.length} kelas baru belum terdaftar di tahun ajaran
                    aktif:
                  </p>
                  <p className="mt-0.5">{preview.missing_classrooms.join(", ")}</p>
                </div>
              </div>
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={createMissingClassrooms}
                  onChange={(e) => setCreateMissingClassrooms(e.target.checked)}
                  className="accent-brand h-4 w-4"
                />
                <span>Buat kelas baru otomatis</span>
              </label>
            </div>
          )}

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Baris</TableHead>
                <TableHead>NIS</TableHead>
                <TableHead>Nama Lengkap</TableHead>
                <TableHead>Kelas</TableHead>
                <TableHead>Status Validasi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.invalid_rows.map((row) => (
                <TableRow key={`err-${row.row_number}`} className="bg-danger-bg/60">
                  <TableCell className="text-danger-fg font-medium tabular-nums">
                    {row.row_number}
                  </TableCell>
                  <TableCell className="text-danger-fg tabular-nums">
                    {row.student_number ?? "—"}
                  </TableCell>
                  <TableCell className="font-semibold">{row.full_name || "—"}</TableCell>
                  <TableCell>{row.classroom_name || "—"}</TableCell>
                  <TableCell>
                    <span className="text-danger-fg inline-flex items-center gap-1.5 text-xs font-semibold">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{row.reasons.join(" · ")}</span>
                    </span>
                  </TableCell>
                </TableRow>
              ))}

              {preview.valid_rows.map((row) => (
                <TableRow key={`ok-${row.row_number}`}>
                  <TableCell className="text-text-secondary tabular-nums">
                    {row.row_number}
                  </TableCell>
                  <TableCell className="tabular-nums">{row.student_number ?? "—"}</TableCell>
                  <TableCell className="font-semibold">{row.full_name}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <span>{row.classroom_name}</span>
                      {!row.classroom_exists && <Badge variant="info">Kelas Baru</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>Valid</span>
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Step 3: Confirmation Result */}
      {step === 3 && commitResult && (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
            <div className="bg-success-bg text-success-fg flex h-12 w-12 items-center justify-center rounded-full">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-text-primary text-lg font-semibold tabular-nums">
                {commitResult.inserted_students} Siswa Berhasil Diimpor
              </h3>
              <p className="text-text-secondary text-sm tabular-nums">
                {commitResult.created_classrooms.length > 0
                  ? `${commitResult.created_classrooms.length} kelas baru (${commitResult.created_classrooms.map((c) => c.name).join(", ")}) turut dibuat otomatis.`
                  : "Seluruh siswa telah ditambahkan ke kelas tujuan pada tahun ajaran aktif."}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="secondary" onClick={resetWizard}>
                Impor Berkas Lain
              </Button>
              {onCompleted && (
                <Button type="button" onClick={onCompleted}>
                  Lihat Daftar Siswa
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
