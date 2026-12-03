"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarCheck,
  CheckCheck,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AttendanceStatus } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import {
  ATTENDANCE_STATUS_OPTIONS,
  formatDateId,
  formatScoreId,
  getTodayLocalDateIso,
  type AttendanceListResponse,
  type AttendanceSessionItem,
  type ClassroomOption,
  type SubjectOption,
  type UpdateAttendanceResponse,
  type UpsertAttendanceResponse,
} from "./types";

interface ClassroomListResponse {
  classrooms: ClassroomOption[];
}

interface SubjectListResponse {
  subjects: SubjectOption[];
}

interface StudentDraftAttendance {
  status: AttendanceStatus;
  note: string;
}

function getStatusPillClass(status: AttendanceStatus, active: boolean): string {
  if (!active) {
    return "border-hairline bg-elevated text-text-secondary hover:bg-subtle hover:text-text-primary";
  }
  if (status === "HADIR") {
    return "border-success bg-success-bg text-success-fg font-semibold";
  }
  if (status === "SAKIT") {
    return "border-info bg-info-bg text-info-fg font-semibold";
  }
  if (status === "IZIN") {
    return "border-warning bg-warning-bg text-warning-fg font-semibold";
  }
  return "border-danger bg-danger-bg text-danger-fg font-semibold";
}

/**
 * Presensi Kelas workspace (`/nilai/presensi`, `FR-015`).
 * Supports quick H/S/I/A toggles, "Tandai Semua Hadir", session history, and semester attendance %.
 */
