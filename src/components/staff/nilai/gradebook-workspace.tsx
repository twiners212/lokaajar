"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Download,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  computeStudentWeightedGrade,
  generateCompetencyDescription,
  round2,
  type GradebookKktpStatus,
} from "@/modules/gradebook-erapor/calculator";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import { ExportGradebookDialog } from "./export-gradebook-dialog";
import { GradebookColumnDialog } from "./gradebook-column-dialog";
import { PullExamDialog } from "./pull-exam-dialog";
import {
  formatScoreId,
  GRADEBOOK_CATEGORY_LABELS,
  type AcademicYearOption,
  type ClassroomOption,
  type GradebookColumnItem,
  type GradebookGridResponse,
  type GradebookGridStudentRow,
  type SubjectOption,
} from "./types";

interface ClassroomListResponse {
  classrooms: ClassroomOption[];
}

interface SubjectListResponse {
  subjects: SubjectOption[];
}

function makeCellKey(studentId: string, columnId: string): string {
  return `${studentId}:${columnId}`;
}

function parseCellDraftValue(raw: string): { valid: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { valid: true, value: null };
  }
  const normalized = trimmed.replace(",", ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return { valid: false, value: null };
  }
  return { valid: true, value: round2(parsed) };
}

function KktpStatusBadge({ status }: { status: GradebookKktpStatus }) {
  if (status === "TUNTAS") {
    return (
      <Badge variant="success" className="gap-1">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Tuntas</span>
      </Badge>
    );
  }
  if (status === "REMEDIAL") {
    return (
      <Badge variant="danger" className="gap-1">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Remedial</span>
      </Badge>
    );
  }
  return (
    <Badge variant="warning" className="gap-1">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Belum Lengkap</span>
    </Badge>
  );
}

/**
 * SCR-10 Buku Nilai & e-Rapor workspace (`FR-015`).
 * Refactored from `buku_nilai_e_rapor_lokaajar/code.html` into modular React + shadcn/ui + RHF + Zod.
 */
