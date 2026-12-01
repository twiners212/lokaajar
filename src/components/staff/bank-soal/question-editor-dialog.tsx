"use client";

import * as React from "react";
import Image from "next/image";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import { ImagePlus, Plus, Trash2 } from "lucide-react";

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
import {
  DIFFICULTY_LABELS,
  MCQ_OPTION_KEYS,
  QUESTION_TYPES,
  type DifficultyLabel,
  type McqOptionKey,
  type QuestionType,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import {
  DIFFICULTY_LABELS_ID,
  QUESTION_TYPE_LABELS,
  stripHtmlToText,
  type QuestionItem,
  type QuestionMediaUploadResponse,
} from "./types";

const MAX_IMAGE_BYTES = 1 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const questionEditorFormSchema = z
  .object({
    question_type: z.enum(QUESTION_TYPES),
    topic_tag: z
      .string()
      .trim()
      .min(1, "Topik / Materi wajib diisi.")
      .max(120, "Topik maksimal 120 karakter."),
    difficulty_label: z.enum(DIFFICULTY_LABELS),
    weight: z.coerce
      .number({ invalid_type_error: "Bobot harus berupa angka." })
      .positive("Bobot harus lebih dari 0.")
      .max(100, "Bobot maksimal 100."),
    stem_text: z
      .string()
      .trim()
      .min(1, "Teks pertanyaan wajib diisi.")
      .max(10000, "Teks pertanyaan maksimal 10.000 karakter."),
    mcq_options: z.array(
      z.object({
        key: z.enum(MCQ_OPTION_KEYS),
        text: z.string(),
      })
    ),
    mcq_correct_key: z.enum(MCQ_OPTION_KEYS),
    short_accepted_answers: z.array(
      z.object({
        value: z.string(),
      })
    ),
    short_case_sensitive: z.boolean(),
    matching_pairs: z.array(
      z.object({
        pair_id: z.string(),
        premise: z.string(),
        response: z.string(),
      })
    ),
    essay_rubric_text: z.string().max(4000, "Rubrik maksimal 4.000 karakter."),
    essay_sample_answer: z.string().max(4000, "Contoh jawaban maksimal 4.000 karakter."),
    essay_max_words: z.string().trim(),
  })
  .superRefine((data, ctx) => {
    if (data.question_type === "MCQ") {
      if (data.mcq_options.length < 4 || data.mcq_options.length > 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mcq_options"],
          message: "Pilihan Ganda harus memiliki 4 atau 5 opsi jawaban.",
        });
      }
      data.mcq_options.forEach((opt, idx) => {
        if (!opt.text.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["mcq_options", idx, "text"],
            message: `Teks opsi ${opt.key} wajib diisi.`,
          });
        }
      });
      const validKeys = new Set(data.mcq_options.map((opt) => opt.key));
      if (!validKeys.has(data.mcq_correct_key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mcq_correct_key"],
          message: "Pilih kunci jawaban yang sesuai dengan opsi tersedia.",
        });
      }
    } else if (data.question_type === "SHORT_ANSWER") {
      const nonEmpty = data.short_accepted_answers.filter((a) => a.value.trim().length > 0);
      if (nonEmpty.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["short_accepted_answers"],
          message: "Isian Singkat wajib memiliki minimal 1 variasi jawaban benar.",
        });
      }
    } else if (data.question_type === "MATCHING") {
      if (data.matching_pairs.length < 2 || data.matching_pairs.length > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["matching_pairs"],
          message: "Menjodohkan harus memiliki 2 hingga 10 pasangan.",
        });
      }
      data.matching_pairs.forEach((pair, idx) => {
        if (!pair.premise.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["matching_pairs", idx, "premise"],
            message: "Premis tidak boleh kosong.",
          });
        }
        if (!pair.response.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["matching_pairs", idx, "response"],
            message: "Pasangan respons tidak boleh kosong.",
          });
        }
      });
    } else if (data.question_type === "ESSAY") {
      if (data.essay_max_words !== "") {
        const parsed = Number(data.essay_max_words);
        if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 5000) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["essay_max_words"],
            message: "Batas kata harus bilangan bulat antara 1–5000.",
          });
        }
      }
    }
  });

type QuestionEditorFormValues = z.infer<typeof questionEditorFormSchema>;