export function PresensiWorkspace() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const activeRole = context.user.active_role;
  const canAccessAttendance = activeRole === "TEACHER" || activeRole === "SCHOOL_ADMIN";

  const [selectedClassroomId, setSelectedClassroomId] = React.useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = React.useState<string>("");
  const [sessionDate, setSessionDate] = React.useState<string>(() => getTodayLocalDateIso());
  const [topicNote, setTopicNote] = React.useState<string>("");
  const [editingSessionId, setEditingSessionId] = React.useState<string | null>(null);
  const [draftByStudent, setDraftByStudent] = React.useState<
    Record<string, StudentDraftAttendance>
  >({});
  const [deletingSession, setDeletingSession] = React.useState<AttendanceSessionItem | null>(null);
  const [actionBanner, setActionBanner] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const classroomsQuery = useQuery({
    queryKey: ["classrooms", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListResponse>("/api/v1/classrooms"),
    enabled: canAccessAttendance,
  });

  const subjectsQuery = useQuery({
    queryKey: ["subjects", context.tenant.id],
    queryFn: () => fetchApiJson<SubjectListResponse>("/api/v1/subjects"),
    enabled: canAccessAttendance,
  });

  const allClassrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data]
  );
  const allSubjects = React.useMemo(() => subjectsQuery.data?.subjects ?? [], [subjectsQuery.data]);

  React.useEffect(() => {
    if (allClassrooms.length > 0 && !allClassrooms.some((c) => c.id === selectedClassroomId)) {
      setSelectedClassroomId(allClassrooms[0]!.id);
    }
  }, [allClassrooms, selectedClassroomId]);

  const attendanceQuery = useQuery({
    queryKey: ["attendance-list", context.tenant.id, selectedClassroomId, selectedSubjectId],
    queryFn: () => {
      const params = new URLSearchParams({ classroom_id: selectedClassroomId });
      if (selectedSubjectId) {
        params.set("subject_id", selectedSubjectId);
      }
      return fetchApiJson<AttendanceListResponse>(`/api/v1/attendance?${params.toString()}`);
    },
    enabled: canAccessAttendance && Boolean(selectedClassroomId),
  });

  const attendanceData = attendanceQuery.data;
  const studentSummaries = React.useMemo(
    () => attendanceData?.student_summaries ?? [],
    [attendanceData]
  );
  const sessions = React.useMemo(() => attendanceData?.sessions ?? [], [attendanceData]);

  // Synchronize draft records when classroom/subject/date/sessions load or when switching to a session
  const hydrateDraftFromSession = React.useCallback(
    (session: AttendanceSessionItem | null) => {
      const recordMap = new Map(session?.records.map((r) => [r.student_id, r]) ?? []);
      const next: Record<string, StudentDraftAttendance> = {};
      for (const stu of studentSummaries) {
        const rec = recordMap.get(stu.student_id);
        next[stu.student_id] = {
          status: rec?.status ?? "HADIR",
          note: rec?.note ?? "",
        };
      }
      setDraftByStudent(next);
    },
    [studentSummaries]
  );

  React.useEffect(() => {
    if (!attendanceData) return;

    if (editingSessionId) {
      const target = sessions.find((s) => s.id === editingSessionId) ?? null;
      if (target) {
        hydrateDraftFromSession(target);
        return;
      }
      setEditingSessionId(null);
    }

    const matchingByDate =
      sessions.find(
        (s) =>
          s.session_date === sessionDate &&
          (selectedSubjectId ? s.subject_id === selectedSubjectId : s.subject_id === null)
      ) ?? null;

    if (matchingByDate) {
      setTopicNote(matchingByDate.topic_note ?? "");
    } else {
      setTopicNote("");
    }
    hydrateDraftFromSession(matchingByDate);
  }, [
    attendanceData,
    sessions,
    sessionDate,
    selectedSubjectId,
    editingSessionId,
    hydrateDraftFromSession,
  ]);

  const draftCounts = React.useMemo(() => {
    let hadir = 0;
    let sakit = 0;
    let izin = 0;
    let alpa = 0;

    for (const stu of studentSummaries) {
      const status = draftByStudent[stu.student_id]?.status ?? "HADIR";
      if (status === "HADIR") hadir += 1;
      else if (status === "SAKIT") sakit += 1;
      else if (status === "IZIN") izin += 1;
      else if (status === "ALPA") alpa += 1;
    }

    return { hadir, sakit, izin, alpa, total: studentSummaries.length };
  }, [studentSummaries, draftByStudent]);

  const handleMarkAllPresent = () => {
    setDraftByStudent((prev) => {
      const next: Record<string, StudentDraftAttendance> = {};
      for (const stu of studentSummaries) {
        next[stu.student_id] = {
          status: "HADIR",
          note: prev[stu.student_id]?.note ?? "",
        };
      }
      return next;
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedClassroomId || studentSummaries.length === 0) {
        throw new Error("Tidak ada siswa untuk disimpan.");
      }

      const records = studentSummaries.map((stu) => {
        const draft = draftByStudent[stu.student_id];
        return {
          student_id: stu.student_id,
          status: draft?.status ?? "HADIR",
          note: draft?.note.trim() ? draft.note.trim() : null,
        };
      });

      if (editingSessionId) {
        const res = await fetchApiJson<UpdateAttendanceResponse>(
          `/api/v1/attendance/sessions/${editingSessionId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              subject_id: selectedSubjectId || null,
              session_date: sessionDate,
              topic_note: topicNote.trim() ? topicNote.trim() : null,
              records,
            }),
          }
        );
        return { mode: "updated" as const, session: res.session };
      }

      const res = await fetchApiJson<UpsertAttendanceResponse>("/api/v1/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classroom_id: selectedClassroomId,
          subject_id: selectedSubjectId || null,
          session_date: sessionDate,
          topic_note: topicNote.trim() ? topicNote.trim() : null,
          records,
        }),
      });
      return {
        mode: res.created ? ("created" as const) : ("updated" as const),
        session: res.session,
      };
    },
    onSuccess: async (res) => {
      setEditingSessionId(null);
      setActionBanner({
        type: "success",
        message:
          res.mode === "created"
            ? `Presensi pertemuan tanggal ${formatDateId(res.session.session_date)} berhasil disimpan.`
            : `Presensi pertemuan tanggal ${formatDateId(res.session.session_date)} berhasil diperbarui.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["attendance-list"] });
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        message: err instanceof ApiClientError ? err.message : "Gagal menyimpan sesi presensi.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<{ deleted_session_id: string }>(
        `/api/v1/attendance/sessions/${sessionId}`,
        { method: "DELETE" }
      );
    },
    onSuccess: async () => {
      const deletedDate = deletingSession?.session_date ?? "";
      if (deletingSession && editingSessionId === deletingSession.id) {
        setEditingSessionId(null);
      }
      setDeletingSession(null);
      setActionBanner({
        type: "success",
        message: `Sesi presensi ${deletedDate ? formatDateId(deletedDate) : ""} berhasil dihapus.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["attendance-list"] });
      await queryClient.invalidateQueries({ queryKey: ["gradebook-grid"] });
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        message: err instanceof ApiClientError ? err.message : "Gagal menghapus sesi presensi.",
      });
    },
  });

  if (!canAccessAttendance) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <ShieldAlert className="text-warning-fg h-5 w-5" aria-hidden="true" />
            <span>Akses Presensi Kelas Terbatas untuk Guru &amp; Admin Sekolah</span>
          </div>
          <p className="text-text-secondary text-sm">
            Ganti peran aktif ke Guru atau Admin Sekolah untuk mencatat dan melihat rekap presensi
            kelas.
          </p>
          <Link href="/ujian/pts-pas">
            <Button variant="secondary">Ke Orkestrasi PTS/PAS Sekolah</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Presensi Kelas
          </h1>
          <p className="text-text-secondary text-[13px]">
            Catat kehadiran siswa per pertemuan (H/S/I/A) dan pantau persentase kehadiran semester.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/nilai">
            <Button variant="secondary" size="sm" className="min-h-11 sm:min-h-9">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Buku Nilai</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Scope & Meeting Controls */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="presensi-kelas">Kelas</Label>
            <select
              id="presensi-kelas"
              value={selectedClassroomId}
              onChange={(e) => {
                setEditingSessionId(null);
                setSelectedClassroomId(e.target.value);
              }}
              disabled={allClassrooms.length === 0}
              className="border-hairline bg-elevated text-text-primary focus:border-brand focus:ring-brand h-10 rounded-md border px-3 text-sm font-medium focus:ring-1 focus:outline-none"
            >
              {allClassrooms.length === 0 ? (
                <option value="">Belum ada kelas</option>
              ) : (
                allClassrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.academic_year_label})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="presensi-mapel">Mata Pelajaran (Opsional)</Label>
            <select
              id="presensi-mapel"
              value={selectedSubjectId}
              onChange={(e) => {
                setEditingSessionId(null);
                setSelectedSubjectId(e.target.value);
              }}
              className="border-hairline bg-elevated text-text-primary focus:border-brand focus:ring-brand h-10 rounded-md border px-3 text-sm font-medium focus:ring-1 focus:outline-none"
            >
              <option value="">Presensi Umum / Wali Kelas</option>
              {allSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="presensi-tanggal">Tanggal Pertemuan</Label>
            <Input
              id="presensi-tanggal"
              type="date"
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              className="tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="presensi-topik">Topik / Catatan Pertemuan</Label>
            <Input
              id="presensi-topik"
              placeholder="Mis. Pertemuan 4 — Getaran & Gelombang"
              value={topicNote}
              onChange={(e) => setTopicNote(e.target.value)}
              maxLength={500}
            />
          </div>
        </CardContent>
      </Card>

      {editingSessionId && (
        <div
          role="status"
          className="border-info/40 bg-info-bg text-info-fg flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-2.5 text-xs font-medium"
        >
          <span>
            Sedang menyunting sesi pertemuan tanggal <strong>{formatDateId(sessionDate)}</strong>.
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingSessionId(null);
              setSessionDate(getTodayLocalDateIso());
              setTopicNote("");
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Buat Pertemuan Baru</span>
          </Button>
        </div>
      )}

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

      {/* Tabs: Input Pertemuan | Riwayat & Rekap Semester */}
      <Tabs defaultValue="input" className="gap-4">
        <TabsList className="rounded-lg border border-b-0">
          <TabsTrigger value="input" className="gap-2">
            <CalendarCheck className="h-4 w-4" aria-hidden="true" />
            <span>Catat Kehadiran Pertemuan</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-2">
            <History className="h-4 w-4" aria-hidden="true" />
            <span>Riwayat Pertemuan ({sessions.length})</span>
          </TabsTrigger>
          <TabsTrigger value="summary" className="gap-2">
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Rekap Semester (%)</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="input" className="flex flex-col gap-4">
          {/* Quick Action & Live Counter Bar */}
          <div className="border-hairline bg-elevated flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <Badge variant="success">Hadir: {draftCounts.hadir}</Badge>
              <Badge variant="info">Sakit: {draftCounts.sakit}</Badge>
              <Badge variant="warning">Izin: {draftCounts.izin}</Badge>
              <Badge variant="danger">Alpa: {draftCounts.alpa}</Badge>
              <span className="text-text-secondary text-xs">Total {draftCounts.total} siswa</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={studentSummaries.length === 0}
                onClick={handleMarkAllPresent}
                className="min-h-11 sm:min-h-9"
              >
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                <span>Tandai Semua Hadir</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={studentSummaries.length === 0 || !sessionDate || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
                className="min-h-11 sm:min-h-9"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {saveMutation.isPending
                    ? "Menyimpan..."
                    : editingSessionId
                      ? "Perbarui Pertemuan"
                      : "Simpan Presensi"}
                </span>
              </Button>
            </div>
          </div>

          {attendanceQuery.isLoading ? (
            <Card>
              <CardContent className="text-text-secondary p-8 text-center text-sm">
                Memuat daftar siswa dan riwayat presensi...
              </CardContent>
            </Card>
          ) : studentSummaries.length === 0 ? (
            <Card>
              <CardContent className="text-text-secondary p-8 text-center text-sm">
                Belum ada siswa aktif pada kelas terpilih.
              </CardContent>
            </Card>
          ) : (
            <div className="border-hairline bg-elevated overflow-hidden rounded-lg border">
              <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-hairline bg-subtle divide-hairline divide-x border-b">
                      <th className="text-text-primary w-12 px-3 py-3 text-center text-xs font-semibold">
                        No
                      </th>
                      <th className="border-hairline bg-subtle text-text-primary sticky left-0 z-10 min-w-44 border-r px-4 py-3 text-xs font-semibold sm:min-w-52">
                        NIS &amp; Nama Siswa
                      </th>
                      <th className="text-text-primary min-w-56 px-4 py-3 text-xs font-semibold">
                        Status Kehadiran (H / S / I / A)
                      </th>
                      <th className="text-text-primary min-w-48 px-4 py-3 text-xs font-semibold">
                        Catatan (Opsional)
                      </th>
                      <th className="text-text-primary px-4 py-3 text-right text-xs font-semibold whitespace-nowrap tabular-nums">
                        Kehadiran Semester
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-hairline divide-y">
                    {studentSummaries.map((stu, idx) => {
                      const draft = draftByStudent[stu.student_id] ?? {
                        status: "HADIR" as AttendanceStatus,
                        note: "",
                      };
                      return (
                        <tr
                          key={stu.student_id}
                          className="divide-hairline hover:bg-subtle/40 divide-x transition-colors"
                        >
                          <td className="text-text-secondary px-3 py-2.5 text-center text-xs font-medium tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="border-hairline bg-elevated sticky left-0 z-10 border-r px-4 py-2.5 whitespace-nowrap">
                            <span className="text-text-primary text-sm font-semibold">
                              {stu.full_name}
                            </span>
                            {stu.student_number && (
                              <span className="text-text-secondary ml-1.5 text-xs tabular-nums">
                                · {stu.student_number}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2">
                            <div
                              role="group"
                              aria-label={`Status kehadiran ${stu.full_name}`}
                              className="flex items-center gap-1.5"
                            >
                              {ATTENDANCE_STATUS_OPTIONS.map((opt) => {
                                const isSelected = draft.status === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={isSelected}
                                    title={`${opt.label} (${opt.shortLabel})`}
                                    onClick={() =>
                                      setDraftByStudent((prev) => ({
                                        ...prev,
                                        [stu.student_id]: {
                                          status: opt.value,
                                          note: prev[stu.student_id]?.note ?? "",
                                        },
                                      }))
                                    }
                                    className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md border px-2 text-xs transition-colors sm:h-9 sm:min-h-9 sm:min-w-10 ${getStatusPillClass(
                                      opt.value,
                                      isSelected
                                    )}`}
                                  >
                                    <span>{opt.shortLabel}</span>
                                    <span className="hidden sm:inline">· {opt.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              value={draft.note}
                              maxLength={300}
                              placeholder="Keterangan singkat..."
                              aria-label={`Catatan presensi ${stu.full_name}`}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftByStudent((prev) => ({
                                  ...prev,
                                  [stu.student_id]: {
                                    status: prev[stu.student_id]?.status ?? "HADIR",
                                    note: val,
                                  },
                                }));
                              }}
                              className="h-8 text-xs"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                            {stu.attendance_pct !== null ? (
                              <Badge
                                variant={stu.attendance_pct >= 75 ? "success" : "warning"}
                                className="tabular-nums"
                              >
                                {formatScoreId(stu.attendance_pct)}% ({stu.hadir}/
                                {stu.total_meetings})
                              </Badge>
                            ) : (
                              <span className="text-text-secondary text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardHeader className="border-hairline border-b px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Riwayat Pertemuan Presensi ({sessions.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {sessions.length === 0 ? (
                <p className="text-text-secondary py-6 text-center text-sm">
                  Belum ada catatan pertemuan presensi untuk kelas dan filter ini.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {sessions.map((ses) => (
                    <div
                      key={ses.id}
                      className="border-hairline bg-subtle/40 flex flex-col justify-between gap-3 rounded-md border p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-text-primary text-sm font-semibold tabular-nums">
                            {formatDateId(ses.session_date)}
                          </span>
                          <Badge variant="outline" className="tabular-nums">
                            {ses.counts.total} Siswa
                          </Badge>
                        </div>
                        <p className="text-text-secondary truncate text-xs">
                          {ses.topic_note || "Tanpa catatan topik pertemuan"}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] tabular-nums">
                          <Badge variant="success">H: {ses.counts.hadir}</Badge>
                          <Badge variant="info">S: {ses.counts.sakit}</Badge>
                          <Badge variant="warning">I: {ses.counts.izin}</Badge>
                          <Badge variant="danger">A: {ses.counts.alpa}</Badge>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingSessionId(ses.id);
                            setSessionDate(ses.session_date);
                            setTopicNote(ses.topic_note ?? "");
                            if (ses.subject_id !== selectedSubjectId) {
                              setSelectedSubjectId(ses.subject_id ?? "");
                            }
                            hydrateDraftFromSession(ses);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Muat &amp; Ubah</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus presensi ${ses.session_date}`}
                          onClick={() => setDeletingSession(ses)}
                          className="text-danger-fg hover:bg-danger-bg"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="summary">
          <div className="border-hairline bg-elevated overflow-hidden rounded-lg border">
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-hairline bg-subtle divide-hairline divide-x border-b">
                    <th className="text-text-primary w-12 px-3 py-3 text-center text-xs font-semibold">
                      No
                    </th>
                    <th className="border-hairline bg-subtle text-text-primary sticky left-0 z-10 min-w-44 border-r px-4 py-3 text-xs font-semibold sm:min-w-52">
                      NIS &amp; Nama Siswa
                    </th>
                    <th className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                      Hadir (H)
                    </th>
                    <th className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                      Sakit (S)
                    </th>
                    <th className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                      Izin (I)
                    </th>
                    <th className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                      Alpa (A)
                    </th>
                    <th className="text-text-primary px-3 py-3 text-right text-xs font-semibold tabular-nums">
                      Total Pertemuan
                    </th>
                    <th className="text-text-primary px-4 py-3 text-right text-xs font-semibold tabular-nums">
                      Persentase Hadir
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-hairline divide-y">
                  {studentSummaries.map((stu, idx) => (
                    <tr
                      key={stu.student_id}
                      className="divide-hairline hover:bg-subtle/40 divide-x transition-colors"
                    >
                      <td className="text-text-secondary px-3 py-2.5 text-center text-xs tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border-hairline bg-elevated sticky left-0 z-10 border-r px-4 py-2.5 whitespace-nowrap">
                        <span className="text-text-primary text-sm font-semibold">
                          {stu.full_name}
                        </span>
                        {stu.student_number && (
                          <span className="text-text-secondary ml-1.5 text-xs tabular-nums">
                            · {stu.student_number}
                          </span>
                        )}
                      </td>
                      <td className="text-success-fg px-3 py-2.5 text-right text-sm font-semibold tabular-nums">
                        {stu.hadir}
                      </td>
                      <td className="text-info-fg px-3 py-2.5 text-right text-sm tabular-nums">
                        {stu.sakit}
                      </td>
                      <td className="text-warning-fg px-3 py-2.5 text-right text-sm tabular-nums">
                        {stu.izin}
                      </td>
                      <td className="text-danger-fg px-3 py-2.5 text-right text-sm font-semibold tabular-nums">
                        {stu.alpa}
                      </td>
                      <td className="text-text-primary px-3 py-2.5 text-right text-sm tabular-nums">
                        {stu.total_meetings}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {stu.attendance_pct !== null ? (
                          <Badge
                            variant={stu.attendance_pct >= 75 ? "success" : "danger"}
                            className="tabular-nums"
                          >
                            {formatScoreId(stu.attendance_pct)}%
                          </Badge>
                        ) : (
                          <span className="text-text-secondary text-xs">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Delete Session Confirmation */}
      <Dialog
        open={Boolean(deletingSession)}
        onOpenChange={(open) => {
          if (!open) setDeletingSession(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Sesi Presensi?</DialogTitle>
            <DialogDescription>
              Data kehadiran pertemuan tanggal{" "}
              <strong>{deletingSession ? formatDateId(deletingSession.session_date) : ""}</strong>{" "}
              akan dihapus permanen dan memengaruhi persentase kehadiran semester.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setDeletingSession(null)}
              disabled={deleteMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deletingSession) {
                  deleteMutation.mutate(deletingSession.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Ya, Hapus Sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
