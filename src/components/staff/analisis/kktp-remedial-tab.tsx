"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, FileSpreadsheet, FileText, Info, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatScoreCompact, type ExamAnalysisPayload } from "./types";

export interface KktpRemedialTabProps {
  classroomName: string;
  analysis: ExamAnalysisPayload;
  exportingFormat: "pdf" | "xlsx" | null;
  onExport: (format: "pdf" | "xlsx") => void;
}

/**
 * Tab 3: Remedial & Pengayaan KKTP grouping and export actions (`SCR-09`, `FR-014`).
 */
export function KktpRemedialTab({
  classroomName,
  analysis,
  exportingFormat,
  onExport,
}: KktpRemedialTabProps) {
  const { topic_mastery: mastery } = analysis;
  const kktpLabel = formatScoreCompact(mastery.kktp_threshold);

  return (
    <div className="flex flex-col">
      {/* Top Action Bar inside Tab */}
      <div className="border-hairline bg-subtle/50 flex flex-col justify-between gap-3 border-b px-6 py-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-text-primary text-base font-semibold tabular-nums">
            Pemetaan Ketuntasan KKTP {kktpLabel} — {classroomName}
          </h2>
          <p className="text-text-secondary text-xs tabular-nums">
            {mastery.remedial_students.length} siswa dijadwalkan remedial terarah ·{" "}
            {mastery.tuntas_students.length} siswa tuntas dan siap pengayaan
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={exportingFormat !== null}
            onClick={() => onExport("xlsx")}
            data-testid="kktp-export-xlsx-btn"
          >
            <FileSpreadsheet className="text-success h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "xlsx" ? "Menyiapkan..." : "Ekspor Excel"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={exportingFormat !== null}
            onClick={() => onExport("pdf")}
            data-testid="kktp-export-pdf-btn"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "pdf" ? "Menyiapkan..." : "Unduh PDF Berkop"}</span>
          </Button>
        </div>
      </div>

      {/* Pending Essays Reminder if any */}
      {mastery.pending_essay_students.length > 0 && (
        <div className="border-hairline bg-warning-bg text-warning-fg mx-6 mt-5 flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs leading-5">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Masih terdapat <strong>{mastery.pending_essay_students.length} siswa</strong> yang
            menunggu koreksi esai manual (
            {mastery.pending_essay_students.map((s) => s.full_name).join(", ")}). Selesaikan koreksi
            pada tab <em>Rekap Siswa &amp; Koreksi Esai</em> agar pengelompokan KKTP lengkap.
          </p>
        </div>
      )}

      {/* Topic Mastery Summary Pills */}
      {mastery.topics.length > 0 && (
        <div className="border-hairline border-b px-6 py-4">
          <h3 className="text-text-secondary mb-2.5 text-xs font-semibold tracking-wide uppercase">
            Penguasaan per Topik
          </h3>
          <div className="flex flex-wrap gap-2">
            {mastery.topics.map((topic) => (
              <div
                key={topic.topic_tag}
                className="border-hairline bg-subtle/40 flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs tabular-nums"
              >
                <span className="text-text-primary font-semibold">{topic.topic_tag}</span>
                <span className="text-text-secondary">
                  {topic.avg_mastery_pct !== null
                    ? `${formatScoreCompact(topic.avg_mastery_pct)}%`
                    : "—"}
                </span>
                <Badge
                  variant={
                    topic.remedial_student_count > topic.mastered_student_count
                      ? "danger"
                      : "success"
                  }
                >
                  {topic.mastered_student_count} Tuntas · {topic.remedial_student_count} Remedial
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Two Structured Columns: Remedial vs Tuntas/Pengayaan */}
      <div className="grid grid-cols-1 items-start gap-6 p-6 lg:grid-cols-2">
        {/* Remedial Group */}
        <section
          aria-label="Daftar siswa perlu remedial"
          className="border-hairline overflow-hidden rounded-lg border"
        >
          <div className="border-danger bg-danger-bg text-danger-fg flex items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold tabular-nums">
                Perlu Remedial (&lt; KKTP {kktpLabel} — {mastery.remedial_students.length} Siswa)
              </h3>
            </div>
          </div>

          {mastery.remedial_students.length === 0 ? (
            <div className="text-text-secondary bg-elevated px-4 py-8 text-center text-xs">
              Tidak ada siswa dalam kategori remedial untuk nilai yang sudah final.
            </div>
          ) : (
            <ul className="divide-hairline bg-elevated divide-y">
              {mastery.remedial_students.map((student) => (
                <li
                  key={student.attempt_id}
                  className="flex items-start justify-between gap-3 px-4 py-3.5"
                  data-testid={`remedial-student-${student.student_id}`}
                >
                  <div className="flex flex-col gap-1.5">
                    <div>
                      <span className="text-text-primary text-sm font-semibold">
                        {student.full_name}
                      </span>
                      {student.student_number && (
                        <span className="text-text-secondary ml-2 text-xs tabular-nums">
                          NIS {student.student_number}
                        </span>
                      )}
                    </div>
                    {student.unmastered_topics.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-text-secondary text-[11px]">
                          Topik belum dikuasai:
                        </span>
                        {student.unmastered_topics.map((topic) => (
                          <Badge key={topic} variant="danger">
                            {topic}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-text-secondary text-xs">
                        Skor gabungan di bawah KKTP {kktpLabel}.
                      </span>
                    )}
                  </div>
                  <span className="text-danger-fg shrink-0 text-lg font-bold tabular-nums">
                    {formatScoreCompact(student.final_score_100)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Tuntas / Pengayaan Group */}
        <section
          aria-label="Daftar siswa tuntas dan pengayaan"
          className="border-hairline overflow-hidden rounded-lg border"
        >
          <div className="border-success bg-success-bg text-success-fg flex items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold tabular-nums">
                Tuntas / Pengayaan (≥ KKTP {kktpLabel} — {mastery.tuntas_students.length} Siswa)
              </h3>
            </div>
          </div>

          <div className="border-hairline bg-brand-tint/60 text-text-primary flex items-start gap-2.5 border-b px-4 py-3 text-xs leading-5">
            <Sparkles className="text-brand mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              <strong>Pengayaan:</strong> Siswa tuntas dapat diberikan soal tantangan HOTS atau
              proyek pendalaman pada topik yang nilainya paling tinggi.
            </p>
          </div>

          {mastery.tuntas_students.length === 0 ? (
            <div className="text-text-secondary bg-elevated px-4 py-8 text-center text-xs">
              Belum ada siswa yang mencapai ambang ketuntasan KKTP {kktpLabel}.
            </div>
          ) : (
            <ul className="divide-hairline bg-elevated divide-y">
              {mastery.tuntas_students.map((student) => (
                <li
                  key={student.attempt_id}
                  className="flex items-start justify-between gap-3 px-4 py-3.5"
                  data-testid={`tuntas-student-${student.student_id}`}
                >
                  <div className="flex flex-col gap-1">
                    <div>
                      <span className="text-text-primary text-sm font-semibold">
                        {student.full_name}
                      </span>
                      {student.student_number && (
                        <span className="text-text-secondary ml-2 text-xs tabular-nums">
                          NIS {student.student_number}
                        </span>
                      )}
                    </div>
                    {student.unmastered_topics.length === 0 ? (
                      <span className="text-success-fg text-xs font-medium">
                        Seluruh topik tuntas · Siap pengayaan
                      </span>
                    ) : (
                      <span className="text-text-secondary text-xs">
                        Tuntas KKTP · Penguatan topik: {student.unmastered_topics.join(", ")}
                      </span>
                    )}
                  </div>
                  <span className="text-success-fg shrink-0 text-lg font-bold tabular-nums">
                    {formatScoreCompact(student.final_score_100)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
