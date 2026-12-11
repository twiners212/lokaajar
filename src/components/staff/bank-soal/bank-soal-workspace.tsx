"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileUp,
  FolderPlus,
  ImageIcon,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CURRICULUM_PHASES,
  DIFFICULTY_LABELS,
  QUESTION_SOURCES,
  QUESTION_TYPES,
  VISIBILITY_SCOPES,
  type DifficultyLabel,
  type QuestionSource,
  type StaffRole,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson, ROLE_LABELS } from "../providers";
import { useStaffContext } from "../staff-shell";
import { AiQuestionGeneratorDialog } from "./ai-question-generator-dialog";
import { QuestionEditorDialog } from "./question-editor-dialog";
import { QuestionImportWizard } from "./question-import-wizard";
import {
  DIFFICULTY_LABELS_ID,
  PHASE_LABELS,
  QUESTION_SOURCE_LABELS,
  QUESTION_TYPE_LABELS,
  VISIBILITY_LABELS,
  fetchApiEnvelope,
  stripHtmlToText,
  type GenerateAiQuestionsResponse,
  type QuestionBankItem,
  type QuestionItem,
  type QuestionListResponse,
  type SubjectOption,
} from "./types";

const PAGE_LIMIT = 20;

const bankFormSchema = z.object({
  subject_id: z.string().uuid("Pilih mata pelajaran terlebih dahulu."),
  grade_phase: z.enum(CURRICULUM_PHASES),
  title: z
    .string()
    .trim()
    .min(3, "Judul bank soal minimal 3 karakter.")
    .max(160, "Judul bank soal maksimal 160 karakter."),
  visibility: z.enum(VISIBILITY_SCOPES),
});

type BankFormValues = z.infer<typeof bankFormSchema>;

function getDifficultyBadgeVariant(level: DifficultyLabel): "success" | "warning" | "danger" {
  if (level === "EASY") return "success";
  if (level === "HARD") return "danger";
  return "warning";
}

function getSourceBadgeVariant(source: QuestionSource): "warning" | "success" | "outline" {
  if (source === "AI_DRAFT") return "warning";
  if (source === "IMPORT_EXCEL" || source === "IMPORT_WORD") return "success";
  return "outline";
}

function describeQuestionStructure(question: QuestionItem): string {
  if (question.question_type === "MCQ" && question.options_json.type === "MCQ") {
    const optCount = question.options_json.options.length;
    const key =
      question.answer_key_json.type === "MCQ" ? question.answer_key_json.correct_key : "—";
    return `Pilihan Ganda (${optCount} Opsi) · Kunci: ${key}`;
  }
  if (
    question.question_type === "SHORT_ANSWER" &&
    question.answer_key_json.type === "SHORT_ANSWER"
  ) {
    const variants = question.answer_key_json.accepted_answers.length;
    return `Isian Singkat (${variants} variasi)`;
  }
  if (question.question_type === "MATCHING" && question.options_json.type === "MATCHING") {
    return `Menjodohkan (${question.options_json.pairs.length} Pasang)`;
  }
  if (question.question_type === "ESSAY") {
    return question.rubric_text ? "Esai · Dengan Rubrik Penskoran" : "Esai · Koreksi Manual";
  }
  return QUESTION_TYPE_LABELS[question.question_type];
}

/**
 * SCR-06 Bank Soal & Impor Word/Excel workspace:
 * Bank Soal selector/CRUD, dense filterable 4-type question table, manual editor,
 * 0-AI-quota `.xlsx`/`.docx` import wizard, and guided AI draft generator.
 */