function buildDefaultFormValues(question?: QuestionItem | null): QuestionEditorFormValues {
  if (!question) {
    return {
      question_type: "MCQ",
      topic_tag: "",
      difficulty_label: "MEDIUM",
      weight: 1,
      stem_text: "",
      mcq_options: [
        { key: "A", text: "" },
        { key: "B", text: "" },
        { key: "C", text: "" },
        { key: "D", text: "" },
      ],
      mcq_correct_key: "A",
      short_accepted_answers: [{ value: "" }],
      short_case_sensitive: false,
      matching_pairs: [
        { pair_id: "P1", premise: "", response: "" },
        { pair_id: "P2", premise: "", response: "" },
      ],
      essay_rubric_text: "",
      essay_sample_answer: "",
      essay_max_words: "",
    };
  }

  const mcqOptions =
    question.options_json.type === "MCQ"
      ? question.options_json.options.map((opt) => ({
          key: opt.key,
          text: stripHtmlToText(opt.label_html),
        }))
      : [
          { key: "A" as McqOptionKey, text: "" },
          { key: "B" as McqOptionKey, text: "" },
          { key: "C" as McqOptionKey, text: "" },
          { key: "D" as McqOptionKey, text: "" },
        ];

  const mcqCorrectKey: McqOptionKey =
    question.answer_key_json.type === "MCQ" ? question.answer_key_json.correct_key : "A";

  const shortAccepted =
    question.answer_key_json.type === "SHORT_ANSWER" &&
    question.answer_key_json.accepted_answers.length > 0
      ? question.answer_key_json.accepted_answers.map((val) => ({ value: val }))
      : [{ value: "" }];

  const shortCaseSensitive =
    question.answer_key_json.type === "SHORT_ANSWER"
      ? question.answer_key_json.case_sensitive
      : question.options_json.type === "SHORT_ANSWER"
        ? question.options_json.case_sensitive
        : false;

  const matchingPairs =
    question.options_json.type === "MATCHING" && question.options_json.pairs.length >= 2
      ? question.options_json.pairs.map((p) => ({
          pair_id: p.pair_id,
          premise: stripHtmlToText(p.premise_html),
          response: stripHtmlToText(p.response_html),
        }))
      : [
          { pair_id: "P1", premise: "", response: "" },
          { pair_id: "P2", premise: "", response: "" },
        ];

  const essayMaxWords =
    question.options_json.type === "ESSAY" && question.options_json.max_words
      ? String(question.options_json.max_words)
      : "";

  const essaySampleAnswer =
    question.answer_key_json.type === "ESSAY" && question.answer_key_json.sample_answer
      ? question.answer_key_json.sample_answer
      : "";

  return {
    question_type: question.question_type,
    topic_tag: question.topic_tag,
    difficulty_label: question.difficulty_label,
    weight: Number(question.weight) || 1,
    stem_text: stripHtmlToText(question.stem_html),
    mcq_options: mcqOptions,
    mcq_correct_key: mcqCorrectKey,
    short_accepted_answers: shortAccepted,
    short_case_sensitive: shortCaseSensitive,
    matching_pairs: matchingPairs,
    essay_rubric_text: question.rubric_text ?? "",
    essay_sample_answer: essaySampleAnswer,
    essay_max_words: essayMaxWords,
  };
}

