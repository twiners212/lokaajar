"use client";

import * as React from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Copy,
  FileText,
  Info,
  Lock,
  MonitorCheck,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Checkbox } from "@/components/ui/checkbox";
import { EXAM_EVENT_STATUSES, type ExamEventStatus } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import {
  EXAM_SESSION_STATUS_LABELS,
  EXAM_SESSION_STATUS_VARIANTS,
  formatDateTimeShort,
  fromLocalDatetimeInputValue,
  toLocalDatetimeInputValue,
  type ClassroomOption,
  type ExamSessionDetailResponse,
  type ExamSessionItem,
  type ExamSessionListResponse,
  type QuestionBankOption,
  type RotateTokenResponse,
  type SubjectOption,
  type TenantMemberOption,
} from "./types";

type ExamPrintDoc = "participant_cards" | "attendance_sheet" | "minutes_berita_acara";

interface ExamEventItem {
  id: string;
  academic_year_id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: ExamEventStatus;
  created_at: string;
  updated_at: string;
}

interface ExamEventListResponse {
  exam_events: ExamEventItem[];
}

interface ExamEventDetailResponse {
  exam_event: ExamEventItem;
}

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

const EXAM_EVENT_STATUS_LABELS: Record<ExamEventStatus, string> = {
  DRAFT: "Draf",
  ACTIVE: "Aktif",
  COMPLETED: "Selesai",
};

const EXAM_EVENT_STATUS_VARIANTS: Record<ExamEventStatus, "warning" | "success" | "default"> = {
  DRAFT: "warning",
  ACTIVE: "success",
  COMPLETED: "default",
};

const PIN_REGEX = /^[A-Za-z0-9]+$/;

const eventFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Judul acara PTS/PAS minimal 3 karakter.")
      .max(160, "Judul acara PTS/PAS maksimal 160 karakter."),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai wajib diisi."),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal selesai wajib diisi."),
    status: z.enum(EXAM_EVENT_STATUSES),
  })
  .superRefine((data, ctx) => {
    if (data.end_date < data.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_date"],
        message: "Tanggal selesai harus sama atau setelah tanggal mulai.",
      });
    }
  });

type EventFormValues = z.infer<typeof eventFormSchema>;

function buildRoomSessionSchema(isEditing: boolean) {
  return z
    .object({
      exam_event_id: z.string().optional(),
      title: z
        .string()
        .trim()
        .min(3, "Judul sesi ruang minimal 3 karakter.")
        .max(200, "Judul sesi ruang maksimal 200 karakter."),
      room_label: z
        .string()
        .trim()
        .min(1, "Label ruang wajib diisi, mis. Ruang 01.")
        .max(80, "Label ruang maksimal 80 karakter."),
      classroom_id: z.string().uuid("Pilih kelas peserta."),
      subject_id: z.string().uuid("Pilih mata pelajaran."),
      question_bank_id: z.string().optional(),
      proctor_id: z.string().optional(),
      pin: z.string().trim(),
      duration_minutes: z
        .number({ invalid_type_error: "Durasi harus berupa angka." })
        .int("Durasi harus bilangan bulat menit.")
        .min(5, "Durasi minimal 5 menit.")
        .max(480, "Durasi maksimal 480 menit."),
      grace_window_sec: z
        .number({ invalid_type_error: "Tenggang harus berupa angka." })
        .int("Tenggang harus bilangan bulat detik.")
        .min(30, "Tenggang minimal 30 detik.")
        .max(60, "Tenggang maksimal 60 detik."),
      kktp_threshold: z
        .number({ invalid_type_error: "KKTP harus berupa angka." })
        .min(0, "KKTP minimal 0.")
        .max(100, "KKTP maksimal 100."),
      max_strikes: z
        .number({ invalid_type_error: "Batas pelanggaran harus berupa angka." })
        .int("Batas pelanggaran harus bilangan bulat.")
        .min(1, "Batas pelanggaran minimal 1.")
        .max(10, "Batas pelanggaran maksimal 10."),
      scheduled_start_at: z.string().optional(),
      scheduled_end_at: z.string().optional(),
      strict_mode: z.boolean(),
      shuffle_questions: z.boolean(),
      shuffle_options: z.boolean(),
      show_score_to_student: z.boolean(),
    })
    .superRefine((data, ctx) => {
      if (!isEditing && data.pin.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pin"],
          message: "PIN masuk ujian wajib diisi (4–12 huruf/angka).",
        });
      } else if (data.pin.length > 0) {
        if (data.pin.length < 4 || data.pin.length > 12 || !PIN_REGEX.test(data.pin)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["pin"],
            message: "PIN harus 4–12 karakter huruf atau angka tanpa spasi.",
          });
        }
      }

      if (data.scheduled_start_at && data.scheduled_end_at) {
        const startIso = fromLocalDatetimeInputValue(data.scheduled_start_at);
        const endIso = fromLocalDatetimeInputValue(data.scheduled_end_at);
        if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["scheduled_end_at"],
            message: "Waktu selesai terjadwal harus setelah waktu mulai.",
          });
        }
      }
    });
}

type RoomSessionFormValues = z.infer<ReturnType<typeof buildRoomSessionSchema>>;

function formatDateId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return iso.slice(0, 10);
}

function formatTokenDisplay(token: string): string {
  if (token.length === 6) {
    return `${token.slice(0, 3)}-${token.slice(3)}`;
  }
  return token;
}

