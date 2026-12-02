"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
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
import { GRADEBOOK_CATEGORY_LABELS, type GradebookColumnItem } from "./types";

const columnFormSchema = z.object({
  category: z.enum(GRADEBOOK_CATEGORIES, {
    errorMap: () => ({ message: "Pilih kategori penilaian yang valid." }),
  }),
  title: z
    .string()
    .trim()
    .min(1, "Judul kolom penilaian wajib diisi.")
    .max(120, "Judul kolom maksimal 120 karakter."),
  weight: z
    .number({ invalid_type_error: "Bobot harus berupa angka." })
    .positive("Bobot harus lebih besar dari 0.")
    .max(1000, "Bobot maksimal 1000."),
});

type ColumnFormValues = z.infer<typeof columnFormSchema>;

export interface GradebookColumnDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classroomId: string;
  subjectId: string;
  academicYearId: string;
  semester: 1 | 2;
  editingColumn: GradebookColumnItem | null;
  onSaved?: (message: string) => void;
}

/**
 * Dialog for creating or updating a gradebook assessment column (`HARIAN`/`TUGAS`/`SUMATIF`/`PAS`).
 */
export function GradebookColumnDialog({
  open,
  onOpenChange,
  classroomId,
  subjectId,
  academicYearId,
  semester,
  editingColumn,
  onSaved,
}: GradebookColumnDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(editingColumn);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<ColumnFormValues>({
    resolver: zodResolver(columnFormSchema),
    defaultValues: {
      category: "HARIAN",
      title: "",
      weight: 1,
    },
  });

  React.useEffect(() => {
    if (open) {
      setServerError(null);
      if (editingColumn) {
        form.reset({
          category: editingColumn.category,
          title: editingColumn.title,
          weight: editingColumn.weight,
        });
      } else {
        form.reset({
          category: "HARIAN",
          title: "",
          weight: 1,
        });
      }
    }
  }, [open, editingColumn, form]);

  const mutation = useMutation({
    mutationFn: async (values: ColumnFormValues) => {
      if (editingColumn) {
        return fetchApiJson<{ column: Omit<GradebookColumnItem, "class_average"> }>(
          `/api/v1/gradebook/columns/${editingColumn.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              category: values.category,
              title: values.title.trim(),
              weight: values.weight,
            }),
          }
        );
      }

      return fetchApiJson<{ column: Omit<GradebookColumnItem, "class_average"> }>(
        "/api/v1/gradebook/columns",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroom_id: classroomId,
            subject_id: subjectId,
            academic_year_id: academicYearId,
            semester,
            category: values.category,
            title: values.title.trim(),
            weight: values.weight,
          }),
        }
      );
    },
    onSuccess: async (res) => {
      setServerError(null);
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
      onOpenChange(false);
      onSaved?.(
        isEditing
          ? `Kolom "${res.column.title}" berhasil diperbarui.`
          : `Kolom "${res.column.title}" berhasil ditambahkan.`
      );
    },
    onError: (err) => {
      setServerError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan kolom penilaian."
      );
    },
  });

  const handleSubmit = form.handleSubmit((values) => {
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit Kolom Penilaian" : "Tambah Kolom Penilaian"}</DialogTitle>
          <DialogDescription>
            Tentukan kategori, nama kolom, dan bobot untuk perhitungan rata-rata tertimbang.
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
            <Label htmlFor="col-category">Kategori Penilaian</Label>
            <Select
              id="col-category"
              aria-invalid={Boolean(form.formState.errors.category)}
              {...form.register("category")}
            >
              {GRADEBOOK_CATEGORIES.map((cat: GradebookCategory) => (
                <option key={cat} value={cat}>
                  {GRADEBOOK_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </Select>
            {form.formState.errors.category && (
              <p className="text-danger-fg text-xs">{form.formState.errors.category.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="col-title">Judul Kolom</Label>
            <Input
              id="col-title"
              placeholder="Contoh: Harian 1, Tugas Proyek, atau PAS"
              aria-invalid={Boolean(form.formState.errors.title)}
              {...form.register("title")}
            />
            {form.formState.errors.title && (
              <p className="text-danger-fg text-xs">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="col-weight">Bobot Penilaian</Label>
            <Input
              id="col-weight"
              type="number"
              min="0.1"
              max="1000"
              step="0.5"
              className="tabular-nums"
              aria-invalid={Boolean(form.formState.errors.weight)}
              {...form.register("weight", { valueAsNumber: true })}
            />
            <p className="text-text-secondary text-xs">
              Contoh: isi 20 untuk bobot 20%, atau 1 / 2 / 3 untuk rasio bobot relatif.
            </p>
            {form.formState.errors.weight && (
              <p className="text-danger-fg text-xs">{form.formState.errors.weight.message}</p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending
                ? "Menyimpan..."
                : isEditing
                  ? "Simpan Perubahan"
                  : "Tambah Kolom"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