function buildQuestionApiPayload(values: QuestionEditorFormValues) {
  const base = {
    topic_tag: values.topic_tag.trim(),
    difficulty_label: values.difficulty_label as DifficultyLabel,
    weight: Number(values.weight),
    stem_html: values.stem_text.trim(),
  };

  if (values.question_type === "MCQ") {
    return {
      ...base,
      question_type: "MCQ" as const,
      options_json: {
        type: "MCQ" as const,
        options: values.mcq_options.map((opt, idx) => ({
          key: MCQ_OPTION_KEYS[idx] ?? opt.key,
          label_html: opt.text.trim(),
        })),
      },
      answer_key_json: {
        type: "MCQ" as const,
        correct_key: values.mcq_correct_key,
      },
      rubric_text: null,
    };
  }

  if (values.question_type === "SHORT_ANSWER") {
    const accepted = values.short_accepted_answers
      .map((item) => item.value.trim())
      .filter((val) => val.length > 0);
    return {
      ...base,
      question_type: "SHORT_ANSWER" as const,
      options_json: {
        type: "SHORT_ANSWER" as const,
        case_sensitive: values.short_case_sensitive,
      },
      answer_key_json: {
        type: "SHORT_ANSWER" as const,
        accepted_answers: accepted,
        case_sensitive: values.short_case_sensitive,
      },
      rubric_text: null,
    };
  }

  if (values.question_type === "MATCHING") {
    const normalizedPairs = values.matching_pairs.map((pair, idx) => ({
      pair_id: `P${idx + 1}`,
      premise_html: pair.premise.trim(),
      response_html: pair.response.trim(),
    }));
    return {
      ...base,
      question_type: "MATCHING" as const,
      options_json: {
        type: "MATCHING" as const,
        pairs: normalizedPairs,
      },
      answer_key_json: {
        type: "MATCHING" as const,
        correct_pairs: normalizedPairs,
      },
      rubric_text: null,
    };
  }

  const parsedMaxWords = values.essay_max_words.trim()
    ? Number(values.essay_max_words.trim())
    : null;

  return {
    ...base,
    question_type: "ESSAY" as const,
    options_json: {
      type: "ESSAY" as const,
      max_words: parsedMaxWords,
    },
    answer_key_json: {
      type: "ESSAY" as const,
      sample_answer: values.essay_sample_answer.trim() || null,
    },
    rubric_text: values.essay_rubric_text.trim() || null,
  };
}

export interface QuestionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bankId: string;
  question?: QuestionItem | null;
  availableTopics: string[];
  onSaved?: (question: QuestionItem) => void;
}

/**
 * 4-type manual question editor modal (`MCQ`, `SHORT_ANSWER`, `MATCHING`, `ESSAY`)
 * with React Hook Form, Zod validation, and optional `<= 1 MB` image upload.
 */
