"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AlertTriangle, CheckCircle2, Info, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { DIFFICULTY_LABELS, QUESTION_TYPES, type QuestionType } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import {
  DIFFICULTY_LABELS_ID,
  PHASE_LABELS,
  QUESTION_TYPE_LABELS,
  type GenerateAiQuestionsResponse,
  type QuestionBankItem,
} from "./types";

const aiGeneratorFormSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(2, "Topik materi minimal 2 karakter.")
    .max(200, "Topik materi maksimal 200 karakter."),
  question_count: z.coerce
    .number({ invalid_type_error: "Jumlah soal harus berupa angka." })
    .int("Jumlah soal harus bilangan bulat.")
    .min(1, "Minimal 1 soal.")
    .max(20, "Maksimal 20 soal per generate (1 unit AI)."),
  question_types: z.array(z.enum(QUESTION_TYPES)).min(1, "Pilih minimal 1 tipe soal.").max(4),
  difficulty_label: z.enum(DIFFICULTY_LABELS),
  cp_text: z.string().trim().max(4000, "Teks CP maksimal 4.000 karakter."),
  teacher_notes: z.string().trim().max(1500, "Catatan tambahan maksimal 1.500 karakter."),
});

type AiGeneratorFormValues = z.infer<typeof aiGeneratorFormSchema>;

export interface AiQuestionGeneratorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bank: QuestionBankItem;
  onGenerated?: (result: GenerateAiQuestionsResponse) => void;
}

/**
 * Guided AI question draft generator (`1..20` questions per `1 unit AI`)
 * with explicit quota banner, `Idempotency-Key`, and mandatory teacher review banner.
 */
