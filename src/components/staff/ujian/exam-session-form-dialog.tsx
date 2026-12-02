"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Info, ShieldAlert } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiClientError, fetchApiJson } from "../providers";
import {
  fromLocalDatetimeInputValue,
  toLocalDatetimeInputValue,
  type ClassroomOption,
  type ExamSessionDetailResponse,
  type ExamSessionItem,
  type QuestionBankOption,
  type SubjectOption,
  type TenantMemberOption,
} from "./types";

const PIN_REGEX = /^[A-Za-z0-9]+$/;

function buildSessionFormSchema(isEditing: boolean) {
  return z
    .object({
      title: z
        .string()
        .trim()
        .min(3, "Judul sesi ujian minimal 3 karakter.")
        .max(200, "Judul sesi ujian maksimal 200 karakter."),
      classroom_id: z.string().uuid("Pilih kelas terlebih dahulu."),
      subject_id: z.string().uuid("Pilih mata pelajaran terlebih dahulu."),
      question_bank_id: z.string().optional(),
      proctor_id: z.string().optional(),
      room_label: z.string().trim().max(80, "Label ruang maksimal 80 karakter.").optional(),
      pin: z.string().trim(),
      duration_minutes: z
        .number({ invalid_type_error: "Durasi harus berupa angka." })
        .int("Durasi harus bilangan bulat menit.")
        .min(5, "Durasi minimal 5 menit.")
        .max(480, "Durasi maksimal 480 menit."),
      grace_window_sec: z
        .number({ invalid_type_error: "Tenggang sinkronisasi harus berupa angka." })
        .int("Tenggang sinkronisasi harus bilangan bulat detik.")
        .min(30, "Tenggang sinkronisasi minimal 30 detik.")
        .max(60, "Tenggang sinkronisasi maksimal 60 detik."),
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
          message: "PIN ujian wajib diisi (4–12 huruf/angka).",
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

type ExamSessionFormValues = z.infer<ReturnType<typeof buildSessionFormSchema>>;

export interface ExamSessionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSession: ExamSessionItem | null;
  classrooms: ClassroomOption[];
  subjects: SubjectOption[];
  questionBanks: QuestionBankOption[];
  proctorOptions: TenantMemberOption[];
  canAssignProctor: boolean;
  onSaved: (session: ExamSessionItem, plainPin?: string) => void;
}

/**
 * React Hook Form + Zod dialog for creating and editing Ujian Kelas sessions (`SCR-07`).
 */
export function ExamSessionFormDialog({
  open,
  onOpenChange,
  editingSession,
  classrooms,
  subjects,
  questionBanks,
  proctorOptions,
  canAssignProctor,
  onSaved,
}: ExamSessionFormDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(editingSession);
  const isPublishedOrClosed = Boolean(editingSession && editingSession.status !== "DRAFT");
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [kktpTouched, setKktpTouched] = React.useState(false);

  const schema = React.useMemo(() => buildSessionFormSchema(isEditing), [isEditing]);

  const form = useForm<ExamSessionFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      classroom_id: "",
      subject_id: "",
      question_bank_id: "",
      proctor_id: "",
      room_label: "",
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
    if (!open) return;
    setSubmitError(null);
    setKktpTouched(false);

    if (editingSession) {
      form.reset({
        title: editingSession.title,
        classroom_id: editingSession.classroom_id,
        subject_id: editingSession.subject_id,
        question_bank_id: editingSession.question_bank_id ?? "",
        proctor_id: editingSession.proctor_id ?? "",
        room_label: editingSession.room_label ?? "",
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

      form.reset({
        title: "",
        classroom_id: defaultClassroomId,
        subject_id: defaultSubjectId,
        question_bank_id: matchingBank?.id ?? "",
        proctor_id: "",
        room_label: "",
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
  }, [open, editingSession, classrooms, subjects, questionBanks, form]);

  const selectedSubjectId = form.watch("subject_id");
  const strictModeEnabled = form.watch("strict_mode");

  const filteredBanks = React.useMemo(() => {
    if (!selectedSubjectId) return questionBanks;
    const matching = questionBanks.filter((b) => b.subject_id === selectedSubjectId);
    const others = questionBanks.filter((b) => b.subject_id !== selectedSubjectId);
    return [...matching, ...others];
  }, [questionBanks, selectedSubjectId]);

  const saveMutation = useMutation({
    mutationFn: async (values: ExamSessionFormValues) => {
      const scheduledStartIso = values.scheduled_start_at
        ? fromLocalDatetimeInputValue(values.scheduled_start_at)
        : null;
      const scheduledEndIso = values.scheduled_end_at
        ? fromLocalDatetimeInputValue(values.scheduled_end_at)
        : null;

      if (editingSession) {
        const patchPayload: Record<string, unknown> = {
          title: values.title.trim(),
          room_label: values.room_label?.trim() ? values.room_label.trim() : null,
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

        if (!isPublishedOrClosed) {
          patchPayload.classroom_id = values.classroom_id;
          patchPayload.subject_id = values.subject_id;
          patchPayload.question_bank_id = values.question_bank_id ? values.question_bank_id : null;
        }
        if (canAssignProctor) {
          patchPayload.proctor_id = values.proctor_id ? values.proctor_id : null;
        }
        if (values.pin.trim().length > 0) {
          patchPayload.pin = values.pin.trim();
        }

        const result = await fetchApiJson<ExamSessionDetailResponse>(
          `/api/v1/exam-sessions/${editingSession.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchPayload),
          }
        );
        return {
          session: result.exam_session,
          plainPin: values.pin.trim() || undefined,
        };
      }

      const createPayload: Record<string, unknown> = {
        classroom_id: values.classroom_id,
        subject_id: values.subject_id,
        question_bank_id: values.question_bank_id ? values.question_bank_id : null,
        title: values.title.trim(),
        room_label: values.room_label?.trim() ? values.room_label.trim() : null,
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

      if (canAssignProctor && values.proctor_id) {
        createPayload.proctor_id = values.proctor_id;
      }

      const result = await fetchApiJson<ExamSessionDetailResponse>("/api/v1/exam-sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createPayload),
      });
      return {
        session: result.exam_session,
        plainPin: values.pin.trim(),
      };
    },
    onSuccess: async ({ session, plainPin }) => {
      setSubmitError(null);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions-summary"] });
      onSaved(session, plainPin);
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Gagal menyimpan konfigurasi sesi ujian.");
      }
    },
  });

  const { errors } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "Ubah Konfigurasi Sesi Ujian" : "Buat Sesi Ujian Kelas Baru"}
          </DialogTitle>
          <DialogDescription>
            {isPublishedOrClosed
              ? "Sesi sudah diterbitkan: Anda masih dapat memperbarui durasi, mode ketat, KKTP, atau PIN."
              : "Tentukan kelas, mata pelajaran, bank soal, durasi, serta aturan pengawasan ketat."}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
          className="mt-4 flex flex-col gap-5"
          noValidate
        >
          {submitError && (
            <div
              role="alert"
              className="border-danger bg-danger-bg text-danger-fg rounded-md border px-3.5 py-2.5 text-sm"
            >
              {submitError}
            </div>
          )}

          {/* Identity & Academic Mapping */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="exam-title">Judul Sesi Ujian *</Label>
              <Input
                id="exam-title"
                placeholder="Contoh: Ulangan Harian Bab 2 — Sistem Pernapasan"
                aria-invalid={Boolean(errors.title)}
                {...form.register("title")}
              />
              {errors.title && <p className="text-danger-fg text-xs">{errors.title.message}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-classroom">Kelas Peserta *</Label>
              <Select
                id="exam-classroom"
                disabled={isPublishedOrClosed}
                aria-invalid={Boolean(errors.classroom_id)}
                {...form.register("classroom_id")}
              >
                <option value="">-- Pilih Kelas --</option>
                {classrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} (Fase {cls.phase})
                  </option>
                ))}
              </Select>
              {errors.classroom_id && (
                <p className="text-danger-fg text-xs">{errors.classroom_id.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-subject">Mata Pelajaran *</Label>
              <Select
                id="exam-subject"
                disabled={isPublishedOrClosed}
                aria-invalid={Boolean(errors.subject_id)}
                {...form.register("subject_id", {
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                    if (!isEditing && !kktpTouched) {
                      const found = subjects.find((s) => s.id === e.target.value);
                      if (found) {
                        const val = Number(found.default_kktp);
                        if (Number.isFinite(val)) {
                          form.setValue("kktp_threshold", val);
                        }
                      }
                    }
                  },
                })}
              >
                <option value="">-- Pilih Mata Pelajaran --</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} ({sub.code})
                  </option>
                ))}
              </Select>
              {errors.subject_id && (
                <p className="text-danger-fg text-xs">{errors.subject_id.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="exam-question-bank">Sumber Bank Soal</Label>
              <Select
                id="exam-question-bank"
                disabled={isPublishedOrClosed}
                {...form.register("question_bank_id")}
              >
                <option value="">-- Pilih Bank Soal (dapat dipilih saat Terbitkan) --</option>
                {filteredBanks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.title} · {bank.subject_name} ({bank.question_count} butir)
                  </option>
                ))}
              </Select>
              {isPublishedOrClosed && (
                <p className="text-text-secondary text-xs">
                  Kelas, mata pelajaran, dan snapshot soal terkunci setelah sesi diterbitkan.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-room-label">Label Ruang (Opsional)</Label>
              <Input
                id="exam-room-label"
                placeholder="Contoh: Ruang 01 / Lab Komputer"
                aria-invalid={Boolean(errors.room_label)}
                {...form.register("room_label")}
              />
              {errors.room_label && (
                <p className="text-danger-fg text-xs">{errors.room_label.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-pin">
                {isEditing ? "PIN Ujian Baru (Opsional)" : "PIN Masuk Ujian *"}
              </Label>
              <Input
                id="exam-pin"
                placeholder={isEditing ? "Kosongkan jika PIN tetap" : "4–12 huruf/angka, mis. 4821"}
                autoComplete="off"
                className="tabular-nums"
                aria-invalid={Boolean(errors.pin)}
                {...form.register("pin")}
              />
              {errors.pin && <p className="text-danger-fg text-xs">{errors.pin.message}</p>}
            </div>

            {canAssignProctor && proctorOptions.length > 0 && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="exam-proctor">Pengawas Ruang (Opsional)</Label>
                <Select id="exam-proctor" {...form.register("proctor_id")}>
                  <option value="">-- Tidak Ditentukan / Guru Pembuat --</option>
                  {proctorOptions.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.name} ({member.email})
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {/* Numeric Timing & Grading Parameters */}
          <div className="border-hairline grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-duration">Durasi (Menit) *</Label>
              <Input
                id="exam-duration"
                type="number"
                min={5}
                max={480}
                className="tabular-nums"
                aria-invalid={Boolean(errors.duration_minutes)}
                {...form.register("duration_minutes", { valueAsNumber: true })}
              />
              {errors.duration_minutes && (
                <p className="text-danger-fg text-xs">{errors.duration_minutes.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-grace">Tenggang Offline (Dtk)</Label>
              <Input
                id="exam-grace"
                type="number"
                min={30}
                max={60}
                className="tabular-nums"
                aria-invalid={Boolean(errors.grace_window_sec)}
                {...form.register("grace_window_sec", { valueAsNumber: true })}
              />
              {errors.grace_window_sec && (
                <p className="text-danger-fg text-xs">{errors.grace_window_sec.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-kktp">Ambang KKTP</Label>
              <Input
                id="exam-kktp"
                type="number"
                min={0}
                max={100}
                step="0.5"
                className="tabular-nums"
                aria-invalid={Boolean(errors.kktp_threshold)}
                {...form.register("kktp_threshold", {
                  valueAsNumber: true,
                  onChange: () => setKktpTouched(true),
                })}
              />
              {errors.kktp_threshold && (
                <p className="text-danger-fg text-xs">{errors.kktp_threshold.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-max-strikes">Batas Pelanggaran</Label>
              <Input
                id="exam-max-strikes"
                type="number"
                min={1}
                max={10}
                disabled={!strictModeEnabled}
                className="tabular-nums"
                aria-invalid={Boolean(errors.max_strikes)}
                {...form.register("max_strikes", { valueAsNumber: true })}
              />
              {errors.max_strikes && (
                <p className="text-danger-fg text-xs">{errors.max_strikes.message}</p>
              )}
            </div>
          </div>

          {/* Optional Scheduled Window */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-scheduled-start">Jadwal Mulai (Opsional)</Label>
              <Input
                id="exam-scheduled-start"
                type="datetime-local"
                className="tabular-nums"
                {...form.register("scheduled_start_at")}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="exam-scheduled-end">Jadwal Selesai (Opsional)</Label>
              <Input
                id="exam-scheduled-end"
                type="datetime-local"
                className="tabular-nums"
                aria-invalid={Boolean(errors.scheduled_end_at)}
                {...form.register("scheduled_end_at")}
              />
              {errors.scheduled_end_at && (
                <p className="text-danger-fg text-xs">{errors.scheduled_end_at.message}</p>
              )}
            </div>
          </div>

          {/* Supervision & Randomization Toggles */}
          <div className="border-hairline flex flex-col gap-3 border-t pt-4">
            <Controller
              control={form.control}
              name="strict_mode"
              render={({ field }) => (
                <label className="flex cursor-pointer items-start justify-between gap-3">
                  <span className="flex flex-col">
                    <span className="text-text-primary text-sm font-medium">
                      Mode Pengawasan Ketat (Kunci Otomatis {form.watch("max_strikes")}-Strike)
                    </span>
                    <span className="text-text-secondary text-xs">
                      Mengunci layar ujian siswa saat keluar halaman mencapai batas pelanggaran.
                    </span>
                  </span>
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    aria-label="Mode Pengawasan Ketat"
                  />
                </label>
              )}
            />

            <Controller
              control={form.control}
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
              control={form.control}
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
              control={form.control}
              name="show_score_to_student"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-text-primary text-sm font-medium">
                    Tampilkan Skor Otomatis Setelah Siswa Mengumpulkan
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

          {/* Transparent Browser Anti-Cheat Capability Notice (FR-012) */}
          <div className="border-hairline bg-info-bg text-info-fg flex items-start gap-2.5 rounded-md border p-3 text-xs leading-5">
            {strictModeEnabled ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <p>
              <strong>Kapabilitas Browser Mode Ketat:</strong> Pengawasan berjalan langsung di
              browser tanpa instalasi APK kiosk menggunakan deteksi pindah tab/aplikasi (
              <em>Visibility/Blur</em>), layar penuh (<em>Fullscreen</em>), dan pemblokiran
              salin-tempel (<em>Copy-Paste</em>). Fitur ini tidak memblokir jendela mengambang
              tingkat sistem operasi Android.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={saveMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending}
              data-testid="save-exam-session-btn"
            >
              {saveMutation.isPending
                ? "Menyimpan..."
                : isEditing
                  ? "Simpan Perubahan"
                  : "Simpan Sesi Ujian"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
