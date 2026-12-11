"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Info,
  ShieldCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import { CttItemTable } from "./ctt-item-table";
import { EssayGradingSheet } from "./essay-grading-sheet";
import { KktpRemedialTab } from "./kktp-remedial-tab";
import { RekapEssaysTab } from "./rekap-essays-tab";
import {
  downloadAnalysisExport,
  formatDecimalId,
  formatScoreCompact,
  RELIABILITY_METHOD_LABELS,
  type ExamSessionAnalysisResponse,
  type ExamSessionListApiResponse,
  type ExamSessionResultsResponse,
} from "./types";

/**
 * SCR-09 Hasil Ujian, Koreksi Esai Manual & Analisis Butir Soal CTT workspace (`FR-014`).
 */
export function AnalisisWorkspace() {
  const context = useStaffContext();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const activeRole = context.user.active_role;
  const canAccessAnalysis = activeRole === "SCHOOL_ADMIN" || activeRole === "TEACHER";
  const canGradeEssays = activeRole === "TEACHER";

  const requestedSessionId = searchParams.get("sessionId") ?? "";
  const [selectedSessionId, setSelectedSessionId] = React.useState<string>(requestedSessionId);
  const [activeTab, setActiveTab] = React.useState<string>("rekap");
  const [gradingAttemptId, setGradingAttemptId] = React.useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = React.useState<"pdf" | "xlsx" | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (requestedSessionId) {
      setSelectedSessionId(requestedSessionId);
    }
  }, [requestedSessionId]);

  const sessionsQuery = useQuery({
    queryKey: ["analisis-exam-sessions", context.tenant.id, activeRole],
    queryFn: () => fetchApiJson<ExamSessionListApiResponse>("/api/v1/exam-sessions?limit=100"),
    enabled: canAccessAnalysis,
  });

  const sessions = React.useMemo(
    () => sessionsQuery.data?.exam_sessions ?? [],
    [sessionsQuery.data]
  );

  // Pick a sensible default session if URL did not specify one
  React.useEffect(() => {
    if (sessions.length === 0) return;
    if (selectedSessionId && sessions.some((s) => s.id === selectedSessionId)) return;
    const preferred =
      sessions.find((s) => s.status === "CLOSED") ??
      sessions.find((s) => s.status === "OPEN") ??
      sessions[0];
    if (preferred) {
      setSelectedSessionId(preferred.id);
    }
  }, [sessions, selectedSessionId]);

  const handleSessionChange = (nextId: string) => {
    setSelectedSessionId(nextId);
    setGradingAttemptId(null);
    setActionError(null);
    setActionSuccess(null);
    if (nextId) {
      router.replace(`/analisis?sessionId=${encodeURIComponent(nextId)}`);
    } else {
      router.replace("/analisis");
    }
  };

  const resultsQuery = useQuery({
    queryKey: ["exam-session-results", selectedSessionId],
    queryFn: () =>
      fetchApiJson<ExamSessionResultsResponse>(
        `/api/v1/exam-sessions/${selectedSessionId}/results`
      ),
    enabled: canAccessAnalysis && Boolean(selectedSessionId),
  });

  const analysisQuery = useQuery({
    queryKey: ["exam-session-analysis", selectedSessionId],
    queryFn: () =>
      fetchApiJson<ExamSessionAnalysisResponse>(
        `/api/v1/exam-sessions/${selectedSessionId}/analysis`
      ),
    enabled: canAccessAnalysis && Boolean(selectedSessionId),
  });

  const recomputeMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<ExamSessionAnalysisResponse>(
        `/api/v1/exam-sessions/${sessionId}/analysis`,
        {
          method: "POST",
        }
      );
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(`Analisis CTT diperbarui untuk N=${data.analysis.sample_size_n} peserta.`);
      queryClient.setQueryData(["exam-session-analysis", data.exam_session.id], data);
      await queryClient.invalidateQueries({
        queryKey: ["exam-session-results", data.exam_session.id],
      });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menghitung ulang CTT.");
    },
  });

  const handleExport = async (format: "pdf" | "xlsx") => {
    if (!selectedSessionId) return;
    setExportingFormat(format);
    setActionError(null);
    try {
      const title = resultsQuery.data?.exam_session.title ?? "analisis-ctt";
      await downloadAnalysisExport(selectedSessionId, format, title);
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : `Gagal mengekspor laporan ke ${format.toUpperCase()}.`
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const resultsData = resultsQuery.data;
  const analysisData = analysisQuery.data?.analysis;
  const examMeta = resultsData?.exam_session ?? analysisQuery.data?.exam_session;

  const pendingEssayAttemptIds = React.useMemo(
    () =>
      (resultsData?.results ?? [])
        .filter(
          (r) =>
            r.status === "SUBMITTED" && r.attempt_id !== null && r.essay_review_status === "PENDING"
        )
        .map((r) => r.attempt_id!),
    [resultsData]
  );

  const itemRecommendationCounts = React.useMemo(() => {
    const items = analysisData?.items_metrics ?? [];
    let reuse = 0;
    let fix = 0;
    let replace = 0;
    for (const item of items) {
      if (item.recommendation === "REUSE") reuse += 1;
      else if (item.recommendation === "FIX") fix += 1;
      else replace += 1;
    }
    return { total: items.length, reuse, fix, replace };
  }, [analysisData]);

  if (!canAccessAnalysis) {
    return (
      <Card>
        <CardContent className="flex items-start gap-3 p-6 text-sm">
          <Info className="text-info mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <h1 className="text-text-primary text-base font-semibold">
              Halaman Analisis Hasil &amp; CTT
            </h1>
            <p className="text-text-secondary">
              Laporan nilai peserta, koreksi esai manual, dan analisis butir soal CTT hanya tersedia
              untuk peran <strong>Guru</strong> dan <strong>Admin Sekolah</strong>. Gunakan pemilih
              peran di bilah atas untuk beralih peran.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const meanScore = analysisData?.mean_score ?? resultsData?.summary.mean_score ?? null;
  const highestScore = analysisData?.highest_score ?? resultsData?.summary.highest_score ?? null;
  const lowestScore = analysisData?.lowest_score ?? resultsData?.summary.lowest_score ?? null;
  const passRatePct = analysisData?.pass_rate_pct ?? resultsData?.summary.pass_rate_pct ?? null;
  const tuntasCount =
    analysisData?.topic_mastery.tuntas_students.length ?? resultsData?.summary.tuntas_count ?? 0;
  const remedialCount =
    analysisData?.topic_mastery.remedial_students.length ??
    resultsData?.summary.remedial_count ??
    0;
  const kktpThreshold = examMeta?.kktp_threshold ?? 75;

  return (
    <div className="flex flex-col gap-6">
      {/* Header Row */}
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            {examMeta ? `Hasil & Analisis: ${examMeta.title}` : "Hasil Ujian, Koreksi Esai & CTT"}
          </h1>
          <p className="text-text-secondary text-sm tabular-nums">
            {examMeta
              ? `${examMeta.classroom_name} · ${examMeta.subject_name} · KKTP ${formatScoreCompact(examMeta.kktp_threshold)}${examMeta.room_label ? ` · ${examMeta.room_label}` : ""}`
              : "Pilih sesi ujian untuk melihat rekap skor, koreksi esai manual, dan psikometri CTT."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={!selectedSessionId || recomputeMutation.isPending}
            onClick={() => selectedSessionId && recomputeMutation.mutate(selectedSessionId)}
            data-testid="recompute-ctt-btn"
          >
            <Calculator className="text-brand h-4 w-4" aria-hidden="true" />
            <span>{recomputeMutation.isPending ? "Menghitung..." : "Hitung Ulang CTT"}</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            disabled={!selectedSessionId || exportingFormat !== null}
            onClick={() => handleExport("xlsx")}
            data-testid="export-ctt-xlsx-btn"
          >
            <FileSpreadsheet className="text-success h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "xlsx" ? "Menyiapkan..." : "Ekspor Excel (.xlsx)"}</span>
          </Button>

          <Button
            type="button"
            disabled={!selectedSessionId || exportingFormat !== null}
            onClick={() => handleExport("pdf")}
            data-testid="export-ctt-pdf-btn"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "pdf" ? "Menyiapkan..." : "Unduh PDF Berkop"}</span>
          </Button>
        </div>
      </header>

      {/* Session Selector Card */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <span className="text-text-secondary text-xs font-semibold">Sesi Ujian:</span>
            <div className="min-w-72 flex-1 sm:max-w-lg">
              <Select
                aria-label="Pilih sesi ujian untuk dianalisis"
                value={selectedSessionId}
                onChange={(e) => handleSessionChange(e.target.value)}
                disabled={sessionsQuery.isLoading || sessions.length === 0}
                data-testid="analisis-session-select"
              >
                {sessions.length === 0 ? (
                  <option value="">Belum ada sesi ujian</option>
                ) : (
                  sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} · {s.classroom_name ?? "Kelas"} ({s.session_code} · {s.status})
                    </option>
                  ))
                )}
              </Select>
            </div>
          </div>

          {resultsData && (
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <Badge variant="outline">
                {resultsData.summary.submitted_count}/{resultsData.summary.total_students}{" "}
                Mengumpulkan
              </Badge>
              {resultsData.summary.pending_essay_count > 0 && (
                <Badge variant="warning">
                  {resultsData.summary.pending_essay_count} Esai Pending
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Action Feedback Banners */}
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

      {!selectedSessionId ? (
        <Card>
          <CardContent className="text-text-secondary py-12 text-center text-sm">
            {sessionsQuery.isLoading
              ? "Memuat daftar sesi ujian..."
              : "Belum ada sesi ujian yang dapat dianalisis. Terbitkan sesi ujian di menu Bank Soal & Ujian terlebih dahulu."}
          </CardContent>
        </Card>
      ) : resultsQuery.isLoading || analysisQuery.isLoading ? (
        <Card>
          <CardContent className="text-text-secondary py-12 text-center text-sm">
            Menghitung statistik hasil &amp; psikometri CTT...
          </CardContent>
        </Card>
      ) : resultsQuery.isError || analysisQuery.isError ? (
        <Card>
          <CardContent className="text-danger-fg py-10 text-center text-sm">
            {resultsQuery.error instanceof ApiClientError
              ? resultsQuery.error.message
              : analysisQuery.error instanceof ApiClientError
                ? analysisQuery.error.message
                : "Gagal memuat hasil dan analisis CTT ujian."}
          </CardContent>
        </Card>
      ) : resultsData && analysisData ? (
        <>
          {/* Summary KPI Strip */}
          <section aria-label="Ringkasan psikometrik kelas" className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* KPI 1: Mean / Min / Max */}
              <Card>
                <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-text-secondary text-xs font-medium">Rata-Rata Kelas</span>
                    <BarChart3 className="text-brand h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span
                      className="text-text-primary text-3xl font-bold tabular-nums"
                      data-testid="kpi-mean-score"
                    >
                      {formatDecimalId(meanScore, 1)}
                    </span>
                    <span className="text-text-secondary text-xs tabular-nums">
                      Tertinggi {formatScoreCompact(highestScore)} · Terendah{" "}
                      {formatScoreCompact(lowestScore)}
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* KPI 2: % Tuntas KKTP */}
              <Card>
                <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-text-secondary text-xs font-medium tabular-nums">
                      Ketuntasan KKTP (≥ {formatScoreCompact(kktpThreshold)})
                    </span>
                    <CheckCircle2 className="text-success h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className="text-text-primary text-3xl font-bold tabular-nums"
                        data-testid="kpi-pass-rate"
                      >
                        {passRatePct !== null ? `${formatDecimalId(passRatePct, 1)}%` : "—"}
                      </span>
                      <span className="text-text-secondary text-xs tabular-nums">
                        {tuntasCount} Tuntas · {remedialCount} Remedial
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Proporsi ketuntasan KKTP"
                      aria-valuenow={Math.round(passRatePct ?? 0)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="bg-danger-bg flex h-2 w-full overflow-hidden rounded-full"
                    >
                      <div
                        className="bg-success h-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, passRatePct ?? 0))}%` }}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* KPI 3: Reliability KR-20 / Cronbach's Alpha */}
              <Card>
                <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-text-secondary text-xs font-medium">
                      Reliabilitas ({RELIABILITY_METHOD_LABELS[analysisData.reliability_method]})
                    </span>
                    <ShieldCheck className="text-success h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-text-primary text-3xl font-bold tabular-nums"
                      data-testid="kpi-reliability"
                    >
                      {formatDecimalId(analysisData.reliability_coeff, 2)}
                    </span>
                    <Badge
                      variant={
                        analysisData.reliability_coeff >= 0.6
                          ? "success"
                          : analysisData.reliability_coeff >= 0.4
                            ? "warning"
                            : "danger"
                      }
                    >
                      {analysisData.reliability_predicate}
                    </Badge>
                  </div>
                </CardContent>
              </Card>

              {/* KPI 4: Item Quality Summary */}
              <Card>
                <CardContent className="flex h-full flex-col justify-between gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-text-secondary text-xs font-medium">
                      Kualitas Butir Soal
                    </span>
                    <ClipboardCheck className="text-brand h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="grid grid-cols-3 items-end gap-2" data-testid="kpi-item-quality">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-success text-3xl font-bold tabular-nums">
                        {itemRecommendationCounts.reuse}
                      </span>
                      <span className="text-text-secondary text-[11px] font-medium">
                        Pakai Lagi
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-warning text-3xl font-bold tabular-nums">
                        {itemRecommendationCounts.fix}
                      </span>
                      <span className="text-text-secondary text-[11px] font-medium">Perbaiki</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-danger text-3xl font-bold tabular-nums">
                        {itemRecommendationCounts.replace}
                      </span>
                      <span className="text-text-secondary text-[11px] font-medium">Ganti</span>
                    </div>
                  </div>
                  <span className="text-text-secondary text-xs tabular-nums">
                    Total {itemRecommendationCounts.total} butir · N={analysisData.sample_size_n}
                  </span>
                </CardContent>
              </Card>
            </div>

            {/* Prominent Small Sample Warning Banner (N < 15) */}
            {analysisData.small_sample_warning && (
              <aside
                role="alert"
                data-testid="small-sample-warning-banner"
                className="border-warning/50 bg-warning-bg text-warning-fg flex items-start gap-3 rounded-lg border px-4 py-3 text-sm"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-semibold">
                    Peringatan Sampel Kecil (N = {analysisData.sample_size_n} &lt; 15)
                  </span>
                  <p className="text-xs leading-5">
                    {analysisData.small_sample_warning_message ??
                      "Ukuran sampel kecil (N < 15); interpretasi daya beda (D) dan reliabilitas bersifat indikatif."}
                  </p>
                </div>
              </aside>
            )}
          </section>

          {/* 3 Analysis Tabs inside Elevated Card */}
          <section
            aria-label="Detail analisis hasil ujian"
            className="border-hairline bg-elevated overflow-hidden rounded-lg border"
          >
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="bg-elevated px-6">
                <TabsTrigger value="rekap" className="tabular-nums" data-testid="tab-rekap">
                  Rekap Siswa &amp; Koreksi Esai
                  {resultsData.summary.pending_essay_count > 0
                    ? ` (${resultsData.summary.pending_essay_count} Pending)`
                    : ""}
                </TabsTrigger>
                <TabsTrigger value="ctt" data-testid="tab-ctt">
                  Analisis Butir Soal CTT
                </TabsTrigger>
                <TabsTrigger value="kktp" data-testid="tab-kktp">
                  Remedial &amp; Pengayaan KKTP
                </TabsTrigger>
              </TabsList>

              <TabsContent value="rekap" className="mt-0">
                <RekapEssaysTab
                  results={resultsData.results}
                  totalWeight={resultsData.exam_session.total_weight}
                  selectedAttemptId={gradingAttemptId}
                  onOpenEssayGrading={(attemptId) => setGradingAttemptId(attemptId)}
                />
              </TabsContent>

              <TabsContent value="ctt" className="mt-0">
                <CttItemTable
                  items={analysisData.items_metrics}
                  sampleSizeN={analysisData.sample_size_n}
                />
              </TabsContent>

              <TabsContent value="kktp" className="mt-0">
                <KktpRemedialTab
                  classroomName={resultsData.exam_session.classroom_name}
                  analysis={analysisData}
                  exportingFormat={exportingFormat}
                  onExport={handleExport}
                />
              </TabsContent>
            </Tabs>
          </section>

          {/* Manual Essay Grading Slide-Over Drawer (Zero AI Essay Grading) */}
          <EssayGradingSheet
            open={Boolean(gradingAttemptId)}
            sessionId={selectedSessionId}
            attemptId={gradingAttemptId}
            canGradeEssays={canGradeEssays}
            pendingAttemptIds={pendingEssayAttemptIds}
            onClose={() => setGradingAttemptId(null)}
            onSelectNextAttempt={(nextId) => setGradingAttemptId(nextId)}
            onSaved={(msg) => setActionSuccess(msg)}
          />
        </>
      ) : null}
    </div>
  );
}