export function GradebookWorkspace() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const activeRole = context.user.active_role;
  const canAccessGradebook = activeRole === "TEACHER" || activeRole === "SCHOOL_ADMIN";

  // Scope selectors
  const [selectedAcademicYearId, setSelectedAcademicYearId] = React.useState<string>(
    context.academic_year?.id ?? ""
  );
  const [selectedSemester, setSelectedSemester] = React.useState<1 | 2>(
    context.academic_year?.active_semester ?? 1
  );
  const [selectedClassroomId, setSelectedClassroomId] = React.useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = React.useState<string>("");

  // Inline cell drafts (`${studentId}:${columnId}` -> string input)
  const [draftCells, setDraftCells] = React.useState<Record<string, string>>({});
  const [actionBanner, setActionBanner] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Dialogs
  const [columnDialogOpen, setColumnDialogOpen] = React.useState(false);
  const [editingColumn, setEditingColumn] = React.useState<GradebookColumnItem | null>(null);
  const [deletingColumn, setDeletingColumn] = React.useState<GradebookColumnItem | null>(null);
  const [pullExamOpen, setPullExamOpen] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);

  const classroomsQuery = useQuery({
    queryKey: ["classrooms", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListResponse>("/api/v1/classrooms"),
    enabled: canAccessGradebook,
  });

  const subjectsQuery = useQuery({
    queryKey: ["subjects", context.tenant.id],
    queryFn: () => fetchApiJson<SubjectListResponse>("/api/v1/subjects"),
    enabled: canAccessGradebook,
  });

  const allClassrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data]
  );
  const allSubjects = React.useMemo(() => subjectsQuery.data?.subjects ?? [], [subjectsQuery.data]);

  const academicYearOptions = React.useMemo<AcademicYearOption[]>(() => {
    const map = new Map<string, AcademicYearOption>();
    if (context.academic_year) {
      map.set(context.academic_year.id, {
        id: context.academic_year.id,
        label: context.academic_year.label,
        is_current: context.academic_year.is_current,
      });
    }
    for (const c of allClassrooms) {
      if (!map.has(c.academic_year_id)) {
        map.set(c.academic_year_id, {
          id: c.academic_year_id,
          label: c.academic_year_label,
          is_current: c.is_current_year,
        });
      }
    }
    return Array.from(map.values());
  }, [context.academic_year, allClassrooms]);

  const filteredClassrooms = React.useMemo(() => {
    if (!selectedAcademicYearId) return allClassrooms;
    const matching = allClassrooms.filter((c) => c.academic_year_id === selectedAcademicYearId);
    return matching.length > 0 ? matching : allClassrooms;
  }, [allClassrooms, selectedAcademicYearId]);

  React.useEffect(() => {
    if (!selectedAcademicYearId && academicYearOptions[0]) {
      setSelectedAcademicYearId(academicYearOptions[0].id);
    }
  }, [selectedAcademicYearId, academicYearOptions]);

  React.useEffect(() => {
    if (
      filteredClassrooms.length > 0 &&
      !filteredClassrooms.some((c) => c.id === selectedClassroomId)
    ) {
      setSelectedClassroomId(filteredClassrooms[0]!.id);
    }
  }, [filteredClassrooms, selectedClassroomId]);

  React.useEffect(() => {
    if (allSubjects.length > 0 && !allSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(allSubjects[0]!.id);
    }
  }, [allSubjects, selectedSubjectId]);

  const gradebookQuery = useQuery({
    queryKey: [
      "gradebook-grid",
      context.tenant.id,
      selectedClassroomId,
      selectedSubjectId,
      selectedAcademicYearId,
      selectedSemester,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        classroom_id: selectedClassroomId,
        subject_id: selectedSubjectId,
        semester: String(selectedSemester),
      });
      if (selectedAcademicYearId) {
        params.set("academic_year_id", selectedAcademicYearId);
      }
      return fetchApiJson<GradebookGridResponse>(`/api/v1/gradebook?${params.toString()}`);
    },
    enabled: canAccessGradebook && Boolean(selectedClassroomId && selectedSubjectId),
  });

  const grid = gradebookQuery.data;

  // Reset unsaved drafts whenever scope changes
  React.useEffect(() => {
    setDraftCells({});
  }, [selectedClassroomId, selectedSubjectId, selectedAcademicYearId, selectedSemester]);

  const dirtySummary = React.useMemo(() => {
    if (!grid) {
      return {
        entries: [] as Array<{ column_id: string; student_id: string; score: number | null }>,
        invalidKeys: new Set<string>(),
      };
    }

    const entries: Array<{ column_id: string; student_id: string; score: number | null }> = [];
    const invalidKeys = new Set<string>();

    for (const stu of grid.students) {
      for (const col of grid.columns) {
        const key = makeCellKey(stu.student_id, col.id);
        if (!(key in draftCells)) continue;

        const parsed = parseCellDraftValue(draftCells[key] ?? "");
        if (!parsed.valid) {
          invalidKeys.add(key);
          continue;
        }

        const serverScore = stu.entries_by_column_id[col.id]?.score ?? null;
        if (parsed.value !== serverScore) {
          entries.push({
            column_id: col.id,
            student_id: stu.student_id,
            score: parsed.value,
          });
        }
      }
    }

    return { entries, invalidKeys };
  }, [grid, draftCells]);

  // Live computed student rows merging draft cell edits deterministically
  const liveGridView = React.useMemo(() => {
    if (!grid) return null;

    const weightedColumns = grid.columns.map((c) => ({ id: c.id, weight: c.weight }));
    const columnScoreSums = new Map<string, number[]>();

    let tuntasCount = 0;
    let remedialCount = 0;
    let incompleteCount = 0;
    const weightedAverages: number[] = [];

    const rows: GradebookGridStudentRow[] = grid.students.map((stu) => {
      const scoresByCol = new Map<string, number | null>();
      let rowHasDraft = false;

      for (const col of grid.columns) {
        const key = makeCellKey(stu.student_id, col.id);
        let numericScore = stu.entries_by_column_id[col.id]?.score ?? null;

        if (key in draftCells) {
          const parsed = parseCellDraftValue(draftCells[key] ?? "");
          if (parsed.valid) {
            if (parsed.value !== numericScore) {
              rowHasDraft = true;
            }
            numericScore = parsed.value;
          }
        }

        scoresByCol.set(col.id, numericScore);
        if (numericScore !== null) {
          const arr = columnScoreSums.get(col.id) ?? [];
          arr.push(numericScore);
          columnScoreSums.set(col.id, arr);
        }
      }

      if (!rowHasDraft) {
        if (stu.kktp_status === "TUNTAS") tuntasCount += 1;
        else if (stu.kktp_status === "REMEDIAL") remedialCount += 1;
        else incompleteCount += 1;

        if (stu.weighted_average !== null) {
          weightedAverages.push(stu.weighted_average);
        }
        return stu;
      }

      const computed = computeStudentWeightedGrade({
        columns: weightedColumns,
        scoresByColumnId: scoresByCol,
        kktpThreshold: grid.kktp_threshold,
      });

      if (computed.kktp_status === "TUNTAS") tuntasCount += 1;
      else if (computed.kktp_status === "REMEDIAL") remedialCount += 1;
      else incompleteCount += 1;

      if (computed.weighted_average !== null) {
        weightedAverages.push(computed.weighted_average);
      }

      const competencyDescription = generateCompetencyDescription({
        subjectName: grid.subject.name,
        finalScore: computed.weighted_average,
        kktpThreshold: grid.kktp_threshold,
        kktpStatus: computed.kktp_status,
      });

      return {
        ...stu,
        weighted_average: computed.weighted_average,
        kktp_status: computed.kktp_status,
        competency_description: competencyDescription,
      };
    });

    const columnAverages: Record<string, number | null> = {};
    for (const col of grid.columns) {
      const vals = columnScoreSums.get(col.id) ?? [];
      columnAverages[col.id] =
        vals.length > 0 ? round2(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    }

    const classAverage =
      weightedAverages.length > 0
        ? round2(weightedAverages.reduce((a, b) => a + b, 0) / weightedAverages.length)
        : null;
    const completedCount = tuntasCount + remedialCount;
    const passRatePct = completedCount > 0 ? round2((tuntasCount / completedCount) * 100) : null;

    return {
      rows,
      columnAverages,
      summary: {
        total_students: rows.length,
        tuntas_count: tuntasCount,
        remedial_count: remedialCount,
        incomplete_count: incompleteCount,
        class_average: classAverage,
        pass_rate_pct: passRatePct,
      },
    };
  }, [grid, draftCells]);

  const batchSaveMutation = useMutation({
    mutationFn: async (
      entries: Array<{ column_id: string; student_id: string; score: number | null }>
    ) => {
      return fetchApiJson<{ updated_count: number }>("/api/v1/gradebook/entries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries }),
      });
    },
    onSuccess: async (res) => {
      setDraftCells({});
      setActionBanner({
        type: "success",
        message: `${res.updated_count} perubahan nilai berhasil disimpan.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        message: err instanceof ApiClientError ? err.message : "Gagal menyimpan perubahan nilai.",
      });
    },
  });

  const deleteColumnMutation = useMutation({
    mutationFn: async (colId: string) => {
      return fetchApiJson<{ deleted_column_id: string }>(`/api/v1/gradebook/columns/${colId}`, {
        method: "DELETE",
      });
    },
    onSuccess: async () => {
      const title = deletingColumn?.title ?? "Kolom";
      setDeletingColumn(null);
      setDraftCells({});
      setActionBanner({
        type: "success",
        message: `Kolom "${title}" berhasil dihapus.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        message: err instanceof ApiClientError ? err.message : "Gagal menghapus kolom penilaian.",
      });
    },
  });

  if (!canAccessGradebook) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <ShieldAlert className="text-warning-fg h-5 w-5" aria-hidden="true" />
            <span>Akses Buku Nilai Terbatas untuk Guru &amp; Admin Sekolah</span>
          </div>
          <p className="text-text-secondary text-sm">
            Anda sedang masuk dengan peran Pengawas. Ganti peran aktif ke Guru atau Admin Sekolah di
            bilah atas untuk mengelola Buku Nilai &amp; e-Rapor.
          </p>
          <Link href="/ujian/pts-pas">
            <Button variant="secondary">Ke Orkestrasi PTS/PAS Sekolah</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const hasSetupData = allClassrooms.length > 0 && allSubjects.length > 0;
  const dirtyCount = dirtySummary.entries.length;
  const hasInvalidDraft = dirtySummary.invalidKeys.size > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Buku Nilai &amp; e-Rapor
          </h1>
          <p className="text-text-secondary text-[13px]">
            Kelola nilai harian, tugas, sumatif, dan PAS, tarik skor ujian online, serta ekspor
            format e-Rapor Kemendikdasmen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/nilai/presensi">
            <Button variant="secondary" size="sm" className="min-h-11 sm:min-h-9">
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />
              <span>Buka Presensi Kelas</span>
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="sm"
            disabled={!grid}
            onClick={() => setPullExamOpen(true)}
            className="min-h-11 sm:min-h-9"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Ambil dari Ujian Online</span>
          </Button>
          <Button
            size="sm"
            disabled={!grid || grid.students.length === 0}
            onClick={() => setExportOpen(true)}
            className="min-h-11 sm:min-h-9"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Ekspor Excel (e-Rapor)</span>
          </Button>
        </div>
      </div>

      {/* Scope Toolbar */}
      <section
        aria-label="Filter dan aksi buku nilai"
        className="border-hairline bg-elevated flex flex-col justify-between gap-3 rounded-lg border p-3.5 xl:flex-row xl:items-center"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="border-hairline bg-subtle/60 flex items-center gap-2 rounded-md border px-3 py-1.5">
            <label htmlFor="nilai-filter-kelas" className="text-text-secondary text-xs font-medium">
              Kelas:
            </label>
            <select
              id="nilai-filter-kelas"
              value={selectedClassroomId}
              onChange={(e) => setSelectedClassroomId(e.target.value)}
              disabled={filteredClassrooms.length === 0}
              className="text-text-primary border-0 bg-transparent p-0 pr-4 text-[13px] font-semibold focus:ring-0 focus:outline-none"
            >
              {filteredClassrooms.length === 0 ? (
                <option value="">Belum ada kelas</option>
              ) : (
                filteredClassrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="border-hairline bg-subtle/60 flex items-center gap-2 rounded-md border px-3 py-1.5">
            <label htmlFor="nilai-filter-mapel" className="text-text-secondary text-xs font-medium">
              Mapel:
            </label>
            <select
              id="nilai-filter-mapel"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              disabled={allSubjects.length === 0}
              className="text-text-primary border-0 bg-transparent p-0 pr-4 text-[13px] font-semibold focus:ring-0 focus:outline-none"
            >
              {allSubjects.length === 0 ? (
                <option value="">Belum ada mapel</option>
              ) : (
                allSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="border-hairline bg-subtle/60 flex items-center gap-2 rounded-md border px-3 py-1.5">
            <label htmlFor="nilai-filter-ta" className="text-text-secondary text-xs font-medium">
              TA:
            </label>
            <select
              id="nilai-filter-ta"
              value={selectedAcademicYearId}
              onChange={(e) => setSelectedAcademicYearId(e.target.value)}
              disabled={academicYearOptions.length === 0}
              className="text-text-primary border-0 bg-transparent p-0 pr-4 text-[13px] font-semibold tabular-nums focus:ring-0 focus:outline-none"
            >
              {academicYearOptions.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.label}
                </option>
              ))}
            </select>
          </div>

          <div className="border-hairline bg-subtle/60 flex items-center gap-2 rounded-md border px-3 py-1.5">
            <label
              htmlFor="nilai-filter-semester"
              className="text-text-secondary text-xs font-medium"
            >
              Semester:
            </label>
            <select
              id="nilai-filter-semester"
              value={String(selectedSemester)}
              onChange={(e) => setSelectedSemester(Number(e.target.value) === 2 ? 2 : 1)}
              className="text-text-primary border-0 bg-transparent p-0 pr-4 text-[13px] font-semibold tabular-nums focus:ring-0 focus:outline-none"
            >
              <option value="1">1 (Ganjil)</option>
              <option value="2">2 (Genap)</option>
            </select>
          </div>

          {grid && (
            <Badge variant="brand" className="px-2.5 py-1 text-xs font-semibold tabular-nums">
              KKTP: {grid.kktp_threshold}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!grid}
            onClick={() => {
              setEditingColumn(null);
              setColumnDialogOpen(true);
            }}
            className="min-h-11 sm:min-h-9"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tambah Kolom</span>
          </Button>

          {(dirtyCount > 0 || hasInvalidDraft) && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDraftCells({})}
                disabled={batchSaveMutation.isPending}
                className="min-h-11 sm:min-h-9"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Batal</span>
              </Button>
              <Button
                size="sm"
                disabled={dirtyCount === 0 || hasInvalidDraft || batchSaveMutation.isPending}
                onClick={() => batchSaveMutation.mutate(dirtySummary.entries)}
                className="min-h-11 tabular-nums sm:min-h-9"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {batchSaveMutation.isPending
                    ? "Menyimpan..."
                    : `Simpan Perubahan (${dirtyCount})`}
                </span>
              </Button>
            </>
          )}
        </div>
      </section>

      {actionBanner && (
        <div
          role={actionBanner.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-md border px-4 py-2.5 text-xs font-medium ${
            actionBanner.type === "error"
              ? "border-danger/40 bg-danger-bg text-danger-fg"
              : "border-success/40 bg-success-bg text-success-fg"
          }`}
        >
          <div className="flex items-center gap-2">
            {actionBanner.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{actionBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="underline opacity-80 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {hasInvalidDraft && (
        <div
          role="alert"
          className="border-danger/40 bg-danger-bg text-danger-fg flex items-center gap-2 rounded-md border px-4 py-2.5 text-xs font-medium"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Terdapat nilai di luar rentang 0–100. Perbaiki sel yang disorot merah sebelum menyimpan.
          </span>
        </div>
      )}

      {/* Main Content States */}
      {!hasSetupData && !classroomsQuery.isLoading && !subjectsQuery.isLoading ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <p className="text-text-primary text-sm font-semibold">
              Data Kelas atau Mata Pelajaran Belum Tersedia
            </p>
            <p className="text-text-secondary text-xs leading-relaxed">
              Tambahkan minimal satu rombongan belajar, siswa, dan mata pelajaran di Pengaturan
              Sekolah terlebih dahulu untuk mulai mengisi Buku Nilai.
            </p>
            {activeRole === "SCHOOL_ADMIN" && (
              <Link href="/pengaturan?tab=kelas-siswa">
                <Button size="sm" variant="secondary">
                  Buka Pengaturan Kelas &amp; Siswa
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      ) : gradebookQuery.isLoading ? (
        <Card>
          <CardContent className="text-text-secondary p-8 text-center text-sm">
            Memuat grid Buku Nilai...
          </CardContent>
        </Card>
      ) : gradebookQuery.error ? (
        <Card>
          <CardContent className="text-danger-fg p-6 text-sm" role="alert">
            {gradebookQuery.error instanceof ApiClientError
              ? gradebookQuery.error.message
              : "Gagal memuat data Buku Nilai."}
          </CardContent>
        </Card>
      ) : grid && liveGridView ? (
        <section
          aria-label="Tabel buku nilai siswa"
          className="border-hairline bg-elevated overflow-hidden rounded-lg border"
        >
          <div className="border-hairline bg-subtle/50 text-text-secondary flex items-center justify-between gap-2 border-b px-4 py-2 text-xs md:hidden">
            <span>Geser grid nilai ke kanan untuk mengisi &amp; meninjau kolom nilai.</span>
            <span aria-hidden="true" className="text-brand font-semibold whitespace-nowrap">
              Geser →
            </span>
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-hairline bg-subtle divide-hairline divide-x border-b">
                  <th
                    scope="col"
                    className="text-text-primary w-12 px-3 py-3 text-center text-xs font-semibold"
                  >
                    No
                  </th>
                  <th
                    scope="col"
                    className="border-hairline bg-subtle text-text-primary sticky left-0 z-10 min-w-44 border-r px-4 py-3 text-xs font-semibold sm:min-w-52"
                  >
                    NIS &amp; Nama Siswa
                  </th>

                  {grid.columns.map((col) => {
                    const isSynced = Boolean(col.source_exam_session_id);
                    return (
                      <th
                        key={col.id}
                        scope="col"
                        className={`min-w-36 px-3 py-2.5 text-right align-top text-xs font-semibold whitespace-nowrap tabular-nums ${
                          isSynced ? "bg-brand-tint text-brand-on-tint" : "text-text-primary"
                        }`}
                      >
                        <div className="flex flex-col items-end gap-1">
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="border-hairline bg-elevated text-text-secondary rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase">
                              {GRADEBOOK_CATEGORY_LABELS[col.category]}
                            </span>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Edit kolom ${col.title}`}
                                onClick={() => {
                                  setEditingColumn(col);
                                  setColumnDialogOpen(true);
                                }}
                                className="text-text-secondary hover:bg-elevated hover:text-text-primary inline-flex min-h-11 min-w-11 items-center justify-center rounded transition-colors md:min-h-8 md:min-w-8"
                              >
                                <Pencil className="h-3.5 w-3.5 md:h-3 md:w-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Hapus kolom ${col.title}`}
                                onClick={() => setDeletingColumn(col)}
                                className="text-text-secondary hover:bg-danger-bg hover:text-danger-fg inline-flex min-h-11 min-w-11 items-center justify-center rounded transition-colors md:min-h-8 md:min-w-8"
                              >
                                <Trash2 className="h-3.5 w-3.5 md:h-3 md:w-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="truncate" title={col.title}>
                              {col.title}
                            </span>
                            <span className="text-text-secondary font-normal">({col.weight})</span>
                          </div>

                          {isSynced && (
                            <span className="border-hairline bg-elevated text-brand inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium">
                              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Tersinkron</span>
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}

                  <th
                    scope="col"
                    className="text-text-primary min-w-28 px-3 py-3 text-right text-xs font-semibold whitespace-nowrap tabular-nums"
                  >
                    Nilai Akhir
                  </th>
                  <th
                    scope="col"
                    className="text-text-primary min-w-32 px-3 py-3 text-center text-xs font-semibold whitespace-nowrap"
                  >
                    Status KKTP
                  </th>
                  <th
                    scope="col"
                    className="text-text-primary min-w-24 px-3 py-3 text-right text-xs font-semibold whitespace-nowrap tabular-nums"
                  >
                    Presensi
                  </th>
                  <th
                    scope="col"
                    className="text-text-primary min-w-72 px-4 py-3 text-xs font-semibold"
                  >
                    Deskripsi Capaian (Otomatis e-Rapor)
                  </th>
                </tr>
              </thead>

              <tbody className="divide-hairline divide-y">
                {liveGridView.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={grid.columns.length + 6}
                      className="text-text-secondary px-4 py-8 text-center text-sm"
                    >
                      Belum ada siswa aktif terdaftar di kelas {grid.classroom.name}.
                    </td>
                  </tr>
                ) : (
                  liveGridView.rows.map((stu, idx) => (
                    <tr
                      key={stu.student_id}
                      className="divide-hairline hover:bg-subtle/40 divide-x transition-colors"
                    >
                      <td className="text-text-secondary px-3 py-2.5 text-center text-xs font-medium tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border-hairline bg-elevated sticky left-0 z-10 border-r px-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-text-primary text-sm font-semibold">
                            {stu.full_name}
                          </span>
                          {stu.student_number && (
                            <span className="text-text-secondary text-xs tabular-nums">
                              · {stu.student_number}
                            </span>
                          )}
                        </div>
                      </td>

                      {grid.columns.map((col) => {
                        const key = makeCellKey(stu.student_id, col.id);
                        const serverScore = stu.entries_by_column_id[col.id]?.score ?? null;
                        const isOverridden = key in draftCells;
                        const displayVal = isOverridden
                          ? draftCells[key]!
                          : serverScore !== null
                            ? String(serverScore)
                            : "";
                        const isInvalid = dirtySummary.invalidKeys.has(key);
                        const parsedDraft = isOverridden ? parseCellDraftValue(displayVal) : null;
                        const isDirty =
                          isOverridden &&
                          parsedDraft?.valid === true &&
                          parsedDraft.value !== serverScore;
                        const isSynced = Boolean(col.source_exam_session_id);

                        return (
                          <td
                            key={col.id}
                            className={`p-0 ${
                              isInvalid
                                ? "bg-danger-bg"
                                : isDirty
                                  ? "bg-warning-bg/50"
                                  : isSynced
                                    ? "bg-brand-tint/35"
                                    : ""
                            }`}
                          >
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.01"
                              placeholder="—"
                              aria-label={`Nilai ${col.title} ${stu.full_name}`}
                              value={displayVal}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftCells((prev) => ({ ...prev, [key]: val }));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Escape" && isOverridden) {
                                  setDraftCells((prev) => {
                                    const next = { ...prev };
                                    delete next[key];
                                    return next;
                                  });
                                }
                              }}
                              className={`focus:ring-brand h-10 w-full border-0 bg-transparent px-3 text-right text-sm tabular-nums focus:ring-2 focus:outline-none focus:ring-inset ${
                                isInvalid
                                  ? "text-danger-fg font-semibold"
                                  : isSynced
                                    ? "text-brand font-medium"
                                    : "text-text-primary"
                              }`}
                            />
                          </td>
                        );
                      })}

                      <td
                        className={`px-3 py-2.5 text-right text-sm font-semibold whitespace-nowrap tabular-nums ${
                          stu.kktp_status === "REMEDIAL" ? "text-danger-fg" : "text-text-primary"
                        }`}
                      >
                        {formatScoreId(stu.weighted_average)}
                      </td>

                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <KktpStatusBadge status={stu.kktp_status} />
                      </td>

                      <td className="text-text-secondary px-3 py-2.5 text-right text-xs whitespace-nowrap tabular-nums">
                        {stu.attendance_summary.attendance_pct !== null
                          ? `${formatScoreId(stu.attendance_summary.attendance_pct)}%`
                          : "—"}
                      </td>

                      <td className="text-text-secondary px-4 py-2.5 text-xs leading-relaxed">
                        {stu.competency_description}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot>
                <tr className="border-hairline bg-subtle divide-hairline divide-x border-t">
                  <td className="px-3 py-3" />
                  <td className="border-hairline bg-subtle text-text-primary sticky left-0 z-10 border-r px-4 py-3 text-xs font-semibold">
                    Rata-Rata Kelas
                  </td>
                  {grid.columns.map((col) => (
                    <td
                      key={col.id}
                      className={`px-3 py-3 text-right text-xs font-semibold tabular-nums ${
                        col.source_exam_session_id
                          ? "bg-brand-tint text-brand-on-tint"
                          : "text-text-primary"
                      }`}
                    >
                      {formatScoreId(liveGridView.columnAverages[col.id])}
                    </td>
                  ))}
                  <td className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                    {formatScoreId(liveGridView.summary.class_average)}
                  </td>
                  <td className="text-text-secondary px-3 py-3 text-center text-xs font-medium tabular-nums">
                    {liveGridView.summary.tuntas_count}/{liveGridView.summary.total_students} Tuntas
                  </td>
                  <td className="px-3 py-3" />
                  <td className="text-text-secondary px-4 py-3 text-xs tabular-nums">
                    {liveGridView.summary.pass_rate_pct !== null
                      ? `Ketuntasan ${formatScoreId(liveGridView.summary.pass_rate_pct)}%`
                      : "Tambahkan kolom & isi nilai untuk melihat ringkasan ketuntasan"}
                    {grid.columns.length === 0 && (
                      <span className="ml-2">
                        · Klik &ldquo;+ Tambah Kolom&rdquo; atau &ldquo;Ambil dari Ujian
                        Online&rdquo;
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ) : null}

      {/* Dialogs */}
      {grid && (
        <>
          <GradebookColumnDialog
            open={columnDialogOpen}
            onOpenChange={setColumnDialogOpen}
            classroomId={grid.classroom.id}
            subjectId={grid.subject.id}
            academicYearId={grid.academic_year.id}
            semester={grid.semester}
            editingColumn={editingColumn}
            onSaved={(msg) => setActionBanner({ type: "success", message: msg })}
          />

          <PullExamDialog
            open={pullExamOpen}
            onOpenChange={setPullExamOpen}
            classroomId={grid.classroom.id}
            subjectId={grid.subject.id}
            academicYearId={grid.academic_year.id}
            semester={grid.semester}
            columns={grid.columns}
            onPulled={(msg) => {
              setDraftCells({});
              setActionBanner({ type: "success", message: msg });
            }}
          />

          <ExportGradebookDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            classroomId={grid.classroom.id}
            classroomName={grid.classroom.name}
            subjectId={grid.subject.id}
            subjectName={grid.subject.name}
            academicYearId={grid.academic_year.id}
            academicYearLabel={grid.academic_year.label}
            semester={grid.semester}
            students={liveGridView?.rows ?? grid.students}
          />
        </>
      )}

      {/* Delete Column Confirmation */}
      <Dialog
        open={Boolean(deletingColumn)}
        onOpenChange={(open) => {
          if (!open) setDeletingColumn(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Kolom Penilaian?</DialogTitle>
            <DialogDescription>
              Kolom <strong>{deletingColumn?.title}</strong> beserta seluruh nilai siswa di kolom
              tersebut akan dihapus permanen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setDeletingColumn(null)}
              disabled={deleteColumnMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={deleteColumnMutation.isPending}
              onClick={() => {
                if (deletingColumn) {
                  deleteColumnMutation.mutate(deletingColumn.id);
                }
              }}
            >
              {deleteColumnMutation.isPending ? "Menghapus..." : "Ya, Hapus Kolom"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
