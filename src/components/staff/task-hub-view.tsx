"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Gamepad2,
  Info,
  Library,
  MonitorCheck,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DOC_TYPE_SHORT_LABELS,
  formatIndonesianDateTime,
  type CurriculumDocumentListResponse,
} from "./kurikulum/types";
import {
  EXAM_SESSION_STATUS_LABELS,
  EXAM_SESSION_STATUS_VARIANTS,
  type ExamSessionListResponse,
} from "./ujian/types";
import { fetchApiJson } from "./providers";
import { useStaffContext } from "./staff-shell";

interface MemberListResponse {
  members: Array<{
    id: string;
    is_active: boolean;
  }>;
}

interface ClassroomListResponse {
  classrooms?: Array<{ id: string; name: string }>;
  items?: Array<{ id: string; name: string }>;
}

interface SubjectListResponse {
  subjects?: Array<{ id: string; name: string }>;
  items?: Array<{ id: string; name: string }>;
}

interface StudentListResponse {
  students?: Array<{ id: string; is_active: boolean }>;
  items?: Array<{ id: string; is_active: boolean }>;
}

const PILAR_INFO_MAP: Record<string, { title: string; description: string }> = {
  "bank-soal": {
    title: "Pilar Bank Soal & Ujian",
    description:
      "Kelola Bank Soal 4 tipe di /bank-soal, atur Ujian Kelas di /ujian, dan kelola orkestrasi PTS/PAS terpadu di /ujian/pts-pas.",
  },
  analisis: {
    title: "Pilar Analisis & Nilai",
    description:
      "Buka Analisis Butir Soal (CTT) & koreksi esai manual di /analisis, Buku Nilai & e-Rapor di /nilai, serta Presensi Kelas di /nilai/presensi.",
  },
  permainan: {
    title: "Pilar Permainan Kelas",
    description:
      "Luncurkan dan kendalikan 3 mode resmi permainan kelas (Kuis Serentak, Tarik Tambang Tim, dan Tantangan Kelas) di /permainan dengan arena proyektor 16:9 dan kontroler siswa /main.",
  },
};