export function QuestionEditorDialog({
  open,
  onOpenChange,
  bankId,
  question,
  availableTopics,
  onSaved,
}: QuestionEditorDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(question);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const topicDatalistId = React.useId();

  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [imageError, setImageError] = React.useState<string | null>(null);
  const [pendingImageFile, setPendingImageFile] = React.useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = React.useState<string | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = React.useState(false);

  const form = useForm<QuestionEditorFormValues>({
    resolver: zodResolver(questionEditorFormSchema),
    defaultValues: buildDefaultFormValues(question),
  });

  const mcqFieldArray = useFieldArray({
    control: form.control,
    name: "mcq_options",
  });

  const shortAnswerFieldArray = useFieldArray({
    control: form.control,
    name: "short_accepted_answers",
  });

  const matchingFieldArray = useFieldArray({
    control: form.control,
    name: "matching_pairs",
  });

  React.useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setImageError(null);
    setPendingImageFile(null);
    setRemoveExistingImage(false);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    form.reset(buildDefaultFormValues(question));
  }, [open, question, form]);

  React.useEffect(() => {
    return () => {
      if (pendingPreviewUrl) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [pendingPreviewUrl]);

  const activeType = form.watch("question_type");
  const watchedCorrectKey = form.watch("mcq_correct_key");

  const saveMutation = useMutation({
    mutationFn: async (values: QuestionEditorFormValues) => {
      const payload = buildQuestionApiPayload(values);
      let savedQuestion: QuestionItem;

      if (isEditing && question) {
        const patchBody = {
          ...payload,
          ...(removeExistingImage && !pendingImageFile ? { media_path: null } : {}),
        };
        const res = await fetchApiJson<{ question: QuestionItem }>(
          `/api/v1/questions/${question.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchBody),
          }
        );
        savedQuestion = res.question;
      } else {
        const res = await fetchApiJson<{ question: QuestionItem }>(
          `/api/v1/question-banks/${bankId}/questions`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );
        savedQuestion = res.question;
      }

      if (pendingImageFile) {
        const formData = new FormData();
        formData.append("file", pendingImageFile);
        const mediaRes = await fetchApiJson<QuestionMediaUploadResponse>(
          `/api/v1/questions/${savedQuestion.id}/media`,
          {
            method: "POST",
            body: formData,
          }
        );
        savedQuestion = {
          ...savedQuestion,
          media_path: mediaRes.media_path,
          media_signed_url: mediaRes.signed_url,
        };
      }

      return savedQuestion;
    },
    onSuccess: async (saved) => {
      setSubmitError(null);
      await queryClient.invalidateQueries({ queryKey: ["questions", bankId] });
      await queryClient.invalidateQueries({ queryKey: ["question-banks"] });
      onSaved?.(saved);
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan butir soal ke server."
      );
    },
  });

  const handleImageSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setImageError("Format gambar harus PNG, JPG, atau WebP.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError("Ukuran gambar soal maksimal 1 MB.");
      return;
    }

    setImageError(null);
    setRemoveExistingImage(false);
    setPendingImageFile(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const handleRemoveImage = () => {
    setImageError(null);
    setPendingImageFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (question?.media_path) {
      setRemoveExistingImage(true);
    }
  };

  const handleAddMcqOption = () => {
    if (mcqFieldArray.fields.length >= 5) return;
    mcqFieldArray.append({ key: "E", text: "" });
  };

  const handleRemoveLastMcqOption = () => {
    if (mcqFieldArray.fields.length <= 4) return;
    const removedKey = MCQ_OPTION_KEYS[mcqFieldArray.fields.length - 1];
    mcqFieldArray.remove(mcqFieldArray.fields.length - 1);
    if (watchedCorrectKey === removedKey) {
      form.setValue("mcq_correct_key", "A", { shouldValidate: true });
    }
  };

  const activeImagePreview =
    pendingPreviewUrl ?? (!removeExistingImage ? question?.media_signed_url : null) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{isEditing ? "Sunting Butir Soal" : "Buat Soal Manual"}</DialogTitle>
            {question?.source === "AI_DRAFT" && (
              <Badge variant="warning">Draft AI — Tinjau Guru</Badge>
            )}
          </div>
          <DialogDescription>
            Lengkapi isi soal, topik materi, tingkat kesulitan, bobot skor, dan kunci jawaban atau
            rubrik penskoran.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={form.handleSubmit((values) => {
            setSubmitError(null);
            saveMutation.mutate(values);
          })}
          className="mt-4 flex flex-col gap-5"
          noValidate
        >
          {submitError && (
            <div
              role="alert"
              className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3.5 py-2.5 text-xs font-medium"
            >
              {submitError}
            </div>
          )}

          {/* Metadata Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="flex flex-col gap-1.5 sm:col-span-4">
              <Label htmlFor="q-type">Tipe Soal</Label>
              <Select
                id="q-type"
                disabled={isEditing}
                value={activeType}
                onChange={(e) => {
                  form.setValue("question_type", e.target.value as QuestionType, {
                    shouldValidate: true,
                  });
                }}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {QUESTION_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-4">
              <Label htmlFor="q-difficulty">Tingkat Kesulitan</Label>
              <Select id="q-difficulty" {...form.register("difficulty_label")}>
                {DIFFICULTY_LABELS.map((diff) => (
                  <option key={diff} value={diff}>
                    {DIFFICULTY_LABELS_ID[diff]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-4">
              <Label htmlFor="q-weight">Bobot Skor</Label>
              <Input
                id="q-weight"
                type="number"
                step="0.5"
                min="0.5"
                max="100"
                className="tabular-nums"
                {...form.register("weight")}
                aria-invalid={Boolean(form.formState.errors.weight)}
              />
              {form.formState.errors.weight && (
                <p className="text-danger-fg text-xs">{form.formState.errors.weight.message}</p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="q-topic">Topik / Materi (untuk analisis ketuntasan KKTP)</Label>
            <Input
              id="q-topic"
              list={topicDatalistId}
              placeholder="Mis. Struktur Tumbuhan, Getaran & Gelombang"
              {...form.register("topic_tag")}
              aria-invalid={Boolean(form.formState.errors.topic_tag)}
            />
            <datalist id={topicDatalistId}>
              {availableTopics.map((topic) => (
                <option key={topic} value={topic} />
              ))}
            </datalist>
            {form.formState.errors.topic_tag && (
              <p className="text-danger-fg text-xs">{form.formState.errors.topic_tag.message}</p>
            )}
          </div>

          {/* Question Stem */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="q-stem">Teks Pertanyaan</Label>
            <Textarea
              id="q-stem"
              rows={3}
              placeholder="Tuliskan pertanyaan atau stimulus soal secara jelas..."
              {...form.register("stem_text")}
              aria-invalid={Boolean(form.formState.errors.stem_text)}
            />
            {form.formState.errors.stem_text && (
              <p className="text-danger-fg text-xs">{form.formState.errors.stem_text.message}</p>
            )}
          </div>

          {/* Optional Image Attachment <= 1 MB */}
          <div className="border-hairline bg-subtle/40 flex flex-col gap-3 rounded-md border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-text-primary text-[13px] font-medium">
                  Lampiran Gambar Soal (Opsional)
                </span>
                <span className="text-text-secondary text-xs tabular-nums">
                  Format PNG, JPG, atau WebP · Maksimal 1 MB
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageSelected}
                  className="sr-only"
                  aria-label="Pilih gambar soal"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{activeImagePreview ? "Ganti Gambar" : "Unggah Gambar"}</span>
                </Button>
                {activeImagePreview && (
                  <Button type="button" variant="ghost" size="sm" onClick={handleRemoveImage}>
                    <Trash2 className="text-danger-fg h-3.5 w-3.5" aria-hidden="true" />
                    <span className="text-danger-fg">Hapus</span>
                  </Button>
                )}
              </div>
            </div>

            {activeImagePreview && (
              <div className="border-hairline bg-elevated relative inline-flex max-w-xs overflow-hidden rounded-md border p-1.5">
                <Image
                  src={activeImagePreview}
                  alt="Pratinjau gambar lampiran soal"
                  width={280}
                  height={160}
                  unoptimized
                  className="max-h-40 w-auto rounded object-contain"
                />
              </div>
            )}

            {imageError && (
              <p role="alert" className="text-danger-fg text-xs">
                {imageError}
              </p>
            )}
          </div>

          {/* Type-specific Fields */}
          {activeType === "MCQ" && (
            <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-text-primary text-sm font-semibold">
                    Opsi Jawaban &amp; Kunci Tunggal (4–5 Opsi)
                  </h3>
                  <p className="text-text-secondary text-xs">
                    Pilih satu huruf kunci jawaban yang benar di sebelah kiri setiap opsi.
                  </p>
                </div>
                {mcqFieldArray.fields.length < 5 ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleAddMcqOption}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Opsi E</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleRemoveLastMcqOption}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus Opsi E</span>
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                {mcqFieldArray.fields.map((field, idx) => {
                  const optKey = MCQ_OPTION_KEYS[idx] ?? field.key;
                  const isCorrect = watchedCorrectKey === optKey;
                  const optError = form.formState.errors.mcq_options?.[idx]?.text;
                  return (
                    <div key={field.id} className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            form.setValue("mcq_correct_key", optKey, { shouldValidate: true })
                          }
                          aria-pressed={isCorrect}
                          aria-label={`Tandai opsi ${optKey} sebagai kunci jawaban benar`}
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md border text-sm font-semibold transition-colors ${
                            isCorrect
                              ? "border-success bg-success-bg text-success-fg"
                              : "border-hairline bg-subtle text-text-secondary hover:text-text-primary"
                          }`}
                        >
                          {optKey}
                        </button>
                        <Input
                          placeholder={`Isi teks pilihan ${optKey}...`}
                          {...form.register(`mcq_options.${idx}.text`)}
                          aria-invalid={Boolean(optError)}
                        />
                      </div>
                      {optError && (
                        <p className="text-danger-fg pl-12 text-xs">{optError.message}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="text-text-secondary text-xs">
                Kunci jawaban aktif:{" "}
                <strong className="text-success-fg font-semibold">Opsi {watchedCorrectKey}</strong>
              </p>
            </div>
          )}

          {activeType === "SHORT_ANSWER" && (
            <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-text-primary text-sm font-semibold">
                    Variasi Kunci Jawaban Benar
                  </h3>
                  <p className="text-text-secondary text-xs">
                    Masukkan satu atau lebih variasi jawaban yang dianggap benar (mis.{" "}
                    <code>Hz</code> dan <code>Hertz</code>).
                  </p>
                </div>
                {shortAnswerFieldArray.fields.length < 20 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => shortAnswerFieldArray.append({ value: "" })}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Variasi</span>
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {shortAnswerFieldArray.fields.map((field, idx) => (
                  <div key={field.id} className="flex items-center gap-2">
                    <Input
                      placeholder={`Variasi jawaban ${idx + 1}...`}
                      {...form.register(`short_accepted_answers.${idx}.value`)}
                    />
                    {shortAnswerFieldArray.fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Hapus variasi jawaban ${idx + 1}`}
                        onClick={() => shortAnswerFieldArray.remove(idx)}
                      >
                        <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              {form.formState.errors.short_accepted_answers?.message && (
                <p className="text-danger-fg text-xs">
                  {form.formState.errors.short_accepted_answers.message}
                </p>
              )}

              <label className="mt-1 flex cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox
                  checked={form.watch("short_case_sensitive")}
                  onChange={(e) =>
                    form.setValue("short_case_sensitive", e.target.checked, { shouldDirty: true })
                  }
                />
                <span className="text-text-primary text-[13px]">
                  Peka huruf besar/kecil (<em>Case-sensitive</em>)
                </span>
              </label>
            </div>
          )}

          {activeType === "MATCHING" && (
            <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-text-primary text-sm font-semibold">
                    Pasangan Premis &amp; Respons (2–10 Pasang)
                  </h3>
                  <p className="text-text-secondary text-xs">
                    Setiap baris mendefinisikan pasangan 1-ke-1 yang benar (opsi respons akan diacak
                    saat ujian).
                  </p>
                </div>
                {matchingFieldArray.fields.length < 10 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      matchingFieldArray.append({
                        pair_id: `P${matchingFieldArray.fields.length + 1}`,
                        premise: "",
                        response: "",
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Pasangan</span>
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                {matchingFieldArray.fields.map((field, idx) => {
                  const pairErr = form.formState.errors.matching_pairs?.[idx];
                  return (
                    <div
                      key={field.id}
                      className="grid grid-cols-1 items-start gap-2 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-5">
                        <Input
                          placeholder={`Premis ${idx + 1}...`}
                          {...form.register(`matching_pairs.${idx}.premise`)}
                          aria-invalid={Boolean(pairErr?.premise)}
                        />
                        {pairErr?.premise && (
                          <p className="text-danger-fg mt-1 text-xs">{pairErr.premise.message}</p>
                        )}
                      </div>
                      <div className="sm:col-span-6">
                        <Input
                          placeholder={`Pasangan benar ${idx + 1}...`}
                          {...form.register(`matching_pairs.${idx}.response`)}
                          aria-invalid={Boolean(pairErr?.response)}
                        />
                        {pairErr?.response && (
                          <p className="text-danger-fg mt-1 text-xs">{pairErr.response.message}</p>
                        )}
                      </div>
                      <div className="flex justify-end sm:col-span-1">
                        {matchingFieldArray.fields.length > 2 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus pasangan ${idx + 1}`}
                            onClick={() => matchingFieldArray.remove(idx)}
                          >
                            <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeType === "ESSAY" && (
            <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="q-essay-rubric">Rubrik / Pedoman Penskoran Guru</Label>
                <Textarea
                  id="q-essay-rubric"
                  rows={3}
                  placeholder="Tuliskan kriteria penilaian poin (mis. 5 poin jika menjelaskan medium perambatan, 5 poin untuk contoh)..."
                  {...form.register("essay_rubric_text")}
                  aria-invalid={Boolean(form.formState.errors.essay_rubric_text)}
                />
                {form.formState.errors.essay_rubric_text && (
                  <p className="text-danger-fg text-xs">
                    {form.formState.errors.essay_rubric_text.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="flex flex-col gap-1.5 sm:col-span-8">
                  <Label htmlFor="q-essay-sample">Contoh Jawaban Ideal (Opsional)</Label>
                  <Input
                    id="q-essay-sample"
                    placeholder="Acuan singkat jawaban yang diharapkan..."
                    {...form.register("essay_sample_answer")}
                  />
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-4">
                  <Label htmlFor="q-essay-maxwords">Batas Kata (Opsional)</Label>
                  <Input
                    id="q-essay-maxwords"
                    type="number"
                    min="1"
                    max="5000"
                    placeholder="Mis. 250"
                    className="tabular-nums"
                    {...form.register("essay_max_words")}
                    aria-invalid={Boolean(form.formState.errors.essay_max_words)}
                  />
                  {form.formState.errors.essay_max_words && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.essay_max_words.message}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Menyimpan..."
                : isEditing
                  ? "Simpan Perubahan"
                  : "Simpan Butir Soal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
