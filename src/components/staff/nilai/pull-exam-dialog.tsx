"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { GRADEBOOK_CATEGORIES, type GradebookCategory } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import type { ExamSessionListResponse } from "../ujian/types";
import { GRADEBOOK_CATEGORY_LABELS, type GradebookColumnItem, type PullExamResult } from "./types";

const pullExamFormSchema = z
  .object({
    exam_session_id: z.string().uuid("Pilih sesi ujian online terlebih dahulu."),
    target_mode: z.enum(["new", "existing"]),
    column_id: z.string().optional(),
    new_title: z.string().trim().max(120, "Judul kolom maksimal 120 karakter."),
    new_category: z.enum(GRADEBOOK_CATEGORIES),
    new_weight: z
      .number({ invalid_type_error: "Bobot harus berupa angka." })
      .positive("Bobot harus lebih besar dari 0.")
      .max(1000, "Bobot maksimal 1000."),
    overwrite: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.target_mode === "existing" && !data.column_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["column_id"],
        message: "Pilih kolom tujuan yang sudah ada.",
      });
    }
    if (data.target_mode === "new" && data.new_title.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["new_title"],
        message: "Judul kolom baru wajib diisi.",
      });
    }
  });

type PullExamFormValues = z.infer<typeof pullExamFormSchema>;

export interface PullExamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classroomId: string;
  subjectId: string;
  academicYearId: string;
  semester: 1 | 2;
  columns: readonly GradebookColumnItem[];
  onPulled?: (message: string) => void;
}

/**
 * Modal for pulling online exam `final_score_100` into a gradebook column
 * (`POST /api/v1/gradebook/pull-exam`, defaulting `overwrite: false` and guarding manual cells).
 */
