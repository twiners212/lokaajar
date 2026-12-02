import type { AttendanceStatus } from "../../db/schema/types";

export type GradebookKktpStatus = "TUNTAS" | "REMEDIAL" | "BELUM_LENGKAP";

export interface GradebookWeightedColumnInput {
  id: string;
  weight: number;
}

export interface GradebookWeightedAverageResult {
  weighted_average: number | null;
  scored_column_count: number;
  total_column_count: number;
  kktp_status: GradebookKktpStatus;
}

export interface StudentAttendanceSummary {
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total_meetings: number;
  attendance_pct: number | null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes deterministic weighted average (`0–100`) and KKTP status (`TUNTAS` | `REMEDIAL` | `BELUM_LENGKAP`).
 * Uses active weight sum over non-null cells; `kktp_status` is `BELUM_LENGKAP` if any column lacks a score.
 */
export function computeStudentWeightedGrade(params: {
  columns: readonly GradebookWeightedColumnInput[];
  scoresByColumnId: ReadonlyMap<string, number | null>;
  kktpThreshold: number;
}): GradebookWeightedAverageResult {
  const { columns, scoresByColumnId, kktpThreshold } = params;
  const totalCount = columns.length;

  if (totalCount === 0) {
    return {
      weighted_average: null,
      scored_column_count: 0,
      total_column_count: 0,
      kktp_status: "BELUM_LENGKAP",
    };
  }

  let weightedSum = 0;
  let activeWeightSum = 0;
  let scoredCount = 0;

  for (const col of columns) {
    const score = scoresByColumnId.get(col.id);
    if (score === null || score === undefined || !Number.isFinite(score)) {
      continue;
    }
    const weight = col.weight > 0 && Number.isFinite(col.weight) ? col.weight : 1;
    weightedSum += score * weight;
    activeWeightSum += weight;
    scoredCount += 1;
  }

  if (scoredCount === 0 || activeWeightSum <= 0) {
    return {
      weighted_average: null,
      scored_column_count: 0,
      total_column_count: totalCount,
      kktp_status: "BELUM_LENGKAP",
    };
  }

  const weightedAverage = round2(weightedSum / activeWeightSum);

  if (scoredCount < totalCount) {
    return {
      weighted_average: weightedAverage,
      scored_column_count: scoredCount,
      total_column_count: totalCount,
      kktp_status: "BELUM_LENGKAP",
    };
  }

  const kktpStatus: GradebookKktpStatus =
    weightedAverage >= round2(kktpThreshold) ? "TUNTAS" : "REMEDIAL";

  return {
    weighted_average: weightedAverage,
    scored_column_count: scoredCount,
    total_column_count: totalCount,
    kktp_status: kktpStatus,
  };
}

/**
 * Generates deterministic Indonesian e-Rapor competency narrative (`0` AI calls).
 * Incorporates linked CTT mastered/unmastered topics when available.
 */
export function generateCompetencyDescription(params: {
  subjectName: string;
  finalScore: number | null;
  kktpThreshold: number;
  kktpStatus: GradebookKktpStatus;
  masteredTopics?: readonly string[];
  unmasteredTopics?: readonly string[];
}): string {
  const {
    subjectName,
    finalScore,
    kktpThreshold,
    kktpStatus,
    masteredTopics = [],
    unmasteredTopics = [],
  } = params;

  const subject = subjectName.trim() || "Mata Pelajaran";
  const kktpLabel = round2(kktpThreshold).toString();
  const cleanMastered = masteredTopics.map((t) => t.trim()).filter((t) => t.length > 0);
  const cleanUnmastered = unmasteredTopics.map((t) => t.trim()).filter((t) => t.length > 0);

  if (finalScore === null || !Number.isFinite(finalScore)) {
    return `Komponen nilai pada mata pelajaran ${subject} belum terisi; lengkapi nilai untuk menghasilkan deskripsi capaian kompetensi e-Rapor.`;
  }

  const scoreLabel = round2(finalScore).toFixed(2);

  if (kktpStatus === "BELUM_LENGKAP") {
    return `Capaian sementara pada mata pelajaran ${subject} memperoleh skor ${scoreLabel} (KKTP ${kktpLabel}); masih terdapat komponen penilaian yang belum lengkap.`;
  }

  if (kktpStatus === "TUNTAS") {
    const masteredClause =
      cleanMastered.length > 0
        ? ` khususnya pada materi ${cleanMastered.slice(0, 3).join(", ")}`
        : "";
    if (finalScore >= 90) {
      return `Menunjukkan penguasaan sangat baik dan tuntas pada mata pelajaran ${subject}${masteredClause} dengan nilai akhir ${scoreLabel} (melampaui KKTP ${kktpLabel}).`;
    }
    return `Menunjukkan penguasaan baik dan tuntas pada mata pelajaran ${subject}${masteredClause} dengan nilai akhir ${scoreLabel} (memenuhi KKTP ${kktpLabel}).`;
  }

  const remedialClause =
    cleanUnmastered.length > 0
      ? ` terutama pada materi ${cleanUnmastered.slice(0, 3).join(", ")}`
      : "";
  return `Memerlukan pendampingan dan program remedial pada mata pelajaran ${subject}${remedialClause} dengan nilai akhir ${scoreLabel} (di bawah KKTP ${kktpLabel}).`;
}

/**
 * Computes deterministic attendance counts and semester attendance percentage (`hadir / total * 100`).
 */
export function computeAttendanceSummary(
  statuses: readonly AttendanceStatus[]
): StudentAttendanceSummary {
  let hadir = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;

  for (const status of statuses) {
    if (status === "HADIR") hadir += 1;
    else if (status === "SAKIT") sakit += 1;
    else if (status === "IZIN") izin += 1;
    else if (status === "ALPA") alpa += 1;
  }

  const totalMeetings = hadir + sakit + izin + alpa;
  const attendancePct = totalMeetings > 0 ? round2((hadir / totalMeetings) * 100) : null;

  return {
    hadir,
    sakit,
    izin,
    alpa,
    total_meetings: totalMeetings,
    attendance_pct: attendancePct,
  };
}
