"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Edit3, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ExamItemMetricJson, ItemRecommendation } from "@/db/schema/types";
import {
  DIFFICULTY_LABELS,
  formatDecimalId,
  formatScoreCompact,
  getDiscriminationLabel,
  QUESTION_TYPE_LABELS,
  RECOMMENDATION_LABELS,
} from "./types";

export interface CttItemTableProps {
  items: ExamItemMetricJson[];
  sampleSizeN: number;
}

const RECOMMENDATION_VARIANTS: Record<ItemRecommendation, "success" | "warning" | "danger"> = {
  REUSE: "success",
  FIX: "warning",
  REPLACE: "danger",
};

/**
 * Tab 2: Dense Classical Test Theory (CTT) Item Analysis table (`SCR-09`, `FR-014`).
 */
export function CttItemTable({ items, sampleSizeN }: CttItemTableProps) {
  const [recommendationFilter, setRecommendationFilter] = React.useState<string>("ALL");

  const filteredItems = React.useMemo(() => {
    if (recommendationFilter === "ALL") return items;
    return items.filter((item) => item.recommendation === recommendationFilter);
  }, [items, recommendationFilter]);

  return (
    <div className="flex flex-col">
      {/* Filter Header */}
      <div className="border-hairline flex flex-col justify-between gap-3 border-b px-6 py-4 sm:flex-row sm:items-center">
        <div className="text-text-secondary text-xs tabular-nums">
          Total {items.length} butir soal dianalisis dari{" "}
          <strong className="text-text-primary">{sampleSizeN}</strong> peserta yang mengumpulkan.
        </div>

        <Select
          aria-label="Filter rekomendasi butir soal"
          value={recommendationFilter}
          onChange={(e) => setRecommendationFilter(e.target.value)}
          className="min-h-11 w-full sm:min-h-10 sm:w-56"
        >
          <option value="ALL">Semua Rekomendasi ({items.length})</option>
          <option value="REUSE">
            Pakai Lagi ({items.filter((i) => i.recommendation === "REUSE").length})
          </option>
          <option value="FIX">
            Perbaiki ({items.filter((i) => i.recommendation === "FIX").length})
          </option>
          <option value="REPLACE">
            Ganti ({items.filter((i) => i.recommendation === "REPLACE").length})
          </option>
        </Select>
      </div>

      {filteredItems.length === 0 ? (
        <div className="text-text-secondary px-6 py-10 text-center text-sm">
          {items.length === 0
            ? "Belum ada butir soal terkunci pada sesi ujian ini."
            : "Tidak ada butir soal yang sesuai dengan filter rekomendasi."}
        </div>
      ) : (
        <>
          <div className="border-hairline bg-subtle/50 text-text-secondary flex items-center justify-between gap-2 border-b px-4 py-2 text-xs md:hidden">
            <span>Geser tabel ke kanan untuk melihat P, D, sebaran opsi, &amp; rekomendasi.</span>
            <span aria-hidden="true" className="text-brand font-semibold whitespace-nowrap">
              Geser →
            </span>
          </div>
          <Table className="rounded-none border-x-0 border-b-0">
            <TableHeader>
              <TableRow>
                <TableHead className="border-hairline bg-subtle sticky left-0 z-10 w-12 max-w-12 min-w-12 border-r px-2 text-center">
                  No
                </TableHead>
                <TableHead className="border-hairline bg-subtle sticky left-12 z-10 max-w-[190px] min-w-[148px] border-r sm:max-w-none">
                  Topik &amp; Tipe
                </TableHead>
                <TableHead className="whitespace-nowrap">Tingkat Kesukaran (P)</TableHead>
                <TableHead className="whitespace-nowrap">Daya Beda (D)</TableHead>
                <TableHead>Sebaran Opsi / Pengecoh</TableHead>
                <TableHead className="text-right whitespace-nowrap">Rekomendasi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredItems.map((item) => {
                const discLabel = getDiscriminationLabel(
                  item.discrimination_category,
                  item.discrimination_d
                );
                const discColorClass =
                  item.discrimination_category === "BAIK"
                    ? "text-text-primary"
                    : item.discrimination_category === "CUKUP"
                      ? "text-warning-fg font-medium"
                      : "text-danger-fg font-semibold";
                const diffColorClass =
                  item.difficulty_p < 0.2 || item.difficulty_p > 0.8
                    ? "text-danger-fg font-medium"
                    : "text-text-primary";

                return (
                  <TableRow
                    key={item.session_question_id}
                    data-testid={`ctt-item-row-${item.order_index}`}
                  >
                    <TableCell className="border-hairline bg-elevated sticky left-0 z-10 w-12 max-w-12 min-w-12 border-r px-2 text-center font-semibold tabular-nums">
                      {String(item.order_index).padStart(2, "0")}
                    </TableCell>

                    <TableCell className="border-hairline bg-elevated sticky left-12 z-10 max-w-[190px] min-w-[148px] border-r sm:max-w-none">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-text-primary font-semibold">{item.topic_tag}</span>
                          <Badge variant="outline">
                            {QUESTION_TYPE_LABELS[item.question_type]}
                          </Badge>
                          <span className="text-text-secondary text-xs tabular-nums">
                            Bobot {formatScoreCompact(item.weight)}
                          </span>
                        </div>
                        {item.recommendation_reasons.length > 0 && (
                          <p className="text-text-secondary text-xs leading-4">
                            {item.recommendation_reasons.join(" ")}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className={`whitespace-nowrap tabular-nums ${diffColorClass}`}>
                      {formatDecimalId(item.difficulty_p, 2)} (
                      {DIFFICULTY_LABELS[item.difficulty_category]})
                    </TableCell>

                    <TableCell className={`whitespace-nowrap tabular-nums ${discColorClass}`}>
                      {formatDecimalId(item.discrimination_d, 2)} ({discLabel})
                    </TableCell>

                    <TableCell>
                      {item.question_type === "MCQ" && item.distractors ? (
                        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          {item.distractors.map((dist) => {
                            const isIneffective =
                              !dist.is_correct && dist.is_effective_distractor === false;
                            return (
                              <span
                                key={dist.key}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
                                  dist.is_correct
                                    ? "border-success/30 bg-success-bg text-success-fg font-semibold"
                                    : isIneffective
                                      ? "border-warning/40 bg-warning-bg text-warning-fg"
                                      : "border-hairline bg-subtle text-text-primary"
                                }`}
                                title={
                                  dist.is_correct
                                    ? `Kunci benar (${dist.count} siswa)`
                                    : isIneffective
                                      ? `Pengecoh kurang efektif (< 5%): dipilih ${dist.count} siswa`
                                      : `Dipilih ${dist.count} siswa`
                                }
                              >
                                <span>
                                  {dist.key}:{formatScoreCompact(dist.selection_pct)}%
                                  {dist.is_correct ? "*" : ""}
                                </span>
                                {isIneffective && (
                                  <span className="text-[10px] font-semibold">(&lt;5%)</span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-text-secondary text-xs tabular-nums">
                          Tidak dijawab: {formatScoreCompact(item.unanswered_pct)}% (
                          {item.unanswered_count} siswa)
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right whitespace-nowrap">
                      <Badge variant={RECOMMENDATION_VARIANTS[item.recommendation]}>
                        {item.recommendation === "REUSE" && (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        )}
                        {item.recommendation === "FIX" && (
                          <Edit3 className="h-3 w-3" aria-hidden="true" />
                        )}
                        {item.recommendation === "REPLACE" && (
                          <span className="inline-flex items-center">
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                        <span>{RECOMMENDATION_LABELS[item.recommendation]}</span>
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}

      {/* Legend Footer */}
      <footer className="border-hairline bg-subtle text-text-secondary flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3 text-xs tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle className="text-warning h-3.5 w-3.5" aria-hidden="true" />
          Tanda * menunjukkan kunci jawaban PG · Pengecoh dengan sebaran &lt; 5% ditandai kuning
        </span>
        <span>Standar CTT: P ideal 0,30–0,70 · D baik ≥ 0,30 · Pengecoh efektif ≥ 5%</span>
      </footer>
    </div>
  );
}