async function downloadExamPrintPdf(session: ExamSessionItem, doc: ExamPrintDoc): Promise<void> {
  const response = await fetch(`/api/v1/exam-sessions/${session.id}/print?doc=${doc}`, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    let message = "Gagal mencetak dokumen PDF ruang ujian.";
    let code = "PRINT_FAILED";
    try {
      const errJson = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (errJson?.error?.message) message = errJson.error.message;
      if (errJson?.error?.code) code = errJson.error.code;
    } catch {
      // Non-JSON response
    }
    throw new ApiClientError(code, message, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const matchUtf = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const matchPlain = disposition.match(/filename="?([^";]+)"?/i);
  const fallbackName = `${doc.replace(/_/g, "-")}-${session.session_code.toLowerCase()}.pdf`;
  const resolvedName = matchUtf?.[1]
    ? decodeURIComponent(matchUtf[1])
    : (matchPlain?.[1] ?? fallbackName);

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

/**
 * SCR-07 PTS/PAS Sekolah Orchestration workspace (`FR-010`, `FR-013`).
 */
export function PtsPasWorkspace() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const activeRole = context.user.active_role;
  const isAdmin = activeRole === "SCHOOL_ADMIN";
  const isTeacher = activeRole === "TEACHER";
  const canManageSessions = isAdmin || isTeacher;

  const [selectedEventId, setSelectedEventId] = React.useState<string>("ALL");
  const [editingSessionId, setEditingSessionId] = React.useState<string | null>(null);
  const [selectedHeroSessionId, setSelectedHeroSessionId] = React.useState<string | null>(null);
  const [kktpTouched, setKktpTouched] = React.useState(false);

  const [eventDialogOpen, setEventDialogOpen] = React.useState(false);
  const [editingEvent, setEditingEvent] = React.useState<ExamEventItem | null>(null);
  const [deleteEventTarget, setDeleteEventTarget] = React.useState<ExamEventItem | null>(null);

  const [publishTarget, setPublishTarget] = React.useState<ExamSessionItem | null>(null);
  const [publishBankId, setPublishBankId] = React.useState<string>("");
  const [deleteSessionTarget, setDeleteSessionTarget] = React.useState<ExamSessionItem | null>(
    null
  );
  const [closeSessionTarget, setCloseSessionTarget] = React.useState<ExamSessionItem | null>(null);

  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [copiedToken, setCopiedToken] = React.useState(false);
  const [printingKey, setPrintingKey] = React.useState<string | null>(null);

  // Queries
  const eventsQuery = useQuery({
    queryKey: ["exam-events", context.tenant.id],
    queryFn: () => fetchApiJson<ExamEventListResponse>("/api/v1/exam-events"),
  });

  const sessionsQuery = useQuery({
    queryKey: ["exam-sessions", context.tenant.id, activeRole, "pts-pas", selectedEventId],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "100" });
      if (selectedEventId !== "ALL" && selectedEventId !== "UNASSIGNED") {
        params.set("exam_event_id", selectedEventId);
      }
      return fetchApiJson<ExamSessionListResponse>(`/api/v1/exam-sessions?${params.toString()}`);
    },
  });

  const classroomsQuery = useQuery({
    queryKey: ["pts-pas-classrooms", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListApiResponse>("/api/v1/classrooms"),
    enabled: canManageSessions,
  });

  const subjectsQuery = useQuery({
    queryKey: ["pts-pas-subjects", context.tenant.id],
    queryFn: () => fetchApiJson<SubjectListApiResponse>("/api/v1/subjects"),
    enabled: canManageSessions,
  });

  const banksQuery = useQuery({
    queryKey: ["pts-pas-question-banks", context.tenant.id, activeRole],
    queryFn: () => fetchApiJson<QuestionBankListApiResponse>("/api/v1/question-banks"),
    enabled: canManageSessions,
  });

  const membersQuery = useQuery({
    queryKey: ["pts-pas-members", context.tenant.id],
    queryFn: () => fetchApiJson<MemberListApiResponse>("/api/v1/tenant/members"),
    enabled: isAdmin,
  });

  const events = React.useMemo(() => eventsQuery.data?.exam_events ?? [], [eventsQuery.data]);
  const classrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data]
  );
  const subjects = React.useMemo(() => subjectsQuery.data?.subjects ?? [], [subjectsQuery.data]);
  const questionBanks = React.useMemo(
    () => banksQuery.data?.question_banks ?? [],
    [banksQuery.data]
  );

  const proctorMembers = React.useMemo(
    () =>
      (membersQuery.data?.members ?? []).filter(
        (m) => m.is_active && (m.roles.includes("PROCTOR") || m.roles.includes("TEACHER"))
      ),
    [membersQuery.data]
  );

  // Auto-select first active or available event once loaded if currently "ALL" and events exist
  React.useEffect(() => {
    if (selectedEventId === "ALL" && events.length > 0) {
      const preferred = events.find((e) => e.status === "ACTIVE") ?? events[0];
      if (preferred) {
        setSelectedEventId(preferred.id);
      }
    }
  }, [events, selectedEventId]);

  const activeEvent = React.useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  const sessions = React.useMemo(() => {
    const raw = sessionsQuery.data?.exam_sessions ?? [];
    if (selectedEventId === "UNASSIGNED") {
      return raw.filter((s) => s.exam_event_id === null);
    }
    return raw;
  }, [sessionsQuery.data, selectedEventId]);

  const editingSession = React.useMemo(
    () => sessions.find((s) => s.id === editingSessionId) ?? null,
    [sessions, editingSessionId]
  );

  const heroSession = React.useMemo(() => {
    if (selectedHeroSessionId) {
      const explicit = sessions.find((s) => s.id === selectedHeroSessionId);
      if (explicit) return explicit;
    }
    if (editingSession) return editingSession;
    return sessions.find((s) => s.status === "OPEN") ?? sessions[0] ?? null;
  }, [sessions, selectedHeroSessionId, editingSession]);

  // Event Form (React Hook Form + Zod)
  const eventForm = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: {
      title: "",
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date().toISOString().slice(0, 10),
      status: "ACTIVE",
    },
  });

  React.useEffect(() => {
    if (!eventDialogOpen) return;
    if (editingEvent) {
      eventForm.reset({
        title: editingEvent.title,
        start_date: toDateInputValue(editingEvent.start_date),
        end_date: toDateInputValue(editingEvent.end_date),
        status: editingEvent.status,
      });
    } else {
      const today = new Date().toISOString().slice(0, 10);
      eventForm.reset({
        title: "",
        start_date: today,
        end_date: today,
        status: "ACTIVE",
      });
    }
  }, [eventDialogOpen, editingEvent, eventForm]);

  // Room Session Form (React Hook Form + Zod)
  const isEditingRoom = Boolean(editingSession);
  const isPublishedOrClosedRoom = Boolean(editingSession && editingSession.status !== "DRAFT");
  const roomSchema = React.useMemo(() => buildRoomSessionSchema(isEditingRoom), [isEditingRoom]);

  const roomForm = useForm<RoomSessionFormValues>({
    resolver: zodResolver(roomSchema),
    defaultValues: {
      exam_event_id: "",
      title: "",
      room_label: "Ruang 01",
      classroom_id: "",
      subject_id: "",
      question_bank_id: "",
      proctor_id: "",
      pin: "",
      duration_minutes: 60,
      grace_window_sec: 30,
      kktp_threshold: 75,
      max_strikes: 3,
      scheduled_start_at: "",
      scheduled_end_at: "",
      strict_mode: true,
      shuffle_questions: true,
      shuffle_options: true,
      show_score_to_student: false,
    },
  });

  React.useEffect(() => {
    setKktpTouched(false);
    if (editingSession) {
      roomForm.reset({
        exam_event_id: editingSession.exam_event_id ?? "",
        title: editingSession.title,
        room_label: editingSession.room_label ?? "Ruang 01",
        classroom_id: editingSession.classroom_id,
        subject_id: editingSession.subject_id,
        question_bank_id: editingSession.question_bank_id ?? "",
        proctor_id: editingSession.proctor_id ?? "",
        pin: "",
        duration_minutes: editingSession.duration_minutes,
        grace_window_sec: editingSession.grace_window_sec,
        kktp_threshold: editingSession.kktp_threshold,
        max_strikes: editingSession.max_strikes,
        scheduled_start_at: toLocalDatetimeInputValue(editingSession.scheduled_start_at),
        scheduled_end_at: toLocalDatetimeInputValue(editingSession.scheduled_end_at),
        strict_mode: editingSession.strict_mode,
        shuffle_questions: editingSession.shuffle_questions,
        shuffle_options: editingSession.shuffle_options,
        show_score_to_student: editingSession.show_score_to_student,
      });
    } else {
      const defaultClassroomId = classrooms[0]?.id ?? "";
      const defaultSubject = subjects[0];
      const defaultSubjectId = defaultSubject?.id ?? "";
      const matchingBank = questionBanks.find((b) => b.subject_id === defaultSubjectId);
      const parsedKktp = defaultSubject ? Number(defaultSubject.default_kktp) : 75;
      const defaultEventId =
        selectedEventId !== "ALL" && selectedEventId !== "UNASSIGNED" ? selectedEventId : "";

      roomForm.reset({
        exam_event_id: defaultEventId,
        title: "",
        room_label: `Ruang ${String(sessions.length + 1).padStart(2, "0")}`,
        classroom_id: defaultClassroomId,
        subject_id: defaultSubjectId,
        question_bank_id: matchingBank?.id ?? "",
        proctor_id: "",
        pin: "",
        duration_minutes: 60,
        grace_window_sec: 30,
        kktp_threshold: Number.isFinite(parsedKktp) ? parsedKktp : 75,
        max_strikes: 3,
        scheduled_start_at: "",
        scheduled_end_at: "",
        strict_mode: true,
        shuffle_questions: true,
        shuffle_options: true,
        show_score_to_student: false,
      });
    }
  }, [
    editingSession,
    classrooms,
    subjects,
    questionBanks,
    selectedEventId,
    sessions.length,
    roomForm,
  ]);

  const watchedSubjectId = roomForm.watch("subject_id");
  const watchedStrictMode = roomForm.watch("strict_mode");
  const watchedMaxStrikes = roomForm.watch("max_strikes");

  const filteredBanks = React.useMemo(() => {
    if (!watchedSubjectId) return questionBanks;
    const matching = questionBanks.filter((b) => b.subject_id === watchedSubjectId);
    const others = questionBanks.filter((b) => b.subject_id !== watchedSubjectId);
    return [...matching, ...others];
  }, [questionBanks, watchedSubjectId]);

  // Mutations
  const saveEventMutation = useMutation({
    mutationFn: async (values: EventFormValues) => {
      if (editingEvent) {
        return fetchApiJson<ExamEventDetailResponse>(`/api/v1/exam-events/${editingEvent.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        });
      }
      return fetchApiJson<ExamEventDetailResponse>("/api/v1/exam-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(
        editingEvent
          ? `Acara "${data.exam_event.title}" berhasil diperbarui.`
          : `Acara PTS/PAS "${data.exam_event.title}" berhasil dibuat.`
      );
      setSelectedEventId(data.exam_event.id);
      setEventDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["exam-events"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan acara PTS/PAS."
      );
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (eventId: string) => {
      return fetchApiJson<{ deleted_id: string }>(`/api/v1/exam-events/${eventId}`, {
        method: "DELETE",
      });
    },
    onSuccess: async () => {
      setActionError(null);
      setActionSuccess("Acara PTS/PAS berhasil dihapus.");
      setDeleteEventTarget(null);
      setSelectedEventId("ALL");
      await queryClient.invalidateQueries({ queryKey: ["exam-events"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal menghapus acara PTS/PAS."
      );
      setDeleteEventTarget(null);
    },
  });

  const saveRoomMutation = useMutation({
    mutationFn: async (values: RoomSessionFormValues) => {
      const scheduledStartIso = values.scheduled_start_at
        ? fromLocalDatetimeInputValue(values.scheduled_start_at)
        : null;
      const scheduledEndIso = values.scheduled_end_at
        ? fromLocalDatetimeInputValue(values.scheduled_end_at)
        : null;
      const resolvedEventId = values.exam_event_id?.trim() ? values.exam_event_id.trim() : null;

      if (editingSession) {
        const patchPayload: Record<string, unknown> = {
          exam_event_id: resolvedEventId,
          title: values.title.trim(),
          room_label: values.room_label.trim(),
          duration_minutes: values.duration_minutes,
          grace_window_sec: values.grace_window_sec,
          kktp_threshold: values.kktp_threshold,
          max_strikes: values.max_strikes,
          strict_mode: values.strict_mode,
          shuffle_questions: values.shuffle_questions,
          shuffle_options: values.shuffle_options,
          show_score_to_student: values.show_score_to_student,
          scheduled_start_at: scheduledStartIso,
          scheduled_end_at: scheduledEndIso,
        };
        if (!isPublishedOrClosedRoom) {
          patchPayload.classroom_id = values.classroom_id;
          patchPayload.subject_id = values.subject_id;
          patchPayload.question_bank_id = values.question_bank_id ? values.question_bank_id : null;
        }
        if (isAdmin) {
          patchPayload.proctor_id = values.proctor_id ? values.proctor_id : null;
        }
        if (values.pin.trim().length > 0) {
          patchPayload.pin = values.pin.trim();
        }
        return fetchApiJson<ExamSessionDetailResponse>(
          `/api/v1/exam-sessions/${editingSession.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchPayload),
          }
        );
      }

      const createPayload: Record<string, unknown> = {
        exam_event_id: resolvedEventId,
        classroom_id: values.classroom_id,
        subject_id: values.subject_id,
        question_bank_id: values.question_bank_id ? values.question_bank_id : null,
        title: values.title.trim(),
        room_label: values.room_label.trim(),
        pin: values.pin.trim(),
        duration_minutes: values.duration_minutes,
        grace_window_sec: values.grace_window_sec,
        scheduled_start_at: scheduledStartIso,
        scheduled_end_at: scheduledEndIso,
        strict_mode: values.strict_mode,
        max_strikes: values.max_strikes,
        shuffle_questions: values.shuffle_questions,
        shuffle_options: values.shuffle_options,
        show_score_to_student: values.show_score_to_student,
        kktp_threshold: values.kktp_threshold,
      };
      if (isAdmin && values.proctor_id) {
        createPayload.proctor_id = values.proctor_id;
      }

      return fetchApiJson<ExamSessionDetailResponse>("/api/v1/exam-sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createPayload),
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(
        editingSession
          ? `Pengaturan ruang "${data.exam_session.room_label ?? data.exam_session.title}" berhasil diperbarui.`
          : `Ruang "${data.exam_session.room_label ?? data.exam_session.title}" berhasil ditambahkan (Kode: ${data.exam_session.session_code}).`
      );
      setEditingSessionId(data.exam_session.id);
      setSelectedHeroSessionId(data.exam_session.id);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menyimpan sesi ruang.");
    },
  });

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
        `Ruang "${data.exam_session.room_label ?? data.exam_session.title}" diterbitkan (Kode: ${data.exam_session.session_code}${data.exam_session.active_token ? ` · Token: ${data.exam_session.active_token}` : ""}).`
      );
      setPublishTarget(null);
      setSelectedHeroSessionId(data.exam_session.id);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menerbitkan sesi ruang.");
    },
  });

  const rotateTokenMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<RotateTokenResponse>(`/api/v1/exam-sessions/${sessionId}/rotate-token`, {
        method: "POST",
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setActionSuccess(`Token sesi baru diterbitkan: ${data.active_token}`);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({
        queryKey: ["exam-session-monitor", data.exam_session_id],
      });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal memutar token sesi.");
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
      setActionSuccess(`Sesi ruang "${data.exam_session.title}" telah ditutup.`);
      setCloseSessionTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menutup sesi ruang.");
      setCloseSessionTarget(null);
    },
  });

  const deleteSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<{ deleted_id: string }>(`/api/v1/exam-sessions/${sessionId}`, {
        method: "DELETE",
      });
    },
    onSuccess: async (_data, deletedId) => {
      setActionError(null);
      setActionSuccess("Sesi ruang berhasil dihapus.");
      setDeleteSessionTarget(null);
      if (editingSessionId === deletedId) setEditingSessionId(null);
      if (selectedHeroSessionId === deletedId) setSelectedHeroSessionId(null);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal menghapus sesi ruang.");
      setDeleteSessionTarget(null);
    },
  });

  const handlePrintPdf = async (session: ExamSessionItem, doc: ExamPrintDoc) => {
    const key = `${session.id}:${doc}`;
    setPrintingKey(key);
    setActionError(null);
    try {
      await downloadExamPrintPdf(session, doc);
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal mengunduh PDF dokumen ruang."
      );
    } finally {
      setPrintingKey(null);
    }
  };

  const handleCopyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  };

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

  const { errors: roomErrors } = roomForm.formState;
  const { errors: eventErrors } = eventForm.formState;

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header & Event Selector */}
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
              {activeEvent ? activeEvent.title : "Orkestrasi PTS / PAS Sekolah"}
            </h1>
            {activeEvent && (
              <Badge variant={EXAM_EVENT_STATUS_VARIANTS[activeEvent.status]}>
                {EXAM_EVENT_STATUS_LABELS[activeEvent.status]}
              </Badge>
            )}
          </div>
          <p className="text-text-secondary text-sm">
            {activeEvent
              ? `Periode ${formatDateId(activeEvent.start_date)} – ${formatDateId(activeEvent.end_date)} · Kelola pembagian ruang, pengawas, token 6 karakter, dan dokumen cetak berkop.`
              : "Kelola acara PTS/PAS sekolah, pembagian ruang, penetapan pengawas, rotasi token, dan cetak PDF berkop."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Print Dropdown for selected Hero Session */}
          {heroSession && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex h-10 items-center gap-2 rounded-md border px-3.5 text-sm font-semibold transition-colors"
                data-testid="header-print-pdf-menu"
              >
                <Printer className="text-brand h-4 w-4" aria-hidden="true" />
                <span>Cetak Dokumen Ruang (PDF)</span>
                <ChevronDown className="text-text-secondary h-4 w-4" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="truncate">
                  {heroSession.room_label ?? heroSession.title} ({heroSession.session_code})
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => handlePrintPdf(heroSession, "participant_cards")}
                  disabled={printingKey === `${heroSession.id}:participant_cards`}
                >
                  <span className="inline-flex items-center gap-2">
                    <QrCode className="text-brand h-4 w-4" aria-hidden="true" />
                    <span>Kartu Peserta (QR)</span>
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => handlePrintPdf(heroSession, "attendance_sheet")}
                  disabled={printingKey === `${heroSession.id}:attendance_sheet`}
                >
                  <span className="inline-flex items-center gap-2">
                    <ClipboardCheck className="text-brand h-4 w-4" aria-hidden="true" />
                    <span>Daftar Hadir</span>
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => handlePrintPdf(heroSession, "minutes_berita_acara")}
                  disabled={printingKey === `${heroSession.id}:minutes_berita_acara`}
                >
                  <span className="inline-flex items-center gap-2">
                    <FileText className="text-brand h-4 w-4" aria-hidden="true" />
                    <span>Berita Acara</span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {isAdmin && (
            <Button
              type="button"
              onClick={() => {
                setActionError(null);
                setEditingEvent(null);
                setEventDialogOpen(true);
              }}
              data-testid="create-exam-event-btn"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Acara PTS/PAS Baru</span>
            </Button>
          )}
        </div>
      </header>

      {/* Exam Event Filter & Admin Management Bar */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="text-text-secondary inline-flex items-center gap-2 text-xs font-semibold">
              <CalendarRange className="text-brand h-4 w-4" aria-hidden="true" />
              <span>Acara Ujian Sekolah:</span>
            </div>
            <div className="min-w-64 flex-1 sm:max-w-sm">
              <Select
                aria-label="Pilih acara PTS/PAS"
                value={selectedEventId}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  setEditingSessionId(null);
                  setSelectedHeroSessionId(null);
                }}
                data-testid="exam-event-select"
              >
                <option value="ALL">Semua Sesi Ujian</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({EXAM_EVENT_STATUS_LABELS[ev.status]})
                  </option>
                ))}
                <option value="UNASSIGNED">Sesi Tanpa Acara PTS/PAS</option>
              </Select>
            </div>
          </div>

          {isAdmin && activeEvent && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditingEvent(activeEvent);
                  setEventDialogOpen(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ubah Acara</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDeleteEventTarget(activeEvent)}
                aria-label={`Hapus acara ${activeEvent.title}`}
              >
                <Trash2 className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                <span>Hapus Acara</span>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Role Notice for PROCTOR */}
      {!canManageSessions && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Anda masuk sebagai <strong>Pengawas Ujian</strong>. Daftar di bawah hanya menampilkan
            ruang ujian yang ditugaskan kepada Anda beserta kontrol token pengawas, pemantauan
            langsung, dan cetak Kartu Peserta / Daftar Hadir / Berita Acara.
          </p>
        </aside>
      )}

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

      {/* Main Two-Column Stitch Blueprint Layout (42% Left | 58% Right) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[42fr_58fr]">
        {/* Left Card: Pengaturan Sesi & Pengawasan */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
            <div className="flex flex-col gap-0.5">
              <CardTitle className="text-lg">
                {!canManageSessions
                  ? "Ringkasan Aturan Ruang"
                  : editingSession
                    ? `Atur Ruang: ${editingSession.room_label ?? editingSession.title}`
                    : "Pengaturan Sesi & Pengawasan"}
              </CardTitle>
              <p className="text-text-secondary text-xs">
                {!canManageSessions
                  ? "Konfigurasi aturan ujian pada ruang yang dipilih."
                  : editingSession
                    ? "Perbarui durasi, pengawas, KKTP, dan mode ketat untuk ruang terpilih."
                    : "Tambahkan sesi ruang baru untuk acara PTS/PAS atau ujian kelas."}
              </p>
            </div>
            {canManageSessions && editingSession && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditingSessionId(null)}
              >
                Mode Baru
              </Button>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {!canManageSessions ? (
              heroSession ? (
                <div className="flex flex-col gap-4">
                  <div className="border-hairline bg-subtle/50 grid grid-cols-3 gap-3 rounded-md border p-3.5">
                    <div>
                      <span className="text-text-secondary block text-xs">Durasi</span>
                      <span className="text-text-primary text-sm font-semibold tabular-nums">
                        {heroSession.duration_minutes} menit
                      </span>
                    </div>
                    <div>
                      <span className="text-text-secondary block text-xs">Ambang KKTP</span>
                      <span className="text-text-primary text-sm font-semibold tabular-nums">
                        {heroSession.kktp_threshold}
                      </span>
                    </div>
                    <div>
                      <span className="text-text-secondary block text-xs">Tenggang</span>
                      <span className="text-text-primary text-sm font-semibold tabular-nums">
                        {heroSession.grace_window_sec} detik
                      </span>
                    </div>
                  </div>
                  <ul className="text-text-primary flex flex-col gap-2 text-sm">
                    <li className="flex items-center justify-between">
                      <span>Mode Pengawasan Ketat</span>
                      <Badge variant={heroSession.strict_mode ? "warning" : "default"}>
                        {heroSession.strict_mode
                          ? `Aktif (${heroSession.max_strikes}x)`
                          : "Nonaktif"}
                      </Badge>
                    </li>
                    <li className="flex items-center justify-between">
                      <span>Acak Urutan Soal &amp; Opsi</span>
                      <Badge variant="outline">
                        {heroSession.shuffle_questions ? "Ya" : "Tidak"} /{" "}
                        {heroSession.shuffle_options ? "Ya" : "Tidak"}
                      </Badge>
                    </li>
                    <li className="flex items-center justify-between">
                      <span>Tampilkan Skor ke Siswa</span>
                      <Badge variant="outline">
                        {heroSession.show_score_to_student ? "Ya" : "Tidak"}
                      </Badge>
                    </li>
                  </ul>
                  <div className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-md border p-3 text-xs leading-5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p>
                      Mode ketat browser memantau perpindahan tab/aplikasi dan menonaktifkan
                      salin-tempel. Tidak memblokir aplikasi mengambang tingkat OS Android.
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-text-secondary text-sm">
                  Pilih ruang ujian di sebelah kanan untuk melihat detail pengawasan.
                </p>
              )
            ) : (
              <form
                onSubmit={roomForm.handleSubmit((vals) => saveRoomMutation.mutate(vals))}
                className="flex flex-col gap-4"
                noValidate
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="pts-room-event">Acara PTS/PAS</Label>
                    <Select id="pts-room-event" {...roomForm.register("exam_event_id")}>
                      <option value="">-- Tanpa Acara (Ujian Terpisah) --</option>
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="pts-room-title">Judul Sesi Ujian *</Label>
                    <Input
                      id="pts-room-title"
                      placeholder="Contoh: PTS IPA Kelas VIII-A"
                      aria-invalid={Boolean(roomErrors.title)}
                      {...roomForm.register("title")}
                    />
                    {roomErrors.title && (
                      <p className="text-danger-fg text-xs">{roomErrors.title.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-room-label">Label Ruang *</Label>
                    <Input
                      id="pts-room-label"
                      placeholder="Contoh: Ruang 01"
                      aria-invalid={Boolean(roomErrors.room_label)}
                      {...roomForm.register("room_label")}
                    />
                    {roomErrors.room_label && (
                      <p className="text-danger-fg text-xs">{roomErrors.room_label.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-room-pin">
                      {isEditingRoom ? "PIN Baru (Opsional)" : "PIN Masuk *"}
                    </Label>
                    <Input
                      id="pts-room-pin"
                      placeholder={isEditingRoom ? "Kosongkan jika tetap" : "Mis. 4821"}
                      autoComplete="off"
                      className="tabular-nums"
                      aria-invalid={Boolean(roomErrors.pin)}
                      {...roomForm.register("pin")}
                    />
                    {roomErrors.pin && (
                      <p className="text-danger-fg text-xs">{roomErrors.pin.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-room-classroom">Kelas *</Label>
                    <Select
                      id="pts-room-classroom"
                      disabled={isPublishedOrClosedRoom}
                      aria-invalid={Boolean(roomErrors.classroom_id)}
                      {...roomForm.register("classroom_id")}
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {classrooms.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name} (Fase {cls.phase})
                        </option>
                      ))}
                    </Select>
                    {roomErrors.classroom_id && (
                      <p className="text-danger-fg text-xs">{roomErrors.classroom_id.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-room-subject">Mata Pelajaran *</Label>
                    <Select
                      id="pts-room-subject"
                      disabled={isPublishedOrClosedRoom}
                      aria-invalid={Boolean(roomErrors.subject_id)}
                      {...roomForm.register("subject_id", {
                        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                          if (!isEditingRoom && !kktpTouched) {
                            const found = subjects.find((s) => s.id === e.target.value);
                            if (found) {
                              const parsed = Number(found.default_kktp);
                              if (Number.isFinite(parsed)) {
                                roomForm.setValue("kktp_threshold", parsed);
                              }
                            }
                          }
                        },
                      })}
                    >
                      <option value="">-- Pilih Mapel --</option>
                      {subjects.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.name}
                        </option>
                      ))}
                    </Select>
                    {roomErrors.subject_id && (
                      <p className="text-danger-fg text-xs">{roomErrors.subject_id.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="pts-room-bank">Sumber Bank Soal</Label>
                    <Select
                      id="pts-room-bank"
                      disabled={isPublishedOrClosedRoom}
                      {...roomForm.register("question_bank_id")}
                    >
                      <option value="">-- Pilih Bank Soal (atau saat Terbitkan) --</option>
                      {filteredBanks.map((bank) => (
                        <option key={bank.id} value={bank.id}>
                          {bank.title} · {bank.subject_name} ({bank.question_count} butir)
                        </option>
                      ))}
                    </Select>
                  </div>

                  {isAdmin && (
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label htmlFor="pts-room-proctor">Pengawas Ruang (Pengawas / Guru)</Label>
                      <Select id="pts-room-proctor" {...roomForm.register("proctor_id")}>
                        <option value="">-- Belum Ditugaskan --</option>
                        {proctorMembers.map((member) => (
                          <option key={member.user_id} value={member.user_id}>
                            {member.name} ({member.roles.join(", ")})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                {/* Numeric Parameters Grid (3-column matching Stitch blueprint) */}
                <div className="border-hairline grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-duration">Durasi (Menit)</Label>
                    <Input
                      id="pts-duration"
                      type="number"
                      min={5}
                      max={480}
                      className="tabular-nums"
                      aria-invalid={Boolean(roomErrors.duration_minutes)}
                      {...roomForm.register("duration_minutes", { valueAsNumber: true })}
                    />
                    {roomErrors.duration_minutes && (
                      <p className="text-danger-fg text-xs">
                        {roomErrors.duration_minutes.message}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-kktp">Ambang KKTP</Label>
                    <Input
                      id="pts-kktp"
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      className="tabular-nums"
                      aria-invalid={Boolean(roomErrors.kktp_threshold)}
                      {...roomForm.register("kktp_threshold", {
                        valueAsNumber: true,
                        onChange: () => setKktpTouched(true),
                      })}
                    />
                    {roomErrors.kktp_threshold && (
                      <p className="text-danger-fg text-xs">{roomErrors.kktp_threshold.message}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-grace">Tenggang (Detik)</Label>
                    <Input
                      id="pts-grace"
                      type="number"
                      min={30}
                      max={60}
                      className="tabular-nums"
                      aria-invalid={Boolean(roomErrors.grace_window_sec)}
                      {...roomForm.register("grace_window_sec", { valueAsNumber: true })}
                    />
                    {roomErrors.grace_window_sec && (
                      <p className="text-danger-fg text-xs">
                        {roomErrors.grace_window_sec.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Scheduled Start/End */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-start">Jadwal Mulai (Opsional)</Label>
                    <Input
                      id="pts-start"
                      type="datetime-local"
                      className="tabular-nums"
                      {...roomForm.register("scheduled_start_at")}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pts-end">Jadwal Selesai (Opsional)</Label>
                    <Input
                      id="pts-end"
                      type="datetime-local"
                      className="tabular-nums"
                      aria-invalid={Boolean(roomErrors.scheduled_end_at)}
                      {...roomForm.register("scheduled_end_at")}
                    />
                    {roomErrors.scheduled_end_at && (
                      <p className="text-danger-fg text-xs">
                        {roomErrors.scheduled_end_at.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Supervision Toggles */}
                <div className="border-hairline flex flex-col gap-3 border-t pt-4">
                  <Controller
                    control={roomForm.control}
                    name="strict_mode"
                    render={({ field }) => (
                      <label className="flex cursor-pointer items-center justify-between gap-3">
                        <span className="text-text-primary text-sm font-medium">
                          Mode Pengawasan Ketat (Kunci {watchedMaxStrikes}-Strike)
                        </span>
                        <Checkbox
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          aria-label="Mode Pengawasan Ketat"
                        />
                      </label>
                    )}
                  />

                  {watchedStrictMode && (
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="pts-max-strikes" className="text-text-secondary text-xs">
                        Batas Pelanggaran Sebelum Terkunci
                      </Label>
                      <Input
                        id="pts-max-strikes"
                        type="number"
                        min={1}
                        max={10}
                        className="h-8 w-20 text-right tabular-nums"
                        {...roomForm.register("max_strikes", { valueAsNumber: true })}
                      />
                    </div>
                  )}

                  <Controller
                    control={roomForm.control}
                    name="shuffle_questions"
                    render={({ field }) => (
                      <label className="flex cursor-pointer items-center justify-between gap-3">
                        <span className="text-text-primary text-sm font-medium">
                          Acak Urutan Soal per Siswa
                        </span>
                        <Checkbox
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          aria-label="Acak Urutan Soal"
                        />
                      </label>
                    )}
                  />

                  <Controller
                    control={roomForm.control}
                    name="shuffle_options"
                    render={({ field }) => (
                      <label className="flex cursor-pointer items-center justify-between gap-3">
                        <span className="text-text-primary text-sm font-medium">
                          Acak Opsi Jawaban Pilihan Ganda
                        </span>
                        <Checkbox
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          aria-label="Acak Opsi Jawaban"
                        />
                      </label>
                    )}
                  />

                  <Controller
                    control={roomForm.control}
                    name="show_score_to_student"
                    render={({ field }) => (
                      <label className="flex cursor-pointer items-center justify-between gap-3">
                        <span className="text-text-primary text-sm font-medium">
                          Tampilkan Skor Otomatis Setelah Selesai
                        </span>
                        <Checkbox
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          aria-label="Tampilkan Skor Otomatis"
                        />
                      </label>
                    )}
                  />
                </div>

                {/* Honest Browser Capability Info Notice */}
                <div className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-md border p-3 text-xs leading-5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p>
                    Mode ketat browser memantau perpindahan tab/aplikasi dan menonaktifkan
                    salin-tempel. Tidak memblokir aplikasi mengambang tingkat OS Android.
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={saveRoomMutation.isPending}
                  data-testid="save-pts-room-btn"
                >
                  {saveRoomMutation.isPending
                    ? "Menyimpan..."
                    : editingSession
                      ? "Simpan Pengaturan Ruang"
                      : "Simpan Ruang Ujian"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Right Card: Orkestrasi Ruang, Pengawas & Token Sesi */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">Orkestrasi Ruang, Pengawas &amp; Token Sesi</CardTitle>
          </CardHeader>

          <CardContent className="flex flex-col gap-6">
            {/* Active Session Token Hero Strip */}
            <div className="border-brand bg-brand-tint flex flex-col justify-between gap-4 rounded-lg border p-4 sm:flex-row sm:items-center">
              <div className="flex flex-col gap-1">
                <span className="text-brand-on-tint text-xs font-medium">
                  {heroSession
                    ? `Token Sesi Aktif · ${heroSession.room_label ?? heroSession.title} (${heroSession.session_code})`
                    : "Token Sesi Aktif (6 Karakter)"}
                </span>
                <span
                  className="text-brand-on-tint text-3xl font-bold tracking-wider tabular-nums"
                  data-testid="pts-hero-active-token"
                >
                  {heroSession?.active_token
                    ? formatTokenDisplay(heroSession.active_token)
                    : "Belum Terbit"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {heroSession?.active_token && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleCopyToken(heroSession.active_token!)}
                  >
                    {copiedToken ? (
                      <Check className="text-success h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{copiedToken ? "Tersalin" : "Salin"}</span>
                  </Button>
                )}

                {heroSession && heroSession.status === "OPEN" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={rotateTokenMutation.isPending}
                    onClick={() => rotateTokenMutation.mutate(heroSession.id)}
                    data-testid="pts-rotate-token-btn"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${rotateTokenMutation.isPending ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{heroSession.active_token ? "Buat Token Baru" : "Terbitkan Token"}</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Room Assignment Table */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-text-primary text-base font-semibold">
                  Pembagian Ruang PTS/PAS
                </h3>
                <span className="text-text-secondary text-xs tabular-nums">
                  {sessions.length} ruang terdaftar
                </span>
              </div>

              {sessionsQuery.isLoading ? (
                <div className="border-hairline text-text-secondary rounded-lg border py-10 text-center text-sm">
                  Memuat daftar ruang ujian...
                </div>
              ) : sessionsQuery.isError ? (
                <div className="border-danger bg-danger-bg text-danger-fg rounded-lg border p-4 text-sm">
                  {sessionsQuery.error instanceof ApiClientError
                    ? sessionsQuery.error.message
                    : "Gagal memuat daftar ruang ujian."}
                </div>
              ) : sessions.length === 0 ? (
                <div className="border-hairline flex flex-col items-center gap-2 rounded-lg border py-10 text-center">
                  <p className="text-text-primary text-sm font-semibold">
                    Belum ada ruang sesi pada pilihan ini
                  </p>
                  <p className="text-text-secondary max-w-md text-xs">
                    {canManageSessions
                      ? "Gunakan formulir di sebelah kiri untuk menambahkan ruang PTS/PAS beserta pengawasnya."
                      : "Belum ada ruang ujian yang ditugaskan kepada Anda."}
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ruang &amp; Kelas</TableHead>
                      <TableHead>Pengawas Ditugaskan</TableHead>
                      <TableHead>Status Sesi</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sessions.map((session) => {
                      const isSelected = heroSession?.id === session.id;
                      const linkedBank = session.question_bank_id
                        ? bankLookup.get(session.question_bank_id)
                        : undefined;
                      return (
                        <TableRow
                          key={session.id}
                          className={isSelected ? "bg-brand-tint/40" : undefined}
                          onClick={() => setSelectedHeroSessionId(session.id)}
                          data-testid={`pts-room-row-${session.id}`}
                        >
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-primary font-semibold">
                                {session.room_label ?? "Tanpa Label Ruang"} ·{" "}
                                {session.classroom_name ?? "Kelas"}
                              </span>
                              <span className="text-text-secondary text-xs">
                                {session.title} · {session.subject_name ?? "Mapel"}
                              </span>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                <Badge variant="brand" className="tabular-nums">
                                  {session.session_code}
                                </Badge>
                                {session.active_token && (
                                  <Badge variant="outline" className="tabular-nums">
                                    Token: {session.active_token}
                                  </Badge>
                                )}
                                <span className="text-text-secondary text-[11px] tabular-nums">
                                  {session.status === "DRAFT"
                                    ? linkedBank
                                      ? `${linkedBank.question_count} butir`
                                      : "Belum pilih soal"
                                    : `${session.question_count} butir`}
                                </span>
                              </div>
                              {session.scheduled_start_at && (
                                <span className="text-text-secondary text-[11px] tabular-nums">
                                  Jadwal: {formatDateTimeShort(session.scheduled_start_at)}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>
                            <span className="text-text-primary text-sm">
                              {session.proctor_name ?? "Belum ditugaskan"}
                            </span>
                          </TableCell>

                          <TableCell>
                            <Badge variant={EXAM_SESSION_STATUS_VARIANTS[session.status]}>
                              {EXAM_SESSION_STATUS_LABELS[session.status]}
                            </Badge>
                          </TableCell>

                          <TableCell
                            className="text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {session.status === "DRAFT" && canManageSessions && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openPublishDialog(session)}
                                  data-testid={`pts-publish-${session.id}`}
                                >
                                  <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Terbitkan</span>
                                </Button>
                              )}

                              {session.status === "OPEN" && (
                                <Link
                                  href={`/ujian/${session.id}/pantau`}
                                  className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors"
                                >
                                  <MonitorCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Pantau</span>
                                </Link>
                              )}

                              <DropdownMenu>
                                <DropdownMenuTrigger className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold transition-colors">
                                  <Printer className="text-brand h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Cetak PDF</span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-52">
                                  <DropdownMenuItem
                                    onClick={() => handlePrintPdf(session, "participant_cards")}
                                  >
                                    Kartu Peserta (QR)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => handlePrintPdf(session, "attendance_sheet")}
                                  >
                                    Daftar Hadir
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => handlePrintPdf(session, "minutes_berita_acara")}
                                  >
                                    Berita Acara
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>

                              {canManageSessions && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setEditingSessionId(session.id);
                                      setSelectedHeroSessionId(session.id);
                                    }}
                                  >
                                    Atur
                                  </Button>

                                  {session.status === "OPEN" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setCloseSessionTarget(session)}
                                      aria-label={`Tutup sesi ${session.title}`}
                                    >
                                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Button>
                                  )}

                                  {session.status === "DRAFT" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setDeleteSessionTarget(session)}
                                      aria-label={`Hapus ruang ${session.title}`}
                                    >
                                      <Trash2
                                        className="text-danger h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    </Button>
                                  )}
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
            </div>

            {canManageSessions && (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingSessionId(null)}
                  data-testid="add-pts-room-btn"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Tambah Ruang &amp; Jadwal Sesi</span>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Create / Edit Exam Event Dialog (SCHOOL_ADMIN) */}
      <Dialog open={eventDialogOpen} onOpenChange={setEventDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingEvent ? "Ubah Acara PTS/PAS" : "Buat Acara PTS/PAS Baru"}
            </DialogTitle>
            <DialogDescription>
              Kelompokkan ruang ujian kelas dalam satu agenda PTS/PAS sekolah.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={eventForm.handleSubmit((vals) => saveEventMutation.mutate(vals))}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-title">Nama Acara Ujian *</Label>
              <Input
                id="event-title"
                placeholder="Contoh: PTS Ganjil 2026/2027"
                aria-invalid={Boolean(eventErrors.title)}
                {...eventForm.register("title")}
              />
              {eventErrors.title && (
                <p className="text-danger-fg text-xs">{eventErrors.title.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-start">Tanggal Mulai *</Label>
                <Input
                  id="event-start"
                  type="date"
                  className="tabular-nums"
                  aria-invalid={Boolean(eventErrors.start_date)}
                  {...eventForm.register("start_date")}
                />
                {eventErrors.start_date && (
                  <p className="text-danger-fg text-xs">{eventErrors.start_date.message}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-end">Tanggal Selesai *</Label>
                <Input
                  id="event-end"
                  type="date"
                  className="tabular-nums"
                  aria-invalid={Boolean(eventErrors.end_date)}
                  {...eventForm.register("end_date")}
                />
                {eventErrors.end_date && (
                  <p className="text-danger-fg text-xs">{eventErrors.end_date.message}</p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-status">Status Acara</Label>
              <Select id="event-status" {...eventForm.register("status")}>
                {EXAM_EVENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {EXAM_EVENT_STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEventDialogOpen(false)}
                disabled={saveEventMutation.isPending}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saveEventMutation.isPending}>
                {saveEventMutation.isPending ? "Menyimpan..." : "Simpan Acara"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Event Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteEventTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteEventTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Acara PTS/PAS</DialogTitle>
            <DialogDescription>
              Anda yakin ingin menghapus acara &ldquo;{deleteEventTarget?.title}&rdquo;? Sesi ruang
              yang terhubung tidak akan terhapus namun dilepaskan dari acara ini.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteEventTarget(null)}
              disabled={deleteEventMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!deleteEventTarget || deleteEventMutation.isPending}
              onClick={() => {
                if (deleteEventTarget) deleteEventMutation.mutate(deleteEventTarget.id);
              }}
            >
              {deleteEventMutation.isPending ? "Menghapus..." : "Hapus Acara"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Publish Session Dialog */}
      <Dialog
        open={Boolean(publishTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPublishTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Terbitkan Sesi Ruang Ujian</DialogTitle>
            <DialogDescription>
              Butir soal akan dikunci menjadi <em>snapshot</em> tetap dan Token Sesi 6 karakter akan
              diterbitkan otomatis bila ruang terhubung ke acara PTS/PAS.
            </DialogDescription>
          </DialogHeader>

          {publishTarget && (
            <div className="mt-4 flex flex-col gap-3">
              <div className="border-hairline bg-subtle/50 rounded-md border p-3 text-xs leading-5">
                <p className="text-text-primary font-semibold">
                  {publishTarget.room_label ?? "Ruang"} · {publishTarget.title}
                </p>
                <p className="text-text-secondary">
                  {publishTarget.classroom_name} · {publishTarget.subject_name} ·{" "}
                  {publishTarget.duration_minutes} menit
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pts-publish-bank">Bank Soal yang Diterbitkan *</Label>
                <Select
                  id="pts-publish-bank"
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
            >
              {publishMutation.isPending ? "Menerbitkan..." : "Terbitkan Ruang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close Session Dialog */}
      <Dialog
        open={Boolean(closeSessionTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCloseSessionTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tutup Sesi Ruang</DialogTitle>
            <DialogDescription>
              Siswa tidak dapat lagi bergabung atau mengirim sinkronisasi baru setelah sesi &ldquo;
              {closeSessionTarget?.title}&rdquo; ditutup.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCloseSessionTarget(null)}
              disabled={closeSessionMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={!closeSessionTarget || closeSessionMutation.isPending}
              onClick={() => {
                if (closeSessionTarget) closeSessionMutation.mutate(closeSessionTarget.id);
              }}
            >
              {closeSessionMutation.isPending ? "Menutup..." : "Ya, Tutup Sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Room Session Dialog */}
      <Dialog
        open={Boolean(deleteSessionTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteSessionTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Sesi Ruang</DialogTitle>
            <DialogDescription>
              Anda yakin ingin menghapus sesi ruang &ldquo;{deleteSessionTarget?.title}&rdquo;?
              Tindakan ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteSessionTarget(null)}
              disabled={deleteSessionMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!deleteSessionTarget || deleteSessionMutation.isPending}
              onClick={() => {
                if (deleteSessionTarget) deleteSessionMutation.mutate(deleteSessionTarget.id);
              }}
            >
              {deleteSessionMutation.isPending ? "Menghapus..." : "Hapus Ruang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
