import type { AttendanceStatus, GradebookCategory } from "@/db/schema/types";
import type {
  GradebookKktpStatus,
  StudentAttendanceSummary,
} from "@/modules/gradebook-erapor/calculator";
import { ApiClientError } from "../providers";

export interface ClassroomOption {
  id: string;
  academic_year_id: string;
  academic_year_label: string;
  is_current_year: boolean;
  name: string;
  grade_level: string;
  phase: string;
}

export interface SubjectOption {
  id: string;
  code: string;
  name: string;
  default_kktp: string;
}

export interface AcademicYearOption {
  id: string;
  label: string;
  is_current: boolean;
}

export interface GradebookColumnItem {
  id: string;
  classroom_id: string;
  subject_id: string;
  academic_year_id: string;
  semester: 1 | 2;
  category: GradebookCategory;
  title: string;
  weight: number;
  source_exam_session_id: string | null;
  class_average: number | null;
  created_at: string;
  updated_at: string;
}

export interface GradebookCellEntry {
  entry_id: string | null;
  score: number | null;
  notes: string | null;
}

export interface GradebookGridStudentRow {
  student_id: string;
  full_name: string;
  student_number: string | null;
  gender: "L" | "P" | null;
  entries_by_column_id: Record<string, GradebookCellEntry>;
  weighted_average: number | null;
  kktp_status: GradebookKktpStatus;
  competency_description: string;
  attendance_summary: StudentAttendanceSummary;
}

export interface GradebookGridResponse {
  school: {
    id: string;
    name: string;
    npsn: string | null;
    address: string | null;
    principal_name: string | null;
    principal_nip: string | null;
  };
  classroom: {
    id: string;
    name: string;
    grade_level: string;
    phase: string;
    academic_year_id: string;
  };
  subject: {
    id: string;
    code: string;
    name: string;
    default_kktp: number;
  };
  academic_year: {
    id: string;
    label: string;
    active_semester: 1 | 2;
    is_current: boolean;
  };
  semester: 1 | 2;
  kktp_threshold: number;
  columns: GradebookColumnItem[];
  students: GradebookGridStudentRow[];
  summary: {
    total_students: number;
    tuntas_count: number;
    remedial_count: number;
    incomplete_count: number;
    class_average: number | null;
    pass_rate_pct: number | null;
  };
}

export interface PullExamResult {
  column: Omit<GradebookColumnItem, "class_average">;
  exam_session_id: string;
  overwrite: boolean;
  updated_count: number;
  skipped_existing_count: number;
  skipped_student_names: string[];
  total_eligible_attempts: number;
}

export interface AttendanceRecordItem {
  id: string;
  student_id: string;
  full_name: string;
  student_number: string | null;
  status: AttendanceStatus;
  note: string | null;
}

export interface AttendanceSessionItem {
  id: string;
  classroom_id: string;
  subject_id: string | null;
  teacher_id: string;
  session_date: string;
  topic_note: string | null;
  counts: {
    hadir: number;
    sakit: number;
    izin: number;
    alpa: number;
    total: number;
  };
  records: AttendanceRecordItem[];
  created_at: string;
  updated_at: string;
}

export interface AttendanceStudentSummaryItem {
  student_id: string;
  full_name: string;
  student_number: string | null;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total_meetings: number;
  attendance_pct: number | null;
}

export interface AttendanceListResponse {
  classroom: {
    id: string;
    name: string;
    grade_level: string;
    phase: string;
  };
  subject: {
    id: string;
    code: string;
    name: string;
  } | null;
  sessions: AttendanceSessionItem[];
  student_summaries: AttendanceStudentSummaryItem[];
}

export interface UpsertAttendanceResponse {
  created: boolean;
  session: AttendanceSessionItem;
}

export interface UpdateAttendanceResponse {
  session: AttendanceSessionItem;
}

export interface StudentListOption {
  id: string;
  classroom_id: string;
  full_name: string;
  student_number: string | null;
  is_active: boolean;
}

export const GRADEBOOK_CATEGORY_LABELS: Record<GradebookCategory, string> = {
  HARIAN: "Harian",
  TUGAS: "Tugas",
  SUMATIF: "Sumatif",
  PAS: "PAS",
};

export const ATTENDANCE_STATUS_OPTIONS: ReadonlyArray<{
  value: AttendanceStatus;
  shortLabel: string;
  label: string;
}> = [
  { value: "HADIR", shortLabel: "H", label: "Hadir" },
  { value: "SAKIT", shortLabel: "S", label: "Sakit" },
  { value: "IZIN", shortLabel: "I", label: "Izin" },
  { value: "ALPA", shortLabel: "A", label: "Alpa" },
];

export function formatScoreId(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDateId(dateIso: string): string {
  const parsed = new Date(`${dateIso}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function getTodayLocalDateIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Triggers a browser download for `/api/v1/gradebook/export?format=erapor|full`.
 */
export async function downloadGradebookExport(params: {
  classroom_id: string;
  subject_id: string;
  academic_year_id?: string;
  semester?: 1 | 2;
  format: "erapor" | "full" | "full_recap";
  fallbackLabel: string;
}): Promise<void> {
  const query = new URLSearchParams({
    classroom_id: params.classroom_id,
    subject_id: params.subject_id,
    format: params.format,
  });
  if (params.academic_year_id) {
    query.set("academic_year_id", params.academic_year_id);
  }
  if (params.semester) {
    query.set("semester", String(params.semester));
  }

  const response = await fetch(`/api/v1/gradebook/export?${query.toString()}`, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    let message = "Gagal mengekspor Buku Nilai ke format Excel.";
    let code = "EXPORT_FAILED";
    try {
      const errJson = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (errJson?.error?.message) message = errJson.error.message;
      if (errJson?.error?.code) code = errJson.error.code;
    } catch {
      // Response body was not JSON
    }
    throw new ApiClientError(code, message, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const matchUtf = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const matchPlain = disposition.match(/filename="?([^";]+)"?/i);
  const safeBase =
    params.fallbackLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "") || "buku-nilai";
  const resolvedName = matchUtf?.[1]
    ? decodeURIComponent(matchUtf[1])
    : (matchPlain?.[1] ?? `${safeBase}.xlsx`);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = resolvedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
