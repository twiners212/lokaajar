"use client";

import * as React from "react";
import { CheckCircle2, ClipboardEdit, Clock, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatScoreCompact, type StudentResultKktpStatus, type StudentResultRow } from "./types";

export interface RekapEssaysTabProps {
  results: StudentResultRow[];
  totalWeight: number;
  selectedAttemptId: string | null;
  onOpenEssayGrading: (attemptId: string) => void;
}

const KKTP_STATUS_LABELS: Record<StudentResultKktpStatus, string> = {
  TUNTAS: "TUNTAS",
  REMEDIAL: "REMEDIAL",
  PENDING_ESSAY: "Menunggu Koreksi",
  NOT_SUBMITTED: "Belum Selesai",
};

const KKTP_STATUS_VARIANTS: Record<
  StudentResultKktpStatus,
  "success" | "danger" | "warning" | "outline"
> = {
  TUNTAS: "success",
  REMEDIAL: "danger",
  PENDING_ESSAY: "warning",
  NOT_SUBMITTED: "outline",
};

/**
 * Tab 1: Rekap Siswa & Koreksi Esai (`SCR-09`, `FR-014`).
 */
export function RekapEssaysTab({
  results,
  totalWeight,
  selectedAttemptId,
  onOpenEssayGrading,
}: RekapEssaysTabProps) {
  const [searchTerm, setSearchTerm] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");

  const filteredRows = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return results.filter((row) => {
      if (statusFilter === "PENDING_ESSAY" && row.essay_review_status !== "PENDING") {
        return false;
      }
      if (statusFilter === "TUNTAS" && row.kktp_status !== "TUNTAS") {
        return false;
      }
      if (statusFilter === "REMEDIAL" && row.kktp_status !== "REMEDIAL") {
        return false;
      }
      if (!q) return true;
      return (
        row.full_name.toLowerCase().includes(q) ||
        (row.student_number?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [results, searchTerm, statusFilter]);

  return (
    <div className="flex flex-col gap-4">
      {/* Filter Controls */}
      <div className="flex flex-col justify-between gap-3 px-6 pt-4 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama atau NIS siswa..."
            aria-label="Cari peserta ujian"
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Filter status ketuntasan siswa"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-52"
          >
            <option value="ALL">Semua Peserta ({results.length})</option>
            <option value="PENDING_ESSAY">Menunggu Koreksi Esai</option>
            <option value="TUNTAS">Tuntas KKTP</option>
            <option value="REMEDIAL">Perlu Remedial</option>
          </Select>
        </div>
      </div>

      {/* Student Results Table */}
      {filteredRows.length === 0 ? (
        <div className="text-text-secondary px-6 py-10 text-center text-sm">
          {results.length === 0
            ? "Belum ada peserta ujian pada kelas sesi ini."
            : "Tidak ada siswa yang sesuai dengan filter."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="rounded-none border-x-0 border-b-0">
            <TableHeader>
              <TableRow>
                <TableHead>Nama Peserta</TableHead>
                <TableHead className="text-right">Skor Objektif</TableHead>
                <TableHead className="text-right">Skor Esai Manual</TableHead>
                <TableHead className="text-right">Nilai Akhir (0–100)</TableHead>
                <TableHead>Status KKTP</TableHead>
                <TableHead className="text-right">Pelanggaran</TableHead>
                <TableHead className="text-right">Koreksi Esai</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRows.map((row) => {
                const isSelected = Boolean(
                  selectedAttemptId && row.attempt_id === selectedAttemptId
                );
                const canOpenEssayDrawer =
                  row.status === "SUBMITTED" &&
                  row.attempt_id !== null &&
                  row.essay_review_status !== "NOT_REQUIRED";

                return (
                  <TableRow
                    key={row.student_id}
                    className={isSelected ? "bg-brand-tint/50" : undefined}
                    data-testid={`rekap-student-row-${row.student_id}`}
                  >
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-text-primary font-semibold">{row.full_name}</span>
                        <span className="text-text-secondary text-xs tabular-nums">
                          {row.student_number ? `NIS ${row.student_number}` : "Tanpa NIS"}
                          {row.status === "ABSENT" ? " · Tidak Hadir" : ""}
                          {row.status === "IN_PROGRESS" ? " · Sedang Mengerjakan" : ""}
                          {row.status === "LOCKED" ? " · Terkunci" : ""}
                          {row.status === "NOT_STARTED" ? " · Belum Mulai" : ""}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      {row.auto_score !== null ? (
                        <span>
                          {formatScoreCompact(row.auto_score)}
                          {totalWeight > 0 ? (
                            <span className="text-text-secondary text-xs">
                              {" "}
                              / {formatScoreCompact(totalWeight)}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      {row.essay_review_status === "NOT_REQUIRED" ? (
                        <span className="text-text-secondary text-xs">Tanpa Esai</span>
                      ) : row.essay_review_status === "PENDING" ? (
                        <Badge variant="warning">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>Pending</span>
                        </Badge>
                      ) : (
                        <span className="font-medium">
                          {formatScoreCompact(row.manual_essay_score)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right text-base font-semibold tabular-nums">
                      {row.final_score_100 !== null ? formatScoreCompact(row.final_score_100) : "—"}
                    </TableCell>

                    <TableCell>
                      <Badge variant={KKTP_STATUS_VARIANTS[row.kktp_status]}>
                        {row.kktp_status === "TUNTAS" && (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{KKTP_STATUS_LABELS[row.kktp_status]}</span>
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      <span
                        className={
                          row.strike_count >= 3
                            ? "text-danger-fg font-semibold"
                            : row.strike_count > 0
                              ? "text-warning-fg font-medium"
                              : "text-text-secondary"
                        }
                      >
                        {row.strike_count}x · {row.total_away_seconds} dtk
                      </span>
                    </TableCell>

                    <TableCell className="text-right whitespace-nowrap">
                      {canOpenEssayDrawer && row.attempt_id ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={row.essay_review_status === "PENDING" ? "default" : "secondary"}
                          onClick={() => onOpenEssayGrading(row.attempt_id!)}
                          data-testid={`grade-essay-btn-${row.attempt_id}`}
                        >
                          <ClipboardEdit className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {row.essay_review_status === "PENDING"
                              ? "Koreksi Esai"
                              : "Lihat / Ubah"}
                          </span>
                        </Button>
                      ) : (
                        <span className="text-text-secondary text-xs">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
