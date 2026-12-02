"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Info, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError, fetchApiJson } from "../providers";
import {
  formatScoreCompact,
  stripHtmlToText,
  type AttemptEssaysResponse,
  type GradeAttemptEssaysResponse,
} from "./types";

export interface EssayGradingSheetProps {
  open: boolean;
  sessionId: string;
  attemptId: string | null;
  canGradeEssays: boolean;
  pendingAttemptIds: string[];
  onClose: () => void;
  onSelectNextAttempt: (nextAttemptId: string) => void;
  onSaved: (message: string) => void;
}

/**
 * Slide-over manual essay grading drawer (`SCR-09`, `FR-014`).
 * Strictly manual rubric-based scoring (0 AI grading buttons per PRD §5).
 */
export function EssayGradingSheet({
  open,
  sessionId,
  attemptId,
  canGradeEssays,
  pendingAttemptIds,
  onClose,
  onSelectNextAttempt,
  onSaved,
}: EssayGradingSheetProps) {
  const queryClient = useQueryClient();
  const [scoreDrafts, setScoreDrafts] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);

  const essaysQuery = useQuery({
    queryKey: ["attempt-essays", sessionId, attemptId],
    queryFn: () =>
      fetchApiJson<AttemptEssaysResponse>(
        `/api/v1/exam-sessions/${sessionId}/attempts/${attemptId}/essays`
      ),
    enabled: open && Boolean(sessionId) && Boolean(attemptId),
  });

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  React.useEffect(() => {
    setFormError(null);
    const items = essaysQuery.data?.essays ?? [];
    const nextDrafts: Record<string, string> = {};
    for (const item of items) {
      nextDrafts[item.session_question_id] =
        item.score_awarded !== null && item.score_awarded !== undefined
          ? String(item.score_awarded)
          : "";
    }
    setScoreDrafts(nextDrafts);
  }, [essaysQuery.data, attemptId]);

  const gradeMutation = useMutation({
    mutationFn: async (params: {
      scores: Array<{ session_question_id: string; score_awarded: number }>;
      advanceNext: boolean;
    }) => {
      if (!attemptId) {
        throw new Error("Attempt tidak dipilih.");
      }
      const data = await fetchApiJson<GradeAttemptEssaysResponse>(
        `/api/v1/exam-sessions/${sessionId}/attempts/${attemptId}/essays`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scores: params.scores }),
        }
      );
      return { data, advanceNext: params.advanceNext };
    },
    onSuccess: async ({ data, advanceNext }) => {
      setFormError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["exam-session-results", sessionId] }),
        queryClient.invalidateQueries({ queryKey: ["exam-session-analysis", sessionId] }),
        queryClient.invalidateQueries({ queryKey: ["attempt-essays", sessionId, attemptId] }),
      ]);

      const studentLabel = essaysQuery.data?.attempt.student_name ?? "Siswa";
      const scoreSummary =
        data.attempt.final_score_100 !== null
          ? `Nilai akhir: ${formatScoreCompact(data.attempt.final_score_100)}`
          : `Skor esai: ${formatScoreCompact(data.attempt.manual_essay_score)}`;
      onSaved(`Koreksi esai ${studentLabel} tersimpan (${scoreSummary}).`);

      if (advanceNext && attemptId) {
        const remaining = pendingAttemptIds.filter((id) => id !== attemptId);
        const nextId = remaining[0];
        if (nextId) {
          onSelectNextAttempt(nextId);
          return;
        }
      }
      onClose();
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan skor koreksi esai."
      );
    },
  });

  if (!open || !attemptId) return null;

  const essays = essaysQuery.data?.essays ?? [];
  const attempt = essaysQuery.data?.attempt;
  const currentPendingIndex = pendingAttemptIds.indexOf(attemptId);
  const nextPendingId = pendingAttemptIds.find((id) => id !== attemptId) ?? null;

  const handleSave = (advanceNext: boolean) => {
    setFormError(null);
    if (essays.length === 0) return;

    const payloadScores: Array<{ session_question_id: string; score_awarded: number }> = [];
    for (const item of essays) {
      const raw = (scoreDrafts[item.session_question_id] ?? "").trim();
      if (raw === "") {
        setFormError(`Skor butir #${item.order_index} wajib diisi (0–${item.weight}).`);
        return;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > item.weight) {
        setFormError(`Skor butir #${item.order_index} harus di antara 0 sampai ${item.weight}.`);
        return;
      }
      payloadScores.push({
        session_question_id: item.session_question_id,
        score_awarded: Math.round(parsed * 100) / 100,
      });
    }

    gradeMutation.mutate({ scores: payloadScores, advanceNext });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Panel Koreksi Esai Manual"
        data-testid="essay-grading-drawer"
        className="border-hairline bg-elevated text-text-primary relative z-10 flex h-full w-full max-w-xl flex-col border-l shadow-lg"
      >
        {/* Drawer Header */}
        <header className="border-hairline flex items-start justify-between gap-3 border-b px-6 py-4">
          <div className="flex flex-col gap-1">
            <span className="text-brand text-xs font-semibold tabular-nums">
              Koreksi Esai Manual
              {currentPendingIndex >= 0
                ? ` · ${currentPendingIndex + 1} dari ${pendingAttemptIds.length} Pending`
                : ""}
            </span>
            <h2 className="text-text-primary text-lg font-semibold">
              {attempt ? attempt.student_name : "Memuat data siswa..."}
              {attempt?.student_number ? (
                <span className="text-text-secondary ml-2 text-xs font-normal tabular-nums">
                  (NIS: {attempt.student_number})
                </span>
              ) : null}
            </h2>
            {attempt && (
              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                <Badge variant="outline">
                  Skor Objektif: {formatScoreCompact(attempt.auto_score)}
                </Badge>
                <Badge
                  variant={attempt.essay_review_status === "COMPLETED" ? "success" : "warning"}
                >
                  {attempt.essay_review_status === "COMPLETED"
                    ? "Esai Selesai Dinilai"
                    : "Menunggu Koreksi"}
                </Badge>
              </div>
            )}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            aria-label="Tutup panel koreksi esai"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </header>

        {/* Drawer Body */}
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          {!canGradeEssays && (
            <div className="border-hairline bg-info-bg text-info-fg flex items-start gap-2 rounded-md border p-3 text-xs leading-5">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Penyimpanan skor esai manual hanya tersedia dalam peran <strong>Guru</strong>.
                Gunakan pemilih peran di bilah atas untuk beralih ke Guru.
              </p>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="border-danger bg-danger-bg text-danger-fg rounded-md border px-3.5 py-2.5 text-sm"
            >
              {formError}
            </div>
          )}

          {essaysQuery.isLoading ? (
            <p className="text-text-secondary py-8 text-center text-sm">
              Memuat jawaban esai siswa...
            </p>
          ) : essaysQuery.isError ? (
            <div className="border-danger bg-danger-bg text-danger-fg rounded-md border p-4 text-sm">
              {essaysQuery.error instanceof ApiClientError
                ? essaysQuery.error.message
                : "Gagal memuat daftar esai siswa."}
            </div>
          ) : essays.length === 0 ? (
            <p className="text-text-secondary py-8 text-center text-sm">
              Sesi ujian ini tidak memiliki butir soal bertipe Esai.
            </p>
          ) : (
            essays.map((item) => {
              const inputId = `essay-score-${item.session_question_id}`;
              const cleanStem = stripHtmlToText(item.stem_html);
              return (
                <section
                  key={item.session_question_id}
                  className="border-hairline bg-subtle/40 flex flex-col gap-3 rounded-lg border p-4"
                  data-testid={`essay-item-${item.order_index}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-brand text-xs font-semibold tabular-nums">
                        Butir #{item.order_index} · {item.topic_tag}
                      </span>
                      <p className="text-text-primary text-sm leading-relaxed font-medium">
                        {cleanStem}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0 tabular-nums">
                      Maks {item.weight} poin
                    </Badge>
                  </div>

                  {/* Student Answer */}
                  <div className="border-hairline bg-elevated flex flex-col gap-1 rounded-md border p-3">
                    <span className="text-text-secondary text-xs font-medium">Jawaban Siswa:</span>
                    {item.is_answered ? (
                      <p className="text-text-primary text-sm leading-relaxed whitespace-pre-wrap">
                        {item.student_answer_text}
                      </p>
                    ) : (
                      <p className="text-text-secondary text-sm italic">
                        Siswa tidak mengisi jawaban pada butir ini.
                      </p>
                    )}
                  </div>

                  {/* Rubric & Reference Answer */}
                  {(item.rubric_text || item.sample_answer) && (
                    <div className="border-hairline bg-elevated/70 flex flex-col gap-2 rounded-md border p-3 text-xs">
                      {item.rubric_text && (
                        <div>
                          <span className="text-text-primary font-semibold">
                            Rubrik Penilaian Guru:
                          </span>
                          <p className="text-text-secondary mt-0.5 leading-5 whitespace-pre-wrap">
                            {item.rubric_text}
                          </p>
                        </div>
                      )}
                      {item.sample_answer && (
                        <div className="border-hairline border-t pt-2">
                          <span className="text-text-primary font-semibold">
                            Contoh Jawaban Acuan:
                          </span>
                          <p className="text-text-secondary mt-0.5 leading-5 whitespace-pre-wrap">
                            {item.sample_answer}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Numeric Score Input */}
                  <div className="border-hairline flex items-center justify-between gap-3 border-t pt-3">
                    <Label htmlFor={inputId} className="text-sm font-semibold">
                      Skor Butir #{item.order_index} (0–{item.weight})
                    </Label>
                    <Input
                      id={inputId}
                      type="number"
                      min={0}
                      max={item.weight}
                      step="0.5"
                      disabled={!canGradeEssays || gradeMutation.isPending}
                      value={scoreDrafts[item.session_question_id] ?? ""}
                      onChange={(e) =>
                        setScoreDrafts((prev) => ({
                          ...prev,
                          [item.session_question_id]: e.target.value,
                        }))
                      }
                      className="w-28 text-right text-base font-semibold tabular-nums"
                      data-testid={`essay-score-input-${item.order_index}`}
                    />
                  </div>
                </section>
              );
            })
          )}
        </div>

        {/* Drawer Footer */}
        <footer className="border-hairline bg-elevated flex flex-wrap items-center justify-between gap-2 border-t px-6 py-4">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={gradeMutation.isPending}
          >
            Tutup
          </Button>

          {canGradeEssays && essays.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={nextPendingId ? "secondary" : "default"}
                disabled={gradeMutation.isPending}
                onClick={() => handleSave(false)}
                data-testid="save-essay-scores-btn"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{gradeMutation.isPending ? "Menyimpan..." : "Simpan Skor"}</span>
              </Button>

              {nextPendingId && (
                <Button
                  type="button"
                  disabled={gradeMutation.isPending}
                  onClick={() => handleSave(true)}
                  data-testid="save-and-next-essay-btn"
                >
                  <span>Simpan &amp; Lanjut Siswa Berikutnya</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
        </footer>
      </aside>
    </div>
  );
}
