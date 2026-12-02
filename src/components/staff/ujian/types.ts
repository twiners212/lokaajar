import type {
  ExamAttemptStatus,
  ExamProctorActorType,
  ExamProctorEventType,
  ExamSessionStatus,
  StaffRole,
} from "@/db/schema/types";
import type { MonitorParticipantState } from "@/modules/exam-engine/state-machine";

export interface ExamSessionItem {
  id: string;
  exam_event_id: string | null;
  classroom_id: string;
  classroom_name: string | null;
  subject_id: string;
  subject_name: string | null;
  question_bank_id: string | null;
  created_by: string;
  proctor_id: string | null;
  proctor_name: string | null;
  title: string;
  room_label: string | null;
  session_code: string;
  active_token: string | null;
  duration_minutes: number;
  grace_window_sec: number;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  strict_mode: boolean;
  max_strikes: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  show_score_to_student: boolean;
  kktp_threshold: number;
  status: ExamSessionStatus;
  question_count: number;
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExamSessionListResponse {
  exam_sessions: ExamSessionItem[];
}

export interface ExamSessionDetailResponse {
  exam_session: ExamSessionItem;
}

export interface RotateTokenResponse {
  exam_session_id: string;
  active_token: string;
  rotated_at: string;
}

export interface ExamMonitorParticipant {
  student_id: string;
  full_name: string;
  attempt_id: string | null;
  attempt_status: ExamAttemptStatus;
  monitor_state: MonitorParticipantState;
  strike_count: number;
  total_away_seconds: number;
  is_away: boolean;
  last_heartbeat_at: string | null;
  server_started_at: string | null;
  server_ends_at: string | null;
  extra_time_seconds: number;
  submitted_at: string | null;
  needs_action: boolean;
}

export interface ExamMonitorLogItem {
  id: string;
  attempt_id: string;
  student_id: string;
  student_name: string;
  actor_type: ExamProctorActorType;
  event_type: ExamProctorEventType;
  duration_seconds: number | null;
  note: string | null;
  created_at: string;
}

export interface ExamMonitorResponse {
  server_time_utc: string;
  exam_session: {
    id: string;
    title: string;
    room_label: string | null;
    classroom_name: string;
    subject_name: string;
    proctor_name: string | null;
    session_code: string;
    active_token: string | null;
    status: ExamSessionStatus;
    strict_mode: boolean;
    max_strikes: number;
    duration_minutes: number;
    grace_window_sec: number;
  };
  metrics: {
    working: number;
    away: number;
    locked: number;
    poor_signal: number;
    submitted: number;
    not_started: number;
    absent: number;
    total_students: number;
  };
  participants: ExamMonitorParticipant[];
  recent_logs: ExamMonitorLogItem[];
}

export interface ClassroomOption {
  id: string;
  name: string;
  grade_level: number;
  phase: string;
  academic_year_label?: string;
}

export interface SubjectOption {
  id: string;
  code: string;
  name: string;
  default_kktp: string;
}

export interface QuestionBankOption {
  id: string;
  subject_id: string;
  subject_name: string;
  title: string;
  grade_phase: string;
  question_count: number;
}

export interface TenantMemberOption {
  id: string;
  user_id: string;
  name: string;
  email: string;
  roles: StaffRole[];
  is_active: boolean;
}

export const EXAM_SESSION_STATUS_LABELS: Record<ExamSessionStatus, string> = {
  DRAFT: "Draf",
  OPEN: "Aktif",
  CLOSED: "Ditutup",
  ARCHIVED: "Diarsipkan",
};

export const EXAM_SESSION_STATUS_VARIANTS: Record<
  ExamSessionStatus,
  "outline" | "success" | "default" | "warning"
> = {
  DRAFT: "warning",
  OPEN: "success",
  CLOSED: "default",
  ARCHIVED: "outline",
};

export const MONITOR_STATE_LABELS: Record<MonitorParticipantState, string> = {
  working: "Mengerjakan",
  away: "Di Luar Halaman",
  locked: "Terkunci",
  poor_signal: "Sinyal Bermasalah",
  submitted: "Selesai",
  not_started: "Belum Mulai",
  absent: "Tidak Hadir",
};

export const PROCTOR_LOG_EVENT_LABELS: Record<ExamProctorEventType, string> = {
  PAGE_EXIT: "Keluar Halaman",
  LOCKED: "Terkunci (3-Strike)",
  UNLOCKED: "Buka Kunci",
  DEVICE_RESET: "Reset Perangkat",
  EXTRA_TIME: "Tambah Waktu",
  FORCE_SUBMIT: "Kumpulkan Paksa",
  MARKED_ABSENT: "Ditandai Tidak Hadir",
  LATE_CUTOFF: "Melewati Cut-Off",
};

export function formatTimeHms(isoOrDate: string | Date | null): string {
  if (!isoOrDate) return "—";
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDateTimeShort(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function toLocalDatetimeInputValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalDatetimeInputValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}