export function PullExamDialog({
  open,
  onOpenChange,
  classroomId,
  subjectId,
  academicYearId,
  semester,
  columns,
  onPulled,
}: PullExamDialogProps) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [pullResult, setPullResult] = React.useState<PullExamResult | null>(null);
  const [confirmOverwriteManual, setConfirmOverwriteManual] = React.useState(false);

  const sessionsQuery = useQuery({
    queryKey: ["gradebook-pull-exam-sessions", classroomId, subjectId],
    queryFn: () => {
      const params = new URLSearchParams({
        classroom_id: classroomId,
        subject_id: subjectId,
        limit: "100",
      });
      return fetchApiJson<ExamSessionListResponse>(`/api/v1/exam-sessions?${params.toString()}`);
    },
    enabled: open && Boolean(classroomId && subjectId),
  });

  const eligibleSessions = React.useMemo(() => {
    const all = sessionsQuery.data?.exam_sessions ?? [];
    return all.filter((s) => s.status !== "DRAFT");
  }, [sessionsQuery.data]);

  const form = useForm<PullExamFormValues>({
    resolver: zodResolver(pullExamFormSchema),
    defaultValues: {
      exam_session_id: "",
      target_mode: "new",
      column_id: "",
      new_title: "",
      new_category: "SUMATIF",
      new_weight: 30,
      overwrite: false,
    },
  });

  const targetMode = form.watch("target_mode");
  const selectedSessionId = form.watch("exam_session_id");

  React.useEffect(() => {
    if (open) {
      setServerError(null);
      setPullResult(null);
      setConfirmOverwriteManual(false);
      form.reset({
        exam_session_id: eligibleSessions[0]?.id ?? "",
        target_mode: columns.length > 0 ? "existing" : "new",
        column_id: columns[0]?.id ?? "",
        new_title: eligibleSessions[0]?.title ?? "",
        new_category: eligibleSessions[0]?.exam_event_id ? "PAS" : "SUMATIF",
        new_weight: 30,
        overwrite: false,
      });
    }
  }, [open, eligibleSessions, columns, form]);

  React.useEffect(() => {
    if (!selectedSessionId) return;
    const found = eligibleSessions.find((s) => s.id === selectedSessionId);
    if (found && form.getValues("target_mode") === "new") {
      form.setValue("new_title", found.title, { shouldValidate: true });
      form.setValue("new_category", found.exam_event_id ? "PAS" : "SUMATIF");
    }
  }, [selectedSessionId, eligibleSessions, form]);

  const pullMutation = useMutation({
    mutationFn: async (payload: {
      exam_session_id: string;
      column_id?: string;
      create_column?: { title: string; category: GradebookCategory; weight: number };
      overwrite: boolean;
    }) => {
      return fetchApiJson<PullExamResult>("/api/v1/gradebook/pull-exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exam_session_id: payload.exam_session_id,
          ...(payload.column_id ? { column_id: payload.column_id } : {}),
          ...(payload.create_column ? { create_column: payload.create_column } : {}),
          academic_year_id: academicYearId,
          semester,
          overwrite: payload.overwrite,
        }),
      });
    },
    onSuccess: async (res) => {
      setServerError(null);
      setPullResult(res);
      setConfirmOverwriteManual(false);
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
      if (res.skipped_existing_count === 0 || res.overwrite) {
        onPulled?.(
          `Berhasil menarik ${res.updated_count} nilai ujian ke kolom "${res.column.title}".`
        );
      }
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiClientError ? err.message : "Gagal menarik nilai dari sesi ujian online."
      );
    },
  });

  const handleSubmit = form.handleSubmit((values) => {
    pullMutation.mutate({
      exam_session_id: values.exam_session_id,
      ...(values.target_mode === "existing"
        ? { column_id: values.column_id }
        : {
            create_column: {
              title: values.new_title.trim(),
              category: values.new_category,
              weight: values.new_weight,
            },
          }),
      overwrite: values.overwrite,
    });
  });

  const handleOverwriteSkipped = () => {
    if (!pullResult || !confirmOverwriteManual) return;
    pullMutation.mutate({
      exam_session_id: pullResult.exam_session_id,
      column_id: pullResult.column.id,
      overwrite: true,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Ambil Nilai dari Ujian Online</DialogTitle>
          <DialogDescription>
            Tarik skor akhir (0–100) dari sesi ujian online yang sudah dikumpulkan siswa ke Buku
            Nilai tanpa menghapus nilai manual kecuali diizinkan.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="border-danger/40 bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs font-medium"
            >
              {serverError}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pull-exam-session">Sesi Ujian Online</Label>
            <Select
              id="pull-exam-session"
              disabled={sessionsQuery.isLoading || eligibleSessions.length === 0}
              aria-invalid={Boolean(form.formState.errors.exam_session_id)}
              {...form.register("exam_session_id")}
            >
              {eligibleSessions.length === 0 ? (
                <option value="">
                  {sessionsQuery.isLoading
                    ? "Memuat daftar sesi ujian..."
                    : "Belum ada sesi ujian terbit untuk kelas & mapel ini"}
                </option>
              ) : (
                eligibleSessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.title} ({session.session_code} · {session.status})
                  </option>
                ))
              )}
            </Select>
            {form.formState.errors.exam_session_id && (
              <p className="text-danger-fg text-xs">
                {form.formState.errors.exam_session_id.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Tujuan Kolom Buku Nilai</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => form.setValue("target_mode", "new")}
                className={`rounded-md border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                  targetMode === "new"
                    ? "border-brand bg-brand-tint text-brand-on-tint"
                    : "border-hairline bg-elevated text-text-secondary hover:text-text-primary"
                }`}
              >
                Buat Kolom Baru
              </button>
              <button
                type="button"
                disabled={columns.length === 0}
                onClick={() => form.setValue("target_mode", "existing")}
                className={`rounded-md border px-3 py-2 text-left text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  targetMode === "existing"
                    ? "border-brand bg-brand-tint text-brand-on-tint"
                    : "border-hairline bg-elevated text-text-secondary hover:text-text-primary"
                }`}
              >
                Isi Kolom yang Ada ({columns.length})
              </button>
            </div>
          </div>

          {targetMode === "existing" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pull-target-col">Pilih Kolom Tujuan</Label>
              <Select
                id="pull-target-col"
                aria-invalid={Boolean(form.formState.errors.column_id)}
                {...form.register("column_id")}
              >
                <option value="">-- Pilih Kolom --</option>
                {columns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.title} ({GRADEBOOK_CATEGORY_LABELS[col.category]} · Bobot {col.weight})
                  </option>
                ))}
              </Select>
              {form.formState.errors.column_id && (
                <p className="text-danger-fg text-xs">{form.formState.errors.column_id.message}</p>
              )}
            </div>
          ) : (
            <div className="border-hairline bg-subtle/40 grid grid-cols-1 gap-3 rounded-md border p-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="pull-new-title">Judul Kolom Baru</Label>
                <Input
                  id="pull-new-title"
                  placeholder="Mis. PTS IPA Online"
                  aria-invalid={Boolean(form.formState.errors.new_title)}
                  {...form.register("new_title")}
                />
                {form.formState.errors.new_title && (
                  <p className="text-danger-fg text-xs">
                    {form.formState.errors.new_title.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pull-new-category">Kategori</Label>
                <Select id="pull-new-category" {...form.register("new_category")}>
                  {GRADEBOOK_CATEGORIES.map((cat: GradebookCategory) => (
                    <option key={cat} value={cat}>
                      {GRADEBOOK_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pull-new-weight">Bobot</Label>
                <Input
                  id="pull-new-weight"
                  type="number"
                  min="0.1"
                  max="1000"
                  step="0.5"
                  className="tabular-nums"
                  {...form.register("new_weight", { valueAsNumber: true })}
                />
                {form.formState.errors.new_weight && (
                  <p className="text-danger-fg text-xs">
                    {form.formState.errors.new_weight.message}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="border-hairline bg-subtle/50 flex items-start gap-2.5 rounded-md border p-3">
            <Controller
              control={form.control}
              name="overwrite"
              render={({ field }) => (
                <Checkbox
                  id="pull-overwrite-default"
                  checked={field.value}
                  onChange={(e) => field.onChange(e.target.checked)}
                />
              )}
            />
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="pull-overwrite-default" className="cursor-pointer font-semibold">
                Timpa nilai sel yang sudah terisi manual
              </Label>
              <p className="text-text-secondary text-xs">
                Secara bawaan nonaktif agar nilai yang Anda ubah manual tetap aman.
              </p>
            </div>
          </div>

          {pullResult && (
            <div
              role="status"
              className={`rounded-md border p-3 text-xs ${
                pullResult.skipped_existing_count > 0 && !pullResult.overwrite
                  ? "border-warning/40 bg-warning-bg text-warning-fg"
                  : "border-success/40 bg-success-bg text-success-fg"
              }`}
            >
              <div className="flex items-start gap-2">
                {pullResult.skipped_existing_count > 0 && !pullResult.overwrite ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <div className="flex flex-1 flex-col gap-1.5">
                  <p className="font-semibold tabular-nums">
                    {pullResult.updated_count} nilai diperbarui ke kolom &ldquo;
                    {pullResult.column.title}&rdquo; (dari {pullResult.total_eligible_attempts}{" "}
                    ujian terkumpul).
                  </p>

                  {pullResult.skipped_existing_count > 0 && !pullResult.overwrite && (
                    <>
                      <p className="leading-relaxed tabular-nums">
                        <strong>
                          {pullResult.skipped_existing_count} sel nilai manual dilewati
                        </strong>{" "}
                        agar tidak tertimpa otomatis
                        {pullResult.skipped_student_names.length > 0
                          ? ` (${pullResult.skipped_student_names.slice(0, 5).join(", ")}${
                              pullResult.skipped_student_names.length > 5
                                ? `, +${pullResult.skipped_student_names.length - 5} lainnya`
                                : ""
                            })`
                          : ""}
                        .
                      </p>

                      <div className="border-warning/30 bg-elevated/80 text-text-primary mt-1 flex flex-col gap-2 rounded border p-2.5">
                        <label className="flex cursor-pointer items-start gap-2">
                          <Checkbox
                            checked={confirmOverwriteManual}
                            onChange={(e) => setConfirmOverwriteManual(e.target.checked)}
                          />
                          <span className="text-xs font-medium">
                            Konfirmasi timpa {pullResult.skipped_existing_count} nilai manual dengan
                            skor ujian online (`overwrite: true`)
                          </span>
                        </label>
                        <div>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={!confirmOverwriteManual || pullMutation.isPending}
                            onClick={handleOverwriteSkipped}
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Tarik Ulang &amp; Timpa Sel Dilewati</span>
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={pullMutation.isPending}
            >
              Tutup
            </Button>
            <Button
              type="submit"
              disabled={pullMutation.isPending || eligibleSessions.length === 0}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{pullMutation.isPending ? "Menarik Nilai..." : "Tarik Nilai Ujian"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