export function BankSoalWorkspace() {
  const context = useStaffContext();
  const router = useRouter();
  const queryClient = useQueryClient();

  const isTeacher = context.user.active_role === "TEACHER";
  const canSwitchToTeacher = context.user.available_roles.includes("TEACHER");
  const isAdmin = context.user.active_role === "SCHOOL_ADMIN";

  // Bank & filter state
  const [subjectFilter, setSubjectFilter] = React.useState<string>("");
  const [selectedBankId, setSelectedBankId] = React.useState<string>("");
  const [searchInput, setSearchInput] = React.useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = React.useState<string>("");
  const [topicFilter, setTopicFilter] = React.useState<string>("");
  const [typeFilter, setTypeFilter] = React.useState<string>("");
  const [difficultyFilter, setDifficultyFilter] = React.useState<string>("");
  const [sourceFilter, setSourceFilter] = React.useState<string>("");

  // Cursor pagination stack: cursorHistory[pageIndex] is the cursor passed to GET /questions
  const [cursorHistory, setCursorHistory] = React.useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = React.useState<number>(0);

  // Selection & modals state
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [bankDialog, setBankDialog] = React.useState<
    { mode: "create" } | { mode: "edit"; bank: QuestionBankItem } | null
  >(null);
  const [deleteBankTarget, setDeleteBankTarget] = React.useState<QuestionBankItem | null>(null);
  const [questionDialog, setQuestionDialog] = React.useState<
    { mode: "create" } | { mode: "edit"; question: QuestionItem } | null
  >(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] = React.useState<QuestionItem | null>(null);
  const [importOpen, setImportOpen] = React.useState<boolean>(false);
  const [aiDialogOpen, setAiDialogOpen] = React.useState<boolean>(false);

  // Banners & error messages
  const [bannerError, setBannerError] = React.useState<string | null>(null);
  const [aiReviewNotice, setAiReviewNotice] = React.useState<{
    insertedCount: number;
    remainingUnits: number;
  } | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Reset pagination & selection when filters or selected bank change
  React.useEffect(() => {
    setCursorHistory([null]);
    setPageIndex(0);
    setSelectedIds(new Set());
  }, [selectedBankId, debouncedSearch, topicFilter, typeFilter, difficultyFilter, sourceFilter]);

  const subjectsQuery = useQuery({
    queryKey: ["subjects"],
    queryFn: () => fetchApiJson<{ subjects: SubjectOption[] }>("/api/v1/subjects"),
  });

  const bankQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (subjectFilter) params.set("subject_id", subjectFilter);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [subjectFilter]);

  const banksQuery = useQuery({
    queryKey: ["question-banks", subjectFilter],
    queryFn: () =>
      fetchApiJson<{ question_banks: QuestionBankItem[] }>(
        `/api/v1/question-banks${bankQueryString}`
      ),
  });

  const subjects = React.useMemo(
    () => subjectsQuery.data?.subjects ?? [],
    [subjectsQuery.data?.subjects]
  );
  const banks = React.useMemo(
    () => banksQuery.data?.question_banks ?? [],
    [banksQuery.data?.question_banks]
  );

  // Keep selectedBankId synchronized with available banks
  React.useEffect(() => {
    if (banks.length === 0) {
      if (selectedBankId !== "") setSelectedBankId("");
      return;
    }
    const stillExists = banks.some((b) => b.id === selectedBankId);
    if (!stillExists) {
      setSelectedBankId(banks[0]!.id);
    }
  }, [banks, selectedBankId]);

  const activeBank = React.useMemo(
    () => banks.find((b) => b.id === selectedBankId) ?? null,
    [banks, selectedBankId]
  );

  const activeCursor = cursorHistory[pageIndex] ?? null;

  const questionsQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (typeFilter) params.set("question_type", typeFilter);
    if (topicFilter) params.set("topic_tag", topicFilter);
    if (difficultyFilter) params.set("difficulty_label", difficultyFilter);
    if (sourceFilter) params.set("source", sourceFilter);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (activeCursor) params.set("cursor", activeCursor);
    params.set("limit", String(PAGE_LIMIT));
    return `?${params.toString()}`;
  }, [typeFilter, topicFilter, difficultyFilter, sourceFilter, debouncedSearch, activeCursor]);

  const questionsQuery = useQuery({
    queryKey: [
      "questions",
      selectedBankId,
      typeFilter,
      topicFilter,
      difficultyFilter,
      sourceFilter,
      debouncedSearch,
      activeCursor,
    ],
    enabled: Boolean(selectedBankId),
    queryFn: () =>
      fetchApiEnvelope<QuestionListResponse>(
        `/api/v1/question-banks/${selectedBankId}/questions${questionsQueryString}`
      ),
  });

  const questionRows = React.useMemo(
    () => questionsQuery.data?.data.questions ?? [],
    [questionsQuery.data?.data.questions]
  );
  const availableTopics = React.useMemo(
    () => questionsQuery.data?.data.available_topics ?? [],
    [questionsQuery.data?.data.available_topics]
  );
  const pagination = questionsQuery.data?.pagination;
  const totalQuestions = pagination?.total ?? activeBank?.question_count ?? 0;

  const hasVisibleAiDrafts = React.useMemo(
    () => questionRows.some((q) => q.source === "AI_DRAFT"),
    [questionRows]
  );

  const canMutateBank = isTeacher && Boolean(activeBank?.can_edit);

  // Role switch mutation for convenience
  const switchToTeacherMutation = useMutation({
    mutationFn: () =>
      fetchApiJson<{ active_role: StaffRole }>("/api/v1/auth/switch-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "TEACHER" }),
      }),
    onSuccess: async () => {
      setBannerError(null);
      await queryClient.invalidateQueries({ queryKey: ["tenant-me"] });
      await queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] });
      router.refresh();
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Gagal beralih ke peran Guru.");
    },
  });

  // Create / Edit Question Bank form
  const bankForm = useForm<BankFormValues>({
    resolver: zodResolver(bankFormSchema),
    defaultValues: {
      subject_id: "",
      grade_phase: "D",
      title: "",
      visibility: "PRIVATE",
    },
  });

  React.useEffect(() => {
    if (!bankDialog) return;
    setBannerError(null);
    if (bankDialog.mode === "edit") {
      bankForm.reset({
        subject_id: bankDialog.bank.subject_id,
        grade_phase: bankDialog.bank.grade_phase,
        title: bankDialog.bank.title,
        visibility: bankDialog.bank.visibility,
      });
    } else {
      bankForm.reset({
        subject_id: subjectFilter || subjects[0]?.id || "",
        grade_phase: "D",
        title: "",
        visibility: "PRIVATE",
      });
    }
  }, [bankDialog, bankForm, subjectFilter, subjects]);

  const saveBankMutation = useMutation({
    mutationFn: async (values: BankFormValues) => {
      if (bankDialog?.mode === "edit") {
        return fetchApiJson<{ question_bank: QuestionBankItem }>(
          `/api/v1/question-banks/${bankDialog.bank.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(values),
          }
        );
      }
      return fetchApiJson<{ question_bank: QuestionBankItem }>("/api/v1/question-banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
    },
    onSuccess: async (res) => {
      setBannerError(null);
      setBankDialog(null);
      setSelectedBankId(res.question_bank.id);
      await queryClient.invalidateQueries({ queryKey: ["question-banks"] });
    },
    onError: (err) => {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan data bank soal."
      );
    },
  });

  const deleteBankMutation = useMutation({
    mutationFn: (bankId: string) =>
      fetchApiJson<{ deleted_id: string }>(`/api/v1/question-banks/${bankId}`, {
        method: "DELETE",
      }),
    onSuccess: async () => {
      setBannerError(null);
      setDeleteBankTarget(null);
      setSelectedBankId("");
      await queryClient.invalidateQueries({ queryKey: ["question-banks"] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Gagal menghapus bank soal.");
    },
  });

  const deleteQuestionMutation = useMutation({
    mutationFn: (questionId: string) =>
      fetchApiJson<{ deleted_id: string }>(`/api/v1/questions/${questionId}`, {
        method: "DELETE",
      }),
    onSuccess: async (_, deletedId) => {
      setBannerError(null);
      setDeleteQuestionTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deletedId);
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["questions", selectedBankId] });
      await queryClient.invalidateQueries({ queryKey: ["question-banks"] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Gagal menghapus butir soal.");
    },
  });

  // Checkbox selection helpers
  const allVisibleSelected =
    questionRows.length > 0 && questionRows.every((q) => selectedIds.has(q.id));
  const someVisibleSelected =
    questionRows.some((q) => selectedIds.has(q.id)) && !allVisibleSelected;

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const q of questionRows) {
        if (checked) {
          next.add(q.id);
        } else {
          next.delete(q.id);
        }
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const resetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setTopicFilter("");
    setTypeFilter("");
    setDifficultyFilter("");
    setSourceFilter("");
  };

  const handleNextPage = () => {
    if (!pagination?.next_cursor) return;
    const nextCursor = pagination.next_cursor;
    setCursorHistory((prev) => {
      const copy = prev.slice(0, pageIndex + 1);
      copy.push(nextCursor);
      return copy;
    });
    setPageIndex((prev) => prev + 1);
  };

  const handlePrevPage = () => {
    if (pageIndex <= 0) return;
    setPageIndex((prev) => prev - 1);
  };

  const handleAiGenerated = (res: GenerateAiQuestionsResponse) => {
    setAiReviewNotice({
      insertedCount: res.inserted_count,
      remainingUnits: res.remaining_ai_units,
    });
  };

  const rangeStart = questionRows.length === 0 ? 0 : pageIndex * PAGE_LIMIT + 1;
  const rangeEnd = pageIndex * PAGE_LIMIT + questionRows.length;

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header & Primary Actions Row */}
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">Bank Soal</h1>
          <Badge variant="default" className="px-3 py-1 tabular-nums">
            {totalQuestions} Butir Soal
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={!canMutateBank}
            onClick={() => setImportOpen(true)}
            className="min-h-11 gap-2 sm:min-h-10"
          >
            <FileUp className="text-text-secondary h-4 w-4" aria-hidden="true" />
            <span>Impor Word / Excel</span>
            <span className="bg-success-bg text-success-fg rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums">
              0 Kuota AI
            </span>
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={!canMutateBank}
            onClick={() => setAiDialogOpen(true)}
            className="border-brand text-brand hover:bg-brand-tint hover:text-brand-on-tint min-h-11 gap-2 tabular-nums sm:min-h-10"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Buat dengan AI (1 unit / 20 soal)</span>
          </Button>

          <Button
            type="button"
            disabled={!canMutateBank}
            onClick={() => setQuestionDialog({ mode: "create" })}
            className="min-h-11 sm:min-h-10"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Buat Soal Manual</span>
          </Button>
        </div>
      </header>

      {/* Role Switch Helper when not active TEACHER */}
      {!isTeacher && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Mode Baca (Peran Aktif: {ROLE_LABELS[context.user.active_role]})
              </p>
              <p className="text-xs leading-5">
                Pembuatan bank soal, penyuntingan butir soal, impor Word/Excel, dan generate soal AI
                khusus tersedia pada peran Guru.
              </p>
            </div>
          </div>
          {canSwitchToTeacher && (
            <Button
              type="button"
              size="sm"
              disabled={switchToTeacherMutation.isPending}
              onClick={() => switchToTeacherMutation.mutate()}
              className="shrink-0"
            >
              {switchToTeacherMutation.isPending ? "Mengalihkan..." : "Beralih ke Peran Guru"}
            </Button>
          )}
        </aside>
      )}

      {bannerError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {bannerError}
        </div>
      )}

      {/* Bank Soal Selector & Create Bank Card */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
            <div className="flex flex-col gap-1.5 lg:col-span-3">
              <Label htmlFor="bank-subject-filter">Filter Mata Pelajaran</Label>
              <Select
                id="bank-subject-filter"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
              >
                <option value="">Semua Mata Pelajaran</option>
                {subjects.map((subj) => (
                  <option key={subj.id} value={subj.id}>
                    {subj.name} ({subj.code})
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 lg:col-span-5">
              <Label htmlFor="bank-selector">Paket Bank Soal Aktif</Label>
              <Select
                id="bank-selector"
                value={selectedBankId}
                disabled={banks.length === 0}
                onChange={(e) => setSelectedBankId(e.target.value)}
              >
                {banks.length === 0 ? (
                  <option value="">Belum ada bank soal untuk filter ini</option>
                ) : (
                  banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} · {b.subject_name} (Fase {b.grade_phase}) — {b.question_count} soal
                    </option>
                  ))
                )}
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:col-span-4 lg:justify-end">
              {isTeacher && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={subjects.length === 0}
                  onClick={() => setBankDialog({ mode: "create" })}
                  className="min-h-11 sm:min-h-10"
                >
                  <FolderPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Bank Soal Baru</span>
                </Button>
              )}

              {activeBank && canMutateBank && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Sunting info bank soal"
                    title="Sunting info bank soal"
                    onClick={() => setBankDialog({ mode: "edit", bank: activeBank })}
                    className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Hapus bank soal"
                    title="Hapus bank soal"
                    onClick={() => setDeleteBankTarget(activeBank)}
                    className="min-h-11 min-w-11 sm:min-h-10 sm:min-w-10"
                  >
                    <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                  </Button>
                </>
              )}
            </div>
          </div>

          {activeBank && (
            <div className="border-hairline flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
              <Badge variant="brand">{activeBank.subject_name}</Badge>
              <Badge variant="outline">Fase {activeBank.grade_phase}</Badge>
              <Badge variant={activeBank.visibility === "SHARED_LIBRARY" ? "info" : "outline"}>
                {VISIBILITY_LABELS[activeBank.visibility]}
              </Badge>
              <span className="text-text-secondary">
                Pembuat: <strong className="text-text-primary">{activeBank.author_name}</strong>
              </span>
              {!activeBank.can_edit && (
                <span className="text-text-secondary">
                  (Hanya baca — paket Pustaka Bersama milik rekan guru)
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* No subjects / no banks empty state */}
      {subjectsQuery.isSuccess && subjects.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <BookOpen className="text-brand h-8 w-8" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h2 className="text-text-primary text-base font-semibold">
                Belum Ada Mata Pelajaran Terdaftar
              </h2>
              <p className="text-text-secondary max-w-md text-xs leading-5">
                Daftarkan minimal satu mata pelajaran sekolah terlebih dahulu sebelum membuat wadah
                Bank Soal.
              </p>
            </div>
            {isAdmin || context.user.available_roles.includes("SCHOOL_ADMIN") ? (
              <Link href="/pengaturan?tab=kelas-siswa">
                <Button type="button" variant="secondary">
                  Buka Pengaturan Kelas &amp; Mapel
                </Button>
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : banksQuery.isSuccess && banks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <FolderPlus className="text-brand h-8 w-8" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h2 className="text-text-primary text-base font-semibold">
                Belum Ada Wadah Bank Soal
              </h2>
              <p className="text-text-secondary max-w-md text-xs leading-5">
                Buat Bank Soal pertama Anda untuk mulai menulis soal manual, mengimpor file
                Word/Excel (0 kuota AI), atau menyusun draf soal dengan AI.
              </p>
            </div>
            {isTeacher && (
              <Button type="button" onClick={() => setBankDialog({ mode: "create" })}>
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span>Buat Bank Soal Pertama</span>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* AI Draft Human-in-the-Loop Banner */}
          {(aiReviewNotice || hasVisibleAiDrafts) && (
            <aside
              role="status"
              className="border-hairline bg-warning-bg text-warning-fg flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <p className="font-semibold">
                    Draft AI — perlu ditinjau guru
                    {aiReviewNotice ? ` (${aiReviewNotice.insertedCount} soal baru)` : ""}
                  </p>
                  <p className="text-xs leading-5">
                    Butir soal bertanda <strong>Draft AI</strong> perlu diperiksa kembali oleh guru
                    (teks soal, kunci jawaban, dan rubrik) sebelum dipakai pada sesi ujian atau
                    permainan kelas.
                  </p>
                </div>
              </div>
              {sourceFilter !== "AI_DRAFT" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSourceFilter("AI_DRAFT")}
                  className="shrink-0"
                >
                  Filter Draft AI
                </Button>
              )}
            </aside>
          )}

          {/* Filter Bar */}
          <section
            aria-label="Filter soal"
            className="border-hairline bg-elevated flex flex-col items-stretch gap-3 rounded-lg border p-3.5 lg:flex-row lg:items-center"
          >
            <div className="relative flex flex-1 items-center">
              <Search
                className="text-text-secondary pointer-events-none absolute left-3 h-4 w-4"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari teks soal atau topik..."
                aria-label="Cari teks soal atau topik"
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[160px]">
                <Select
                  aria-label="Filter topik"
                  value={topicFilter}
                  onChange={(e) => setTopicFilter(e.target.value)}
                >
                  <option value="">Topik: Semua Topik</option>
                  {availableTopics.map((topic) => (
                    <option key={topic} value={topic}>
                      {topic}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="min-w-[155px]">
                <Select
                  aria-label="Filter tipe soal"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                >
                  <option value="">Semua Tipe Soal</option>
                  {QUESTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {QUESTION_TYPE_LABELS[type]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="min-w-[140px]">
                <Select
                  aria-label="Filter kesulitan"
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value)}
                >
                  <option value="">Kesulitan</option>
                  {DIFFICULTY_LABELS.map((diff) => (
                    <option key={diff} value={diff}>
                      {DIFFICULTY_LABELS_ID[diff]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="min-w-[140px]">
                <Select
                  aria-label="Filter sumber soal"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                >
                  <option value="">Semua Sumber</option>
                  {QUESTION_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {QUESTION_SOURCE_LABELS[src]}
                    </option>
                  ))}
                </Select>
              </div>

              {(searchInput || topicFilter || typeFilter || difficultyFilter || sourceFilter) && (
                <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </Button>
              )}
            </div>
          </section>

          {/* Bulk Selection Bar */}
          {selectedIds.size > 0 && activeBank && (
            <section
              aria-label="Aksi massal soal terpilih"
              className="border-hairline bg-brand-tint flex flex-col justify-between gap-3 rounded-lg border px-5 py-3 sm:flex-row sm:items-center"
            >
              <span className="text-brand-on-tint text-sm font-semibold tabular-nums">
                {selectedIds.size} soal terpilih dari {activeBank.title}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="bg-elevated">
                  Siap digunakan untuk Ujian &amp; Permainan
                </Badge>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Bersihkan Pilihan
                </Button>
              </div>
            </section>
          )}

          {/* Mobile Stacked Action Cards (<md) */}
          <div className="flex flex-col gap-3 md:hidden">
            {questionsQuery.isLoading ? (
              <div className="border-hairline bg-elevated text-text-secondary rounded-lg border p-6 text-center text-sm">
                Memuat daftar butir soal...
              </div>
            ) : questionsQuery.isError ? (
              <div className="border-hairline bg-elevated text-danger-fg rounded-lg border p-6 text-center text-sm">
                {questionsQuery.error instanceof ApiClientError
                  ? questionsQuery.error.message
                  : "Gagal memuat daftar soal."}
              </div>
            ) : questionRows.length === 0 ? (
              <div className="border-hairline bg-elevated text-text-secondary rounded-lg border p-6 text-center">
                <p className="text-text-primary text-sm font-semibold">
                  Belum ada butir soal pada tampilan ini
                </p>
                <p className="mt-1 text-xs">
                  Tambahkan soal secara manual, impor file Excel/Word (0 kuota AI), atau buat draf
                  soal dengan AI.
                </p>
              </div>
            ) : (
              <>
                <div className="border-hairline bg-elevated flex items-center justify-between gap-2 rounded-lg border px-3 py-1">
                  <label className="text-text-primary inline-flex min-h-11 cursor-pointer items-center gap-2.5 px-1 text-xs font-semibold">
                    <Checkbox
                      aria-label="Pilih semua soal di halaman ini"
                      checked={allVisibleSelected}
                      indeterminate={someVisibleSelected}
                      onChange={(e) => toggleSelectAll(e.target.checked)}
                    />
                    <span>Pilih Semua ({questionRows.length})</span>
                  </label>
                  <span className="text-text-secondary text-xs tabular-nums">
                    {rangeStart}–{rangeEnd} dari {totalQuestions}
                  </span>
                </div>

                {questionRows.map((question) => {
                  const isSelected = selectedIds.has(question.id);
                  const safeStem = stripHtmlToText(question.stem_html);
                  const structureHint = describeQuestionStructure(question);

                  return (
                    <article
                      key={question.id}
                      className={`border-hairline bg-elevated flex flex-col gap-3 rounded-lg border p-4 transition-colors duration-150 ${
                        isSelected ? "border-brand/60 bg-brand-tint/40" : ""
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <label className="hover:bg-subtle inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md">
                          <Checkbox
                            aria-label={`Pilih soal: ${safeStem.slice(0, 40)}`}
                            checked={isSelected}
                            onChange={(e) => toggleSelectRow(question.id, e.target.checked)}
                          />
                        </label>
                        <div className="min-w-0 flex-1 pt-1">
                          <p className="text-text-primary line-clamp-2 text-[14px] leading-5 font-medium">
                            {safeStem}
                          </p>
                          <p className="text-text-secondary mt-1 text-[11px]">{structureHint}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge variant="outline">
                          {QUESTION_TYPE_LABELS[question.question_type]}
                        </Badge>
                        <Badge variant={getDifficultyBadgeVariant(question.difficulty_label)}>
                          {DIFFICULTY_LABELS_ID[question.difficulty_label]}
                        </Badge>
                        <Badge variant="outline" className="tabular-nums">
                          Bobot {question.weight}
                        </Badge>
                        <Badge variant={getSourceBadgeVariant(question.source)}>
                          {question.source === "AI_DRAFT" && (
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{QUESTION_SOURCE_LABELS[question.source]}</span>
                        </Badge>
                        {question.media_signed_url && (
                          <span className="border-hairline bg-subtle text-text-secondary inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]">
                            <ImageIcon className="h-3 w-3" aria-hidden="true" />
                            <span>Gambar</span>
                          </span>
                        )}
                      </div>

                      <div className="border-hairline flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        <span className="text-text-secondary text-xs">
                          Topik: <strong className="text-text-primary">{question.topic_tag}</strong>
                          {activeBank ? ` · Fase ${activeBank.grade_phase}` : ""}
                        </span>

                        {canMutateBank ? (
                          <div className="flex w-full items-center gap-2 sm:w-auto">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Sunting soal: ${safeStem.slice(0, 30)}`}
                              onClick={() => setQuestionDialog({ mode: "edit", question })}
                              className="min-h-11 flex-1 gap-1.5 px-3 sm:flex-initial"
                            >
                              <Pencil className="text-text-secondary h-4 w-4" aria-hidden="true" />
                              <span>Sunting</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Hapus soal: ${safeStem.slice(0, 30)}`}
                              onClick={() => setDeleteQuestionTarget(question)}
                              className="text-danger-fg hover:bg-danger-bg min-h-11 flex-1 gap-1.5 px-3 sm:flex-initial"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              <span>Hapus</span>
                            </Button>
                          </div>
                        ) : (
                          <span className="text-text-secondary text-xs">Baca saja</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </>
            )}
          </div>

          {/* Dense Data Table (Desktop md+) + Shared Pagination Footer */}
          <div className="border-hairline bg-elevated overflow-hidden rounded-lg border">
            <div className="hidden w-full overflow-x-auto md:block">
              <Table className="rounded-none border-0">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pr-2 pl-5">
                      <Checkbox
                        aria-label="Pilih semua soal di halaman ini"
                        checked={allVisibleSelected}
                        indeterminate={someVisibleSelected}
                        onChange={(e) => toggleSelectAll(e.target.checked)}
                      />
                    </TableHead>
                    <TableHead>Cuplikan Soal &amp; Topik</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Kesulitan</TableHead>
                    <TableHead className="text-center">Bobot</TableHead>
                    <TableHead>Sumber</TableHead>
                    <TableHead className="pr-5 text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {questionsQuery.isLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-text-secondary py-10 text-center">
                        Memuat daftar butir soal...
                      </TableCell>
                    </TableRow>
                  ) : questionsQuery.isError ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-danger-fg py-8 text-center">
                        {questionsQuery.error instanceof ApiClientError
                          ? questionsQuery.error.message
                          : "Gagal memuat daftar soal."}
                      </TableCell>
                    </TableRow>
                  ) : questionRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-text-secondary py-10 text-center">
                        <div className="flex flex-col items-center gap-2">
                          <p className="text-text-primary text-sm font-semibold">
                            Belum ada butir soal pada tampilan ini
                          </p>
                          <p className="max-w-md text-xs">
                            Tambahkan soal secara manual, impor file Excel/Word (0 kuota AI), atau
                            buat draf soal dengan AI.
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    questionRows.map((question) => {
                      const isSelected = selectedIds.has(question.id);
                      const safeStem = stripHtmlToText(question.stem_html);
                      const structureHint = describeQuestionStructure(question);

                      return (
                        <TableRow
                          key={question.id}
                          aria-selected={isSelected}
                          className={isSelected ? "bg-brand-tint/60" : undefined}
                        >
                          <TableCell className="pr-2 pl-5 align-top">
                            <Checkbox
                              aria-label={`Pilih soal: ${safeStem.slice(0, 40)}`}
                              checked={isSelected}
                              onChange={(e) => toggleSelectRow(question.id, e.target.checked)}
                            />
                          </TableCell>

                          <TableCell className="max-w-md align-top">
                            <p className="text-text-primary line-clamp-2 text-[14px] leading-5 font-medium">
                              {safeStem}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-text-secondary">
                                Topik:{" "}
                                <strong className="text-text-primary">{question.topic_tag}</strong>
                                {activeBank ? ` · Fase ${activeBank.grade_phase}` : ""}
                              </span>
                              {question.media_signed_url && (
                                <span className="border-hairline bg-subtle text-text-secondary inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]">
                                  <ImageIcon className="h-3 w-3" aria-hidden="true" />
                                  <span>Gambar</span>
                                </span>
                              )}
                            </div>
                            <p className="text-text-secondary mt-0.5 text-[11px]">
                              {structureHint}
                            </p>
                          </TableCell>

                          <TableCell className="align-top whitespace-nowrap">
                            <Badge variant="outline">
                              {QUESTION_TYPE_LABELS[question.question_type]}
                            </Badge>
                          </TableCell>

                          <TableCell className="align-top whitespace-nowrap">
                            <Badge variant={getDifficultyBadgeVariant(question.difficulty_label)}>
                              {DIFFICULTY_LABELS_ID[question.difficulty_label]}
                            </Badge>
                          </TableCell>

                          <TableCell className="text-center align-top font-medium tabular-nums">
                            {question.weight}
                          </TableCell>

                          <TableCell className="align-top whitespace-nowrap">
                            <Badge variant={getSourceBadgeVariant(question.source)}>
                              {question.source === "AI_DRAFT" && (
                                <Sparkles className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{QUESTION_SOURCE_LABELS[question.source]}</span>
                            </Badge>
                          </TableCell>

                          <TableCell className="pr-5 text-right align-top whitespace-nowrap">
                            {canMutateBank ? (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Sunting soal: ${safeStem.slice(0, 30)}`}
                                  onClick={() => setQuestionDialog({ mode: "edit", question })}
                                >
                                  <Pencil
                                    className="text-text-secondary h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Hapus soal: ${safeStem.slice(0, 30)}`}
                                  onClick={() => setDeleteQuestionTarget(question)}
                                >
                                  <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                                </Button>
                              </div>
                            ) : (
                              <span className="text-text-secondary text-xs">Baca saja</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination Footer */}
            <footer className="border-hairline bg-elevated flex flex-col items-center justify-between gap-3 border-t px-5 py-3 sm:flex-row">
              <span className="text-text-secondary text-xs font-medium tabular-nums">
                {questionRows.length === 0
                  ? `Menampilkan 0 dari ${totalQuestions} soal`
                  : `Menampilkan ${rangeStart}–${rangeEnd} dari ${totalQuestions} soal`}
              </span>
              <div className="inline-flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pageIndex === 0}
                  onClick={handlePrevPage}
                  className="min-h-11 md:min-h-9"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Sebelumnya</span>
                </Button>
                <span className="border-hairline bg-subtle text-text-primary rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums">
                  Halaman {pageIndex + 1}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!pagination?.next_cursor}
                  onClick={handleNextPage}
                  className="min-h-11 md:min-h-9"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </footer>
          </div>
        </>
      )}

      {/* Create / Edit Question Bank Modal */}
      <Dialog
        open={Boolean(bankDialog)}
        onOpenChange={(open) => {
          if (!open) setBankDialog(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {bankDialog?.mode === "edit" ? "Sunting Bank Soal" : "Buat Bank Soal Baru"}
            </DialogTitle>
            <DialogDescription>
              Kelompokkan paket soal berdasarkan mata pelajaran, fase kurikulum, dan visibilitas
              internal sekolah.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={bankForm.handleSubmit((values) => saveBankMutation.mutate(values))}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bank-form-subject">Mata Pelajaran</Label>
                <Select
                  id="bank-form-subject"
                  {...bankForm.register("subject_id")}
                  aria-invalid={Boolean(bankForm.formState.errors.subject_id)}
                >
                  <option value="">Pilih Mata Pelajaran...</option>
                  {subjects.map((subj) => (
                    <option key={subj.id} value={subj.id}>
                      {subj.name} ({subj.code})
                    </option>
                  ))}
                </Select>
                {bankForm.formState.errors.subject_id && (
                  <p className="text-danger-fg text-xs">
                    {bankForm.formState.errors.subject_id.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bank-form-phase">Fase Kurikulum</Label>
                <Select id="bank-form-phase" {...bankForm.register("grade_phase")}>
                  {CURRICULUM_PHASES.map((phase) => (
                    <option key={phase} value={phase}>
                      {PHASE_LABELS[phase]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bank-form-title">Judul Paket Bank Soal</Label>
              <Input
                id="bank-form-title"
                placeholder="Mis. Bank Soal IPA Kelas VIII — Semester Ganjil"
                {...bankForm.register("title")}
                aria-invalid={Boolean(bankForm.formState.errors.title)}
              />
              {bankForm.formState.errors.title && (
                <p className="text-danger-fg text-xs">{bankForm.formState.errors.title.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bank-form-visibility">Visibilitas Sekolah</Label>
              <Select id="bank-form-visibility" {...bankForm.register("visibility")}>
                {VISIBILITY_SCOPES.map((scope) => (
                  <option key={scope} value={scope}>
                    {VISIBILITY_LABELS[scope]}
                  </option>
                ))}
              </Select>
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setBankDialog(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={saveBankMutation.isPending}>
                {saveBankMutation.isPending ? "Menyimpan..." : "Simpan Bank Soal"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Question Bank Confirmation Modal */}
      <Dialog
        open={Boolean(deleteBankTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteBankTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Bank Soal?</DialogTitle>
            <DialogDescription>
              Paket <strong>{deleteBankTarget?.title}</strong> beserta seluruh butir soal di
              dalamnya akan dihapus permanen. Ujian yang sudah dipublikasikan tidak terpengaruh
              karena menggunakan snapshot terpisah.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDeleteBankTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteBankMutation.isPending}
              onClick={() => {
                if (deleteBankTarget) deleteBankMutation.mutate(deleteBankTarget.id);
              }}
            >
              {deleteBankMutation.isPending ? "Menghapus..." : "Hapus Bank Soal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Single Question Confirmation Modal */}
      <Dialog
        open={Boolean(deleteQuestionTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteQuestionTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Butir Soal?</DialogTitle>
            <DialogDescription>
              Soal &ldquo;{stripHtmlToText(deleteQuestionTarget?.stem_html).slice(0, 90)}
              &rdquo; akan dihapus dari bank soal ini.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDeleteQuestionTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteQuestionMutation.isPending}
              onClick={() => {
                if (deleteQuestionTarget) deleteQuestionMutation.mutate(deleteQuestionTarget.id);
              }}
            >
              {deleteQuestionMutation.isPending ? "Menghapus..." : "Hapus Soal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 4-Type Manual Question Editor Modal */}
      {activeBank && (
        <QuestionEditorDialog
          open={Boolean(questionDialog)}
          onOpenChange={(open) => {
            if (!open) setQuestionDialog(null);
          }}
          bankId={activeBank.id}
          question={questionDialog?.mode === "edit" ? questionDialog.question : null}
          availableTopics={availableTopics}
        />
      )}

      {/* 3-Step Word/Excel Import Wizard (0 AI Quota) */}
      {activeBank && (
        <QuestionImportWizard
          open={importOpen}
          onOpenChange={setImportOpen}
          bankId={activeBank.id}
          bankTitle={activeBank.title}
        />
      )}

      {/* Guided AI Question Draft Generator */}
      {activeBank && (
        <AiQuestionGeneratorDialog
          open={aiDialogOpen}
          onOpenChange={setAiDialogOpen}
          bank={activeBank}
          onGenerated={handleAiGenerated}
        />
      )}
    </div>
  );
}