function formatIndonesianDate(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/**
 * SCR-02 Task Hub (`Beranda Kerja`): 4-pillar quick actions, active/upcoming sessions summary,
 * recent documents summary, and live AI & teacher quota summary.
 */
export function TaskHubView() {
  const context = useStaffContext();
  const searchParams = useSearchParams();
  const selectedPilar = searchParams.get("pilar");
  const pilarNotice = selectedPilar ? PILAR_INFO_MAP[selectedPilar] : undefined;

  const isAdmin = context.user.active_role === "SCHOOL_ADMIN";
  const isTeacher = context.user.active_role === "TEACHER";
  const canReadMasterData = isAdmin || isTeacher;

  const membersQuery = useQuery({
    queryKey: ["tenant-members-summary", context.tenant.id],
    queryFn: () => fetchApiJson<MemberListResponse>("/api/v1/tenant/members"),
    enabled: isAdmin,
  });

  const classroomsQuery = useQuery({
    queryKey: ["classrooms-summary", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListResponse>("/api/v1/classrooms"),
    enabled: canReadMasterData,
  });

  const subjectsQuery = useQuery({
    queryKey: ["subjects-summary", context.tenant.id],
    queryFn: () => fetchApiJson<SubjectListResponse>("/api/v1/subjects"),
    enabled: canReadMasterData,
  });

  const studentsQuery = useQuery({
    queryKey: ["students-summary", context.tenant.id],
    queryFn: () => fetchApiJson<StudentListResponse>("/api/v1/students"),
    enabled: canReadMasterData,
  });

  const examSessionsQuery = useQuery({
    queryKey: ["exam-sessions-summary", context.tenant.id, context.user.active_role],
    queryFn: () => fetchApiJson<ExamSessionListResponse>("/api/v1/exam-sessions?limit=10"),
  });

  const recentDocsQuery = useQuery({
    queryKey: ["curriculum-documents-recent", context.tenant.id],
    queryFn: () =>
      fetchApiJson<CurriculumDocumentListResponse>(
        "/api/v1/curriculum/documents?scope=mine&limit=3"
      ),
  });

  const recentDocs = recentDocsQuery.data?.documents ?? [];
  const allExamSessions = React.useMemo(
    () => examSessionsQuery.data?.exam_sessions ?? [],
    [examSessionsQuery.data]
  );
  const openExamSessions = React.useMemo(
    () => allExamSessions.filter((s) => s.status === "OPEN"),
    [allExamSessions]
  );
  const highlightedExamSessions = React.useMemo(() => {
    const active = allExamSessions.filter((s) => s.status === "OPEN");
    const drafts = allExamSessions.filter((s) => s.status === "DRAFT");
    const closed = allExamSessions.filter((s) => s.status === "CLOSED");
    return [...active, ...drafts, ...closed].slice(0, 4);
  }, [allExamSessions]);

  const activeTeachersCount = React.useMemo(() => {
    const rows = membersQuery.data?.members;
    if (!rows) return null;
    return rows.filter((m) => m.is_active).length;
  }, [membersQuery.data]);

  const classroomCount =
    classroomsQuery.data?.classrooms?.length ?? classroomsQuery.data?.items?.length ?? 0;
  const subjectCount =
    subjectsQuery.data?.subjects?.length ?? subjectsQuery.data?.items?.length ?? 0;
  const studentCount =
    studentsQuery.data?.students?.length ?? studentsQuery.data?.items?.length ?? 0;

  const aiBalance = context.subscription?.ai_units_balance ?? 0;
  const aiMonthly = context.subscription?.monthly_ai_units ?? 0;
  const aiPercent = aiMonthly > 0 ? Math.min(100, Math.round((aiBalance / aiMonthly) * 100)) : 0;

  const maxTeachers = context.subscription?.max_teachers ?? 10;
  const teacherPercent =
    activeTeachersCount !== null && maxTeachers > 0
      ? Math.min(100, Math.round((activeTeachersCount / maxTeachers) * 100))
      : 0;

  const maxConcurrent = context.subscription?.max_concurrent_exam ?? 60;
  const planName = context.subscription?.plan_name ?? "Uji Coba Gratis";

  const semesterLabel =
    context.academic_year?.active_semester === 2 ? "Semester Genap" : "Semester Ganjil";

  const [todayLabel, setTodayLabel] = React.useState<string>("Hari Ini");
  React.useEffect(() => {
    setTodayLabel(formatIndonesianDate(new Date()));
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {/* Header Row */}
      <section className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">Beranda Kerja</h1>
          <p className="text-text-secondary text-[13px] font-medium tabular-nums">
            {todayLabel} ·{" "}
            {context.academic_year
              ? `Tahun Ajaran ${context.academic_year.label} (${semesterLabel})`
              : "Tahun ajaran belum diatur"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="tabular-nums">
            {classroomCount} Kelas · {subjectCount} Mapel · {studentCount} Siswa
          </Badge>
        </div>
      </section>

      {pilarNotice && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex items-start gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold">{pilarNotice.title}</span>
            <p className="text-[13px] leading-5">{pilarNotice.description}</p>
          </div>
        </aside>
      )}

      {/* 4-Pillar Quick Action Strip */}
      <section
        aria-label="Aksi cepat 4 pilar"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Link
          href="/kurikulum/dokumen"
          className="border-hairline bg-elevated hover:border-brand/60 hover:bg-brand-tint/15 flex h-full items-start gap-3 rounded-lg border p-4 shadow-none transition-colors duration-150"
        >
          <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-text-primary text-[15px] font-semibold">Kurikulum &amp; Dokumen</h2>
            <p className="text-text-secondary text-xs">
              Prota, Promes, ATP, RPM/Modul Ajar, LKPD &amp; Pustaka Bersama
            </p>
          </div>
        </Link>

        <Link
          href="/ujian"
          className="border-hairline bg-elevated hover:border-brand/60 hover:bg-brand-tint/15 flex h-full items-start gap-3 rounded-lg border p-4 shadow-none transition-colors duration-150"
        >
          <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-text-primary text-[15px] font-semibold">Bank Soal &amp; Ujian</h2>
            <p className="text-text-secondary text-xs">
              {context.user.active_role === "PROCTOR"
                ? "Pantau ruang ujian & pengawasan langsung"
                : "Kelola Bank Soal, terbitkan Ujian Kelas, & pantau pengawasan"}
            </p>
          </div>
        </Link>

        <Link
          href="/analisis"
          className="border-hairline bg-elevated hover:border-brand/60 hover:bg-brand-tint/15 flex h-full items-start gap-3 rounded-lg border p-4 shadow-none transition-colors duration-150"
        >
          <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-text-primary text-[15px] font-semibold">Analisis &amp; Nilai</h2>
            <p className="text-text-secondary text-xs">
              Psikometri CTT, Buku Nilai, Presensi Kelas, &amp; ekspor e-Rapor
            </p>
          </div>
        </Link>

        <Link
          href="/permainan"
          className="border-hairline bg-elevated hover:border-brand/60 hover:bg-brand-tint/15 flex h-full items-start gap-3 rounded-lg border p-4 shadow-none transition-colors duration-150"
        >
          <div className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
            <Gamepad2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-text-primary text-[15px] font-semibold">Permainan Kelas</h2>
            <p className="text-text-secondary text-xs">
              Kuis Serentak, Tarik Tambang Tim, dan Tantangan Kelas
            </p>
          </div>
        </Link>
      </section>

      {/* Two-Column Asymmetric Workspace Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column (8 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Active & Upcoming Exam Sessions Summary */}
          <Card>
            <CardHeader className="border-hairline flex flex-col justify-between gap-2 space-y-0 border-b px-5 py-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-semibold">
                  Ujian Aktif &amp; Mendatang Hari Ini
                </CardTitle>
                <Badge
                  variant={openExamSessions.length > 0 ? "success" : "outline"}
                  className="whitespace-nowrap tabular-nums"
                >
                  {openExamSessions.length} Ujian Aktif
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canReadMasterData && (
                  <Link
                    href="/bank-soal"
                    className="border-hairline bg-elevated text-text-secondary hover:border-brand/60 hover:text-brand inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Bank Soal</span>
                  </Link>
                )}
                <Link
                  href="/ujian/pts-pas"
                  className="border-hairline bg-elevated text-text-secondary hover:border-brand/60 hover:text-brand inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>PTS/PAS Sekolah</span>
                </Link>
                <Link
                  href="/ujian"
                  className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150"
                >
                  <span>Kelola Ujian Kelas</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 p-5">
              {highlightedExamSessions.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {highlightedExamSessions.map((session) => (
                    <div
                      key={session.id}
                      className="border-hairline bg-subtle/40 flex flex-col justify-between gap-3 rounded-md border px-3.5 py-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={EXAM_SESSION_STATUS_VARIANTS[session.status]}>
                            {EXAM_SESSION_STATUS_LABELS[session.status]}
                          </Badge>
                          <p className="text-text-primary truncate text-sm font-semibold">
                            {session.title}
                          </p>
                        </div>
                        <p className="text-text-secondary mt-0.5 truncate text-xs tabular-nums">
                          {session.classroom_name ?? "Kelas"} · {session.subject_name ?? "Mapel"}
                          {session.room_label ? ` · ${session.room_label}` : ""} · Kode:{" "}
                          <span className="text-text-primary font-semibold">
                            {session.session_code}
                          </span>{" "}
                          · {session.duration_minutes} mnt
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {session.status === "OPEN" ? (
                          <Link
                            href={`/ujian/${session.id}/pantau`}
                            className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9 sm:px-3 sm:py-1.5"
                          >
                            <MonitorCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pantau Langsung</span>
                          </Link>
                        ) : (
                          <Link
                            href="/ujian"
                            className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9 sm:px-3 sm:py-1.5"
                          >
                            <span>Atur Sesi</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border-hairline bg-subtle/60 flex flex-col items-start justify-between gap-4 rounded-md border p-4 sm:flex-row sm:items-center">
                  <div className="flex flex-col gap-1">
                    <p className="text-text-primary text-sm font-semibold">
                      Belum ada sesi ujian aktif hari ini
                    </p>
                    <p className="text-text-secondary text-xs leading-5">
                      {studentCount > 0
                        ? `${studentCount} siswa di ${classroomCount} kelas siap mengikuti sesi ujian tahan sinyal.`
                        : "Buat sesi ujian kelas dari Bank Soal atau lengkapi daftar kelas dan siswa di Pengaturan Sekolah."}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {canReadMasterData && (
                      <Link
                        href="/ujian"
                        className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9"
                      >
                        <MonitorCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Atur Ujian Kelas</span>
                      </Link>
                    )}
                    {isAdmin && (
                      <Link
                        href="/pengaturan?tab=kelas-siswa"
                        className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9"
                      >
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Kelola Kelas &amp; Siswa</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Analisis, Buku Nilai & Presensi Quick Access */}
          <Card>
            <CardHeader className="border-hairline flex flex-col justify-between gap-2 space-y-0 border-b px-5 py-4 sm:flex-row sm:items-center">
              <CardTitle className="text-base font-semibold">
                Pintasan Evaluasi, Nilai &amp; Presensi
              </CardTitle>
              <Link
                href="/nilai"
                className="text-brand inline-flex min-h-11 items-center gap-1 text-xs font-semibold transition-colors duration-150 hover:underline sm:min-h-0"
              >
                <span>Buka Buku Nilai</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
              <Link
                href="/ujian/pts-pas"
                className="border-hairline bg-subtle/40 hover:border-brand/60 hover:bg-brand-tint/15 flex min-h-11 items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 transition-colors duration-150"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <ShieldCheck className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-text-primary truncate text-sm font-semibold">
                      PTS/PAS Sekolah
                    </p>
                    <p className="text-text-secondary truncate text-xs">
                      Ruang, token, &amp; cetak Berita Acara
                    </p>
                  </div>
                </div>
                <ArrowRight className="text-text-secondary h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>

              <Link
                href="/analisis"
                className="border-hairline bg-subtle/40 hover:border-brand/60 hover:bg-brand-tint/15 flex min-h-11 items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 transition-colors duration-150"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <BarChart3 className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-text-primary truncate text-sm font-semibold">
                      Analisis Butir Soal
                    </p>
                    <p className="text-text-secondary truncate text-xs">
                      Koreksi esai, CTT (P/D), &amp; remedial KKTP
                    </p>
                  </div>
                </div>
                <ArrowRight className="text-text-secondary h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>

              <Link
                href="/nilai"
                className="border-hairline bg-subtle/40 hover:border-brand/60 hover:bg-brand-tint/15 flex min-h-11 items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 transition-colors duration-150"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileSpreadsheet className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-text-primary truncate text-sm font-semibold">
                      Buku Nilai &amp; e-Rapor
                    </p>
                    <p className="text-text-secondary truncate text-xs">
                      Grid nilai, tarik ujian, &amp; ekspor Excel
                    </p>
                  </div>
                </div>
                <ArrowRight className="text-text-secondary h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>

              <Link
                href="/nilai/presensi"
                className="border-hairline bg-subtle/40 hover:border-brand/60 hover:bg-brand-tint/15 flex min-h-11 items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 transition-colors duration-150"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CalendarCheck className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-text-primary truncate text-sm font-semibold">
                      Presensi Kelas
                    </p>
                    <p className="text-text-secondary truncate text-xs">
                      Kehadiran H/S/I/A &amp; persentase semester
                    </p>
                  </div>
                </div>
                <ArrowRight className="text-text-secondary h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>

          {/* Recent Documents & Curriculum Readiness Summary */}
          <Card>
            <CardHeader className="border-hairline flex flex-col justify-between gap-2 space-y-0 border-b px-5 py-4 sm:flex-row sm:items-center">
              <CardTitle className="text-base font-semibold">
                Dokumen Kurikulum &amp; Referensi CP
              </CardTitle>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/kurikulum/pustaka-bersama"
                  className="text-text-secondary hover:text-brand inline-flex min-h-11 items-center gap-1 text-xs font-medium transition-colors duration-150 hover:underline sm:min-h-0"
                >
                  <Library className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pustaka Bersama</span>
                </Link>
                <Link
                  href="/kurikulum/referensi-cp"
                  className="text-brand inline-flex min-h-11 items-center gap-1 text-xs font-semibold transition-colors duration-150 hover:underline sm:min-h-0"
                >
                  <span>Referensi CP 13/2025</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 p-5">
              {recentDocs.length > 0 ? (
                <>
                  <div className="flex flex-col gap-2">
                    {recentDocs.map((doc) => (
                      <Link
                        key={doc.id}
                        href={`/kurikulum/dokumen?docId=${doc.id}`}
                        className="border-hairline bg-subtle/40 hover:border-brand/60 hover:bg-brand-tint/15 flex min-h-11 items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 transition-colors duration-150"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Badge variant="brand" className="shrink-0">
                            {DOC_TYPE_SHORT_LABELS[doc.doc_type]}
                          </Badge>
                          <div className="min-w-0">
                            <p className="text-text-primary truncate text-sm font-semibold">
                              {doc.title}
                            </p>
                            <p className="text-text-secondary truncate text-xs tabular-nums">
                              {doc.subject_name} · Fase {doc.grade_phase} · {doc.total_jp} JP ·
                              Diubah {formatIndonesianDateTime(doc.updated_at)}
                            </p>
                          </div>
                        </div>
                        <ArrowRight
                          className="text-text-secondary h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Link
                      href="/kurikulum/dokumen"
                      className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kelola Dokumen Saya</span>
                    </Link>
                  </div>
                </>
              ) : (
                <div className="border-hairline bg-subtle/60 flex flex-col items-start justify-between gap-4 rounded-md border p-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <div className="border-hairline bg-elevated text-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-md border">
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <p className="text-text-primary text-sm font-semibold">
                        Belum ada dokumen kurikulum tersimpan
                      </p>
                      <p className="text-text-secondary text-xs leading-5">
                        Susun Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD berpedoman
                        Permendikdasmen No. 13 Tahun 2025 untuk jenjang SD, SMP, SMA, dan SMK.
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Link
                      href="/kurikulum/dokumen"
                      className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Buat Dokumen</span>
                    </Link>
                    <Link
                      href="/kurikulum/referensi-cp"
                      className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:min-h-9"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Jelajahi CP</span>
                    </Link>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (4 cols): AI & Teacher Quota Summary */}
        <aside className="lg:col-span-4">
          <Card>
            <CardHeader className="border-hairline border-b px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Ringkasan Kuota &amp; Sekolah
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 p-5">
              {/* Metric 1: AI Quota */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-text-primary font-medium">Kuota AI Bulanan</span>
                  <span className="text-text-secondary tabular-nums">
                    {aiBalance} / {aiMonthly} unit tersisa
                  </span>
                </div>
                <div className="bg-subtle h-2 w-full overflow-hidden rounded-full">
                  <div
                    className="bg-brand h-full rounded-full transition-all"
                    style={{ width: `${aiPercent}%` }}
                  />
                </div>
              </div>

              {/* Metric 2: Teacher Quota */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-text-primary font-medium">Akun Guru Aktif</span>
                  <span className="text-text-secondary tabular-nums">
                    {activeTeachersCount !== null
                      ? `${activeTeachersCount} / ${maxTeachers} (${planName})`
                      : `Maks. ${maxTeachers} (${planName})`}
                  </span>
                </div>
                <div className="bg-subtle h-2 w-full overflow-hidden rounded-full">
                  <div
                    className="bg-success h-full rounded-full transition-all"
                    style={{
                      width: `${activeTeachersCount !== null ? teacherPercent : 20}%`,
                    }}
                  />
                </div>
              </div>

              {/* Metric 3: Concurrent Exam Capacity */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-text-primary font-medium">Kapasitas Ujian Serentak</span>
                  <span className="text-text-secondary tabular-nums">
                    Maks. {maxConcurrent} siswa
                  </span>
                </div>
                <div className="bg-subtle h-2 w-full overflow-hidden rounded-full">
                  <div className="bg-info h-full w-1/2 rounded-full" />
                </div>
              </div>

              {/* School Status Summary */}
              <div className="border-hairline bg-subtle/60 flex flex-col gap-1.5 rounded-md border p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">Paket Aktif</span>
                  <span className="text-text-primary font-semibold">{planName}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">Kode Gabung Sekolah</span>
                  <Badge variant={context.tenant.join_code_enabled ? "success" : "outline"}>
                    {context.tenant.join_code_enabled ? "Aktif" : "Nonaktif"}
                  </Badge>
                </div>
              </div>

              {isAdmin && (
                <div className="border-hairline border-t pt-4">
                  <Link href="/pengaturan" className="block w-full">
                    <Button variant="secondary" className="min-h-11 w-full sm:min-h-10">
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      <span>Kelola Pengaturan Sekolah</span>
                    </Button>
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
