"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ClipboardList,
  Info,
  Lock,
  MonitorCheck,
  Pencil,
  Plus,
  QrCode,
  Rocket,
  Search,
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
import { EXAM_SESSION_STATUSES, type ExamSessionStatus } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import { ExamSessionFormDialog } from "./exam-session-form-dialog";
import { ExamShareModal } from "./exam-share-modal";
import {
  EXAM_SESSION_STATUS_LABELS,
  EXAM_SESSION_STATUS_VARIANTS,
  formatDateTimeShort,
  type ClassroomOption,
  type ExamSessionDetailResponse,
  type ExamSessionItem,
  type ExamSessionListResponse,
  type QuestionBankOption,
  type SubjectOption,
  type TenantMemberOption,
} from "./types";

interface ClassroomListApiResponse {
  classrooms: ClassroomOption[];
}

interface SubjectListApiResponse {
  subjects: SubjectOption[];
}

interface QuestionBankListApiResponse {
  question_banks: QuestionBankOption[];
}

interface MemberListApiResponse {
  members: TenantMemberOption[];
}

/**
 * SCR-07 Ujian Kelas configuration & orchestration workspace (`FR-010`, `FR-012`).
 */
export function UjianWorkspace() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const activeRole = context.user.active_role;
  const isAdmin = activeRole === "SCHOOL_ADMIN";
  const isTeacher = activeRole === "TEACHER";
  const canManageSessions = isAdmin || isTeacher;

  // Filters
  const [searchTerm, setSearchTerm] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [classroomFilter, setClassroomFilter] = React.useState<string>("");
  const [subjectFilter, setSubjectFilter] = React.useState<string>("");

  // Dialogs & transient UI state
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingSession, setEditingSession] = React.useState<ExamSessionItem | null>(null);
  const [shareSession, setShareSession] = React.useState<ExamSessionItem | null>(null);
  const [publishTarget, setPublishTarget] = React.useState<ExamSessionItem | null>(null);
  const [publishBankId, setPublishBankId] = React.useState<string>("");
  const [deleteTarget, setDeleteTarget] = React.useState<ExamSessionItem | null>(null);
  const [closeTarget, setCloseTarget] = React.useState<ExamSessionItem | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [rememberedPins, setRememberedPins] = React.useState<Record<string, string>>({});

  // Queries
  const sessionsQuery = useQuery({
    queryKey: [
      "exam-sessions",
      context.tenant.id,
      activeRole,
      statusFilter,
      classroomFilter,
      subjectFilter,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "100" });
      if (statusFilter) params.set("status", statusFilter);
      if (classroomFilter) params.set("classroom_id", classroomFilter);
      if (subjectFilter) params.set("subject_id", subjectFilter);
      return fetchApiJson<ExamSessionListResponse>(`/api/v1/exam-sessions?${params.toString()}`);
    },
  });

  const classroomsQuery = useQuery({
    queryKey: ["ujian-classrooms", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListApiResponse>("/api/v1/classrooms"),
    enabled: canManageSessions,
  });

  const subjectsQuery = useQuery({
    queryKey: ["ujian-subjects", context.tenant.id],
    queryFn: () => fetchApiJson<SubjectListApiResponse>("/api/v1/subjects"),
    enabled: canManageSessions,
  });

  const banksQuery = useQuery({
    queryKey: ["ujian-question-banks", context.tenant.id, activeRole],
    queryFn: () => fetchApiJson<QuestionBankListApiResponse>("/api/v1/question-banks"),
    enabled: canManageSessions,
  });

  const membersQuery = useQuery({
    queryKey: ["ujian-members", context.tenant.id],
    queryFn: () => fetchApiJson<MemberListApiResponse>("/api/v1/tenant/members"),
    enabled: isAdmin,
  });

  const classrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data]
  );
  const subjects = React.useMemo(() => subjectsQuery.data?.subjects ?? [], [subjectsQuery.data]);
  const questionBanks = React.useMemo(
    () => banksQuery.data?.question_banks ?? [],
    [banksQuery.data]
  );
  const proctorOptions = React.useMemo(
    () => (membersQuery.data?.members ?? []).filter((m) => m.is_active),
    [membersQuery.data]
  );

  const sessions = React.useMemo(
    () => sessionsQuery.data?.exam_sessions ?? [],
    [sessionsQuery.data]
  );

  const filteredSessions = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      return (
        s.title.toLowerCase().includes(q) ||
        s.session_code.toLowerCase().includes(q) ||
        (s.room_label?.toLowerCase().includes(q) ?? false) ||
        (s.classroom_name?.toLowerCase().includes(q) ?? false) ||
        (s.subject_name?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sessions, searchTerm]);

  // Mutations
  const publishMutation = useMutation({
    mutationFn: async (params: { sessionId: string; questionBankId?: string }) => {
      const body = params.questionBankId ? { question_bank_id: params.questionBankId } : {};
      return fetchApiJson<ExamSessionDetailResponse>(
        `/api/v1/exam-sessions/${params.sessionId}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(
        `Sesi "${data.exam_session.title}" berhasil diterbitkan (Kode: ${data.exam_session.session_code}).`
      );
      setPublishTarget(null);
      setShareSession(data.exam_session);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menerbitkan sesi ujian.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<{ deleted_id: string }>(`/api/v1/exam-sessions/${sessionId}`, {
        method: "DELETE",
      });
    },
    onSuccess: async () => {
      setActionError(null);
      setActionSuccess("Sesi ujian berhasil dihapus.");
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menghapus sesi ujian.");
      setDeleteTarget(null);
    },
  });

  const closeSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<ExamSessionDetailResponse>(`/api/v1/exam-sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CLOSED" }),
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(`Sesi "${data.exam_session.title}" telah ditutup.`);
      setCloseTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menutup sesi ujian.");
      setCloseTarget(null);
    },
  });

  const openPublishDialog = (session: ExamSessionItem) => {
    setActionError(null);
    setPublishTarget(session);
    const defaultBank =
      session.question_bank_id ??
      questionBanks.find((b) => b.subject_id === session.subject_id && b.question_count > 0)?.id ??
      "";
    setPublishBankId(defaultBank);
  };

  const bankLookup = React.useMemo(
    () => new Map(questionBanks.map((b) => [b.id, b])),
    [questionBanks]
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Header Row */}
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Ujian Kelas &amp; Pengawasan
          </h1>
          <p className="text-text-secondary text-sm">
            Atur sesi ujian tahan sinyal, terbitkan kode akses QR/PIN, dan pantau siswa secara
            langsung.
          </p>
        </div>

        {canManageSessions && (
          <Button
            type="button"
            onClick={() => {
              setActionError(null);
              setEditingSession(null);
              setFormOpen(true);
            }}
            data-testid="create-exam-session-btn"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Buat Sesi Ujian</span>
          </Button>
        )}
      </header>

      {/* Role notice for PROCTOR */}
      {!canManageSessions && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Anda masuk sebagai <strong>Pengawas Ujian</strong>. Daftar di bawah menampilkan ruang
            ujian yang ditugaskan kepada Anda untuk dipantau secara langsung.
          </p>
        </aside>
      )}

      {/* Browser Anti-Cheat Transparency Notice (FR-012) */}
      <aside
        aria-label="Informasi kapabilitas mode ketat browser"
        className="border-hairline bg-info-bg text-info-fg flex items-start gap-3 rounded-lg border px-4 py-3 text-xs leading-5"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Transparansi Pengawasan Browser (FR-012):</strong> Mode ketat bekerja di browser
          siswa tanpa aplikasi kiosk APK melalui deteksi pindah tab/aplikasi (
          <em>Visibility / Blur</em>), layar penuh (<em>Fullscreen</em>), serta pemblokiran
          salin-tempel (<em>Copy-Paste</em>). Mode browser tidak dapat memblokir aplikasi mengambang
          tingkat sistem operasi Android.
        </p>
      </aside>

      {/* Feedback Banners */}
      {actionError && (
        <div
          role="alert"
          className="border-danger bg-danger-bg text-danger-fg flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline"
          >
            Tutup
          </button>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="border-success/40 bg-success-bg text-success-fg flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {actionSuccess}
          </span>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-xs font-semibold underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search
                className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari judul, kode sesi, atau ruang..."
                aria-label="Cari sesi ujian"
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter status sesi"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Semua Status</option>
              {EXAM_SESSION_STATUSES.map((st: ExamSessionStatus) => (
                <option key={st} value={st}>
                  {EXAM_SESSION_STATUS_LABELS[st]}
                </option>
              ))}
            </Select>

            {canManageSessions && (
              <>
                <Select
                  aria-label="Filter kelas"
                  value={classroomFilter}
                  onChange={(e) => setClassroomFilter(e.target.value)}
                >
                  <option value="">Semua Kelas</option>
                  {classrooms.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </Select>

                <Select
                  aria-label="Filter mata pelajaran"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                >
                  <option value="">Semua Mata Pelajaran</option>
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Sessions Table */}
      {sessionsQuery.isLoading ? (
        <Card>
          <CardContent className="text-text-secondary py-12 text-center text-sm">
            Memuat daftar sesi ujian...
          </CardContent>
        </Card>
      ) : sessionsQuery.isError ? (
        <Card>
          <CardContent className="text-danger-fg py-10 text-center text-sm">
            {sessionsQuery.error instanceof ApiClientError
              ? sessionsQuery.error.message
              : "Gagal memuat daftar sesi ujian."}
          </CardContent>
        </Card>
      ) : filteredSessions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <div className="border-hairline bg-subtle text-brand-on-tint flex h-11 w-11 items-center justify-center rounded-lg border">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-text-primary text-base font-semibold">
                {sessions.length === 0
                  ? "Belum ada sesi ujian kelas"
                  : "Tidak ada sesi yang sesuai filter"}
              </p>
              <p className="text-text-secondary max-w-md text-xs leading-5">
                {canManageSessions
                  ? "Buat sesi ujian baru dari Bank Soal yang sudah disiapkan, lalu terbitkan agar siswa dapat masuk menggunakan Kode Sesi & PIN."
                  : "Belum ada sesi ujian yang ditugaskan kepada Anda."}
              </p>
            </div>
            {canManageSessions && sessions.length === 0 && (
              <Button
                type="button"
                onClick={() => {
                  setEditingSession(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Buat Sesi Ujian Pertama</span>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Judul Sesi &amp; Ruang</TableHead>
              <TableHead>Kelas &amp; Soal</TableHead>
              <TableHead>Kode &amp; Pengaturan</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredSessions.map((session) => {
              const linkedBank = session.question_bank_id
                ? bankLookup.get(session.question_bank_id)
                : undefined;
              return (
                <TableRow
                  key={session.id}
                  data-testid={`exam-session-row-${session.id}`}
                  data-session-code={session.session_code}
                >
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-text-primary font-semibold">{session.title}</span>
                      <span className="text-text-secondary text-xs">
                        {session.subject_name ?? "Mapel"}
                        {session.room_label ? ` · ${session.room_label}` : ""}
                        {session.proctor_name ? ` · Pengawas: ${session.proctor_name}` : ""}
                      </span>
                      {session.scheduled_start_at && (
                        <span className="text-text-secondary text-[11px] tabular-nums">
                          Jadwal: {formatDateTimeShort(session.scheduled_start_at)}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-text-primary font-medium">
                        {session.classroom_name ?? "—"}
                      </span>
                      <span className="text-text-secondary text-xs tabular-nums">
                        {session.status === "DRAFT"
                          ? linkedBank
                            ? `${linkedBank.title} (${linkedBank.question_count} butir)`
                            : "Bank soal belum dipilih"
                          : `${session.question_count} butir soal terkunci`}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="brand" className="font-semibold tracking-wide tabular-nums">
                          {session.session_code}
                        </Badge>
                        {session.active_token && (
                          <Badge variant="outline" className="tabular-nums">
                            Token: {session.active_token}
                          </Badge>
                        )}
                      </div>
                      <span className="text-text-secondary text-xs tabular-nums">
                        {session.duration_minutes} mnt · Tenggang {session.grace_window_sec} dtk ·{" "}
                        {session.strict_mode ? `Ketat (${session.max_strikes}x)` : "Standar"} · KKTP{" "}
                        {session.kktp_threshold}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell>
                    <Badge variant={EXAM_SESSION_STATUS_VARIANTS[session.status]}>
                      {EXAM_SESSION_STATUS_LABELS[session.status]}
                    </Badge>
                  </TableCell>

                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {session.status === "DRAFT" && canManageSessions && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openPublishDialog(session)}
                            data-testid="publish-session-btn"
                          >
                            <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Terbitkan Sesi</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditingSession(session);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ubah</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setDeleteTarget(session)}
                            aria-label={`Hapus ${session.title}`}
                          >
                            <Trash2 className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </>
                      )}

                      {session.status === "OPEN" && (
                        <>
                          <Link
                            href={`/ujian/${session.id}/pantau`}
                            data-testid="pantau-langsung-link"
                            className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors"
                          >
                            <MonitorCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pantau Langsung</span>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setShareSession(session)}
                            data-testid="share-session-btn"
                          >
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Kode &amp; QR</span>
                          </Button>
                          {canManageSessions && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditingSession(session);
                                  setFormOpen(true);
                                }}
                                aria-label={`Ubah ${session.title}`}
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setCloseTarget(session)}
                              >
                                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Tutup</span>
                              </Button>
                            </>
                          )}
                        </>
                      )}

                      {(session.status === "CLOSED" || session.status === "ARCHIVED") && (
                        <>
                          <Link
                            href={`/ujian/${session.id}/pantau`}
                            className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors"
                          >
                            <MonitorCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lihat Pantauan</span>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setShareSession(session)}
                          >
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Info Kode</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Create / Edit Exam Session Dialog */}
      <ExamSessionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingSession={editingSession}
        classrooms={classrooms}
        subjects={subjects}
        questionBanks={questionBanks}
        proctorOptions={proctorOptions}
        canAssignProctor={isAdmin}
        onSaved={(savedSession, plainPin) => {
          if (plainPin) {
            setRememberedPins((prev) => ({ ...prev, [savedSession.id]: plainPin }));
          }
          setActionSuccess(
            editingSession
              ? `Perubahan pada "${savedSession.title}" berhasil disimpan.`
              : `Sesi draf "${savedSession.title}" berhasil dibuat. Klik "Terbitkan Sesi" untuk membuka ujian.`
          );
        }}
      />

      {/* QR / Kode Sesi + PIN + Token Share Modal */}
      <ExamShareModal
        session={shareSession}
        rememberedPin={shareSession ? rememberedPins[shareSession.id] : undefined}
        open={Boolean(shareSession)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setShareSession(null);
        }}
        onTokenRotated={(sessionId, nextToken) => {
          setShareSession((prev) =>
            prev && prev.id === sessionId ? { ...prev, active_token: nextToken } : prev
          );
        }}
      />

      {/* Publish Confirmation Dialog */}
      <Dialog
        open={Boolean(publishTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPublishTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Terbitkan Sesi Ujian</DialogTitle>
            <DialogDescription>
              Setelah diterbitkan, butir soal akan dikunci menjadi <em>snapshot</em> tetap dan siswa
              dapat bergabung memakai Kode Sesi &amp; PIN.
            </DialogDescription>
          </DialogHeader>

          {publishTarget && (
            <div className="mt-4 flex flex-col gap-4">
              <div className="border-hairline bg-subtle/50 rounded-md border p-3 text-xs leading-5">
                <p className="text-text-primary font-semibold">{publishTarget.title}</p>
                <p className="text-text-secondary">
                  {publishTarget.classroom_name} · {publishTarget.subject_name} ·{" "}
                  {publishTarget.duration_minutes} menit
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="publish-bank-select">Bank Soal yang Diterbitkan *</Label>
                <Select
                  id="publish-bank-select"
                  value={publishBankId}
                  onChange={(e) => setPublishBankId(e.target.value)}
                >
                  <option value="">-- Pilih Bank Soal --</option>
                  {questionBanks.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.title} · {bank.subject_name} ({bank.question_count} butir)
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPublishTarget(null)}
              disabled={publishMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={!publishTarget || !publishBankId || publishMutation.isPending}
              onClick={() => {
                if (!publishTarget || !publishBankId) return;
                publishMutation.mutate({
                  sessionId: publishTarget.id,
                  questionBankId: publishBankId,
                });
              }}
              data-testid="confirm-publish-btn"
            >
              {publishMutation.isPending ? "Menerbitkan..." : "Ya, Terbitkan Sekarang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Draft Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Sesi Ujian</DialogTitle>
            <DialogDescription>
              Anda yakin ingin menghapus sesi &ldquo;{deleteTarget?.title}&rdquo;? Tindakan ini
              tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!deleteTarget || deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Hapus Sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close Active Session Confirmation Dialog */}
      <Dialog
        open={Boolean(closeTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCloseTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tutup Sesi Ujian</DialogTitle>
            <DialogDescription>
              Menutup sesi &ldquo;{closeTarget?.title}&rdquo; akan menghentikan siswa baru untuk
              bergabung. Pastikan seluruh peserta telah mengumpulkan jawaban.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCloseTarget(null)}
              disabled={closeSessionMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!closeTarget || closeSessionMutation.isPending}
              onClick={() => {
                if (closeTarget) closeSessionMutation.mutate(closeTarget.id);
              }}
            >
              {closeSessionMutation.isPending ? "Menutup..." : "Ya, Tutup Sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