export function AiQuestionGeneratorDialog({
  open,
  onOpenChange,
  bank,
  onGenerated,
}: AiQuestionGeneratorDialogProps) {
  const context = useStaffContext();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [idempotencyKey, setIdempotencyKey] = React.useState<string>("");
  const [submitError, setSubmitError] = React.useState<{
    message: string;
    refunded: boolean;
  } | null>(null);
  const [generatedResult, setGeneratedResult] = React.useState<GenerateAiQuestionsResponse | null>(
    null
  );

  const aiBalance = context.subscription?.ai_units_balance ?? 0;
  const aiMonthly = context.subscription?.monthly_ai_units ?? 0;

  const form = useForm<AiGeneratorFormValues>({
    resolver: zodResolver(aiGeneratorFormSchema),
    defaultValues: {
      topic: "",
      question_count: 5,
      question_types: ["MCQ"],
      difficulty_label: "MEDIUM",
      cp_text: "",
      teacher_notes: "",
    },
  });

  React.useEffect(() => {
    if (!open) return;
    setIdempotencyKey(crypto.randomUUID());
    setSubmitError(null);
    setGeneratedResult(null);
    form.reset({
      topic: "",
      question_count: 5,
      question_types: ["MCQ"],
      difficulty_label: "MEDIUM",
      cp_text: "",
      teacher_notes: "",
    });
  }, [open, form]);

  const generateMutation = useMutation({
    mutationFn: async (values: AiGeneratorFormValues) => {
      const key = idempotencyKey || crypto.randomUUID();
      return fetchApiJson<GenerateAiQuestionsResponse>(
        `/api/v1/question-banks/${bank.id}/generate-ai`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify({
            topic: values.topic.trim(),
            question_count: Number(values.question_count),
            question_types: values.question_types,
            difficulty_label: values.difficulty_label,
            ...(values.cp_text.trim() ? { cp_text: values.cp_text.trim() } : {}),
            ...(values.teacher_notes.trim() ? { teacher_notes: values.teacher_notes.trim() } : {}),
          }),
        }
      );
    },
    onSuccess: async (data) => {
      setSubmitError(null);
      setGeneratedResult(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] }),
        queryClient.invalidateQueries({ queryKey: ["questions", bank.id] }),
        queryClient.invalidateQueries({ queryKey: ["question-banks"] }),
      ]);
      router.refresh();
      onGenerated?.(data);
    },
    onError: async (err) => {
      const isRefunded = err instanceof ApiClientError && err.code === "AI_PROVIDER_ERROR_REFUNDED";
      setSubmitError({
        message:
          err instanceof ApiClientError
            ? err.message
            : "Gagal membuat draf soal dengan AI. Silakan coba lagi.",
        refunded: isRefunded,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] }),
      ]);
    },
  });

  const selectedTypes = form.watch("question_types");

  const toggleQuestionType = (type: QuestionType) => {
    const current = form.getValues("question_types");
    if (current.includes(type)) {
      if (current.length <= 1) return;
      form.setValue(
        "question_types",
        current.filter((t) => t !== type),
        { shouldValidate: true }
      );
    } else {
      form.setValue("question_types", [...current, type], { shouldValidate: true });
    }
    setIdempotencyKey(crypto.randomUUID());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>Buat Draf Soal dengan AI</DialogTitle>
            <Badge variant="brand" className="tabular-nums">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>1 unit AI / hingga 20 soal</span>
            </Badge>
          </div>
          <DialogDescription>
            Mapel <strong className="text-text-primary">{bank.subject_name}</strong> ·{" "}
            {PHASE_LABELS[bank.grade_phase]} · Bank{" "}
            <strong className="text-text-primary">{bank.title}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          {/* Explicit AI Quota Cost Indicator */}
          <div
            className={`border-hairline flex items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs ${
              aiBalance <= 0 ? "bg-danger-bg text-danger-fg" : "bg-brand-tint text-brand-on-tint"
            }`}
          >
            <span className="font-semibold tabular-nums">
              {aiBalance <= 0
                ? "Kuota AI sekolah habis (0 unit tersisa)."
                : `Menggunakan 1 unit AI · Sisa ${aiBalance} unit`}
            </span>
            <span className="tabular-nums opacity-85">Total bulanan: {aiMonthly} unit</span>
          </div>

          {generatedResult ? (
            <div className="flex flex-col gap-4">
              {/* Mandatory Human-in-the-Loop Warning Banner */}
              <div
                role="status"
                className="border-hairline bg-warning-bg text-warning-fg flex items-start gap-3 rounded-md border px-4 py-3.5"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-semibold">Draft AI — perlu ditinjau guru</p>
                  <p className="text-xs leading-5">
                    Hasil AI adalah draf awal dan otomatis ditandai dengan lencana{" "}
                    <strong>Draft AI</strong>. Wajib periksa kesesuaian materi, kunci jawaban, dan
                    rubrik sebelum dipakai di ujian atau permainan kelas.
                  </p>
                </div>
              </div>

              <div className="border-hairline bg-success-bg/50 text-text-primary flex items-start gap-3 rounded-md border px-4 py-3.5">
                <CheckCircle2
                  className="text-success-fg mt-0.5 h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-1 text-xs leading-5">
                  <p className="font-semibold tabular-nums">
                    {generatedResult.inserted_count} draf soal berhasil ditambahkan ke {bank.title}.
                  </p>
                  <p className="text-text-secondary tabular-nums">
                    Kuota digunakan: {generatedResult.ai_units_consumed} unit · Sisa kuota AI:{" "}
                    <strong>{generatedResult.remaining_ai_units} unit</strong>.
                  </p>
                  {generatedResult.pii_scrubbed_count > 0 && (
                    <p className="text-text-secondary tabular-nums">
                      Filter privasi otomatis menyaring {generatedResult.pii_scrubbed_count} pola
                      data pribadi sebelum dikirim ke AI.
                    </p>
                  )}
                </div>
              </div>

              <DialogFooter>
                <Button type="button" onClick={() => onOpenChange(false)}>
                  Lihat &amp; Tinjau Draft Soal
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              onSubmit={form.handleSubmit((values) => {
                setSubmitError(null);
                generateMutation.mutate(values);
              })}
              className="flex flex-col gap-4"
              noValidate
            >
              {submitError && (
                <div
                  role="alert"
                  className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3.5 py-2.5 text-xs leading-5 font-medium"
                >
                  {submitError.message}
                  {submitError.refunded && (
                    <span className="mt-1 block font-normal">
                      Konfirmasi sistem: 1 unit kuota AI Anda telah dikembalikan otomatis.
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="flex flex-col gap-1.5 sm:col-span-8">
                  <Label htmlFor="ai-topic">Topik / Materi Pokok</Label>
                  <Input
                    id="ai-topic"
                    placeholder="Mis. Sistem Pernapasan Manusia, Persamaan Linear"
                    {...form.register("topic", {
                      onChange: () => setIdempotencyKey(crypto.randomUUID()),
                    })}
                    aria-invalid={Boolean(form.formState.errors.topic)}
                  />
                  {form.formState.errors.topic && (
                    <p className="text-danger-fg text-xs">{form.formState.errors.topic.message}</p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-4">
                  <Label htmlFor="ai-count">Jumlah Soal (1–20)</Label>
                  <Input
                    id="ai-count"
                    type="number"
                    min="1"
                    max="20"
                    className="tabular-nums"
                    {...form.register("question_count", {
                      onChange: () => setIdempotencyKey(crypto.randomUUID()),
                    })}
                    aria-invalid={Boolean(form.formState.errors.question_count)}
                  />
                  {form.formState.errors.question_count && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.question_count.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="flex flex-col gap-1.5 sm:col-span-7">
                  <Label>Komposisi Tipe Soal</Label>
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    {QUESTION_TYPES.map((type) => {
                      const checked = selectedTypes.includes(type);
                      return (
                        <label
                          key={type}
                          className={`border-hairline flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                            checked
                              ? "border-brand bg-brand-tint text-brand-on-tint"
                              : "bg-elevated text-text-primary hover:bg-subtle"
                          }`}
                        >
                          <Checkbox checked={checked} onChange={() => toggleQuestionType(type)} />
                          <span>{QUESTION_TYPE_LABELS[type]}</span>
                        </label>
                      );
                    })}
                  </div>
                  {form.formState.errors.question_types && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.question_types.message}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-5">
                  <Label htmlFor="ai-difficulty">Tingkat Kesulitan</Label>
                  <Select
                    id="ai-difficulty"
                    {...form.register("difficulty_label", {
                      onChange: () => setIdempotencyKey(crypto.randomUUID()),
                    })}
                  >
                    {DIFFICULTY_LABELS.map((diff) => (
                      <option key={diff} value={diff}>
                        {DIFFICULTY_LABELS_ID[diff]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ai-cp">Capaian Pembelajaran (CP) Terkait (Opsional)</Label>
                <Textarea
                  id="ai-cp"
                  rows={2}
                  placeholder="Salin cuplikan CP Permendikdasmen 13/2025 untuk menyelaraskan tingkat kognitif soal..."
                  {...form.register("cp_text", {
                    onChange: () => setIdempotencyKey(crypto.randomUUID()),
                  })}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ai-notes">Catatan Instruksi Tambahan (Opsional)</Label>
                <Textarea
                  id="ai-notes"
                  rows={2}
                  placeholder="Mis. Sertakan soal kontekstual sehari-hari, hindari angka pecahan rumit..."
                  {...form.register("teacher_notes", {
                    onChange: () => setIdempotencyKey(crypto.randomUUID()),
                  })}
                />
                <p className="text-text-secondary flex items-center gap-1.5 text-[11px]">
                  <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Demi privasi (UU PDP), jangan sertakan nama siswa, NIS, email, atau nomor HP.
                  </span>
                </p>
              </div>

              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                  Batal
                </Button>
                <Button type="submit" disabled={generateMutation.isPending || aiBalance <= 0}>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {generateMutation.isPending
                      ? "Menyusun Draf Soal..."
                      : "Buat Draf AI (1 Unit AI)"}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
