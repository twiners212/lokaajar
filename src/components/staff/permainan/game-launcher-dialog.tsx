"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { GAME_MODES, GAME_PLAY_MODES, type GameMode, type GamePlayMode } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";
import type { ClassroomOption, QuestionBankOption } from "../ujian/types";
import { GAME_MODE_LABELS, GAME_PLAY_MODE_LABELS, type GameSessionSummaryItem } from "./types";

interface QuestionBankListResponse {
  question_banks: QuestionBankOption[];
}

interface ClassroomListResponse {
  classrooms: ClassroomOption[];
}

const launcherSchema = z
  .object({
    bank_id: z.string().uuid("Pilih Bank Soal terlebih dahulu."),
    classroom_id: z.string().optional(),
    title: z.string().trim().max(160, "Judul sesi maksimal 160 karakter.").optional(),
    game_mode: z.enum(GAME_MODES),
    play_mode: z.enum(GAME_PLAY_MODES),
    time_per_question_sec: z.coerce
      .number()
      .int("Durasi per soal harus bilangan bulat.")
      .min(10, "Minimal 10 detik per soal.")
      .max(300, "Maksimal 300 detik per soal."),
    max_participants: z.coerce
      .number()
      .int("Batas peserta harus bilangan bulat.")
      .min(2, "Minimal 2 peserta.")
      .max(60, "Maksimal 60 peserta per ruang permainan."),
    allow_nickname: z.boolean(),
    shuffle_questions: z.boolean(),
    shuffle_options: z.boolean(),
    homework_deadline_local: z.string().optional(),
    boss_name: z.string().trim().max(80, "Nama bos maksimal 80 karakter.").optional(),
    hp_per_question_per_participant: z.coerce.number().int().min(50).max(200),
  })
  .superRefine((data, ctx) => {
    if (data.game_mode === "KUIS_SERENTAK" && data.play_mode === "SPLIT_SCREEN") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Kuis Serentak hanya mendukung mode Langsung atau Mode PR.",
      });
    }
    if (data.game_mode === "TARIK_TAMBANG_TIM" && data.play_mode === "HOMEWORK") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Tarik Tambang Tim hanya mendukung mode Langsung atau Layar Terbagi.",
      });
    }
    if (data.game_mode === "TANTANGAN_KELAS" && data.play_mode !== "LIVE") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Tantangan Kelas hanya mendukung mode Langsung.",
      });
    }
    if (data.play_mode === "HOMEWORK") {
      if (!data.homework_deadline_local) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["homework_deadline_local"],
          message: "Batas waktu Mode PR wajib diisi.",
        });
      } else {
        const parsed = new Date(data.homework_deadline_local);
        if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["homework_deadline_local"],
            message: "Batas waktu PR harus berada di masa mendatang.",
          });
        }
      }
    }
  });

type LauncherFormValues = z.infer<typeof launcherSchema>;

function defaultHomeworkDeadlineLocal(): string {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
}

export function getAllowedPlayModesForGame(gameMode: GameMode): GamePlayMode[] {
  switch (gameMode) {
    case "KUIS_SERENTAK":
      return ["LIVE", "HOMEWORK"];
    case "TARIK_TAMBANG_TIM":
      return ["LIVE", "SPLIT_SCREEN"];
    case "TANTANGAN_KELAS":
      return ["LIVE"];
  }
}

export interface GameLauncherDialogProps {
  open: boolean;
  initialGameMode?: GameMode;
  onOpenChange: (open: boolean) => void;
  onCreated: (session: GameSessionSummaryItem) => void;
}

/**
 * Launcher modal for creating a classroom game session in one of the 3 official MVP modes.
 */
export function GameLauncherDialog({
  open,
  initialGameMode = "KUIS_SERENTAK",
  onOpenChange,
  onCreated,
}: GameLauncherDialogProps) {
  const context = useStaffContext();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const banksQuery = useQuery({
    queryKey: ["game-launcher-banks", context.tenant.id],
    queryFn: () => fetchApiJson<QuestionBankListResponse>("/api/v1/question-banks"),
    enabled: open,
  });

  const classroomsQuery = useQuery({
    queryKey: ["game-launcher-classrooms", context.tenant.id],
    queryFn: () => fetchApiJson<ClassroomListResponse>("/api/v1/classrooms"),
    enabled: open,
  });

  const banks = React.useMemo(() => banksQuery.data?.question_banks ?? [], [banksQuery.data]);
  const classrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data]
  );

  const form = useForm<LauncherFormValues>({
    resolver: zodResolver(launcherSchema),
    defaultValues: {
      bank_id: "",
      classroom_id: "",
      title: "",
      game_mode: initialGameMode,
      play_mode: "LIVE",
      time_per_question_sec: 30,
      max_participants: 60,
      allow_nickname: true,
      shuffle_questions: false,
      shuffle_options: false,
      homework_deadline_local: defaultHomeworkDeadlineLocal(),
      boss_name: "Penjaga Puncak Ilmu",
      hp_per_question_per_participant: 70,
    },
  });

  const selectedGameMode = form.watch("game_mode");
  const selectedPlayMode = form.watch("play_mode");
  const allowedPlayModes = getAllowedPlayModesForGame(selectedGameMode);

  React.useEffect(() => {
    if (open) {
      setSubmitError(null);
      form.reset({
        bank_id: banks[0]?.id ?? "",
        classroom_id: "",
        title: "",
        game_mode: initialGameMode,
        play_mode: "LIVE",
        time_per_question_sec: 30,
        max_participants: 60,
        allow_nickname: true,
        shuffle_questions: false,
        shuffle_options: false,
        homework_deadline_local: defaultHomeworkDeadlineLocal(),
        boss_name: "Penjaga Puncak Ilmu",
        hp_per_question_per_participant: 70,
      });
    }
  }, [open, initialGameMode, banks, form]);

  React.useEffect(() => {
    if (!allowedPlayModes.includes(selectedPlayMode)) {
      form.setValue("play_mode", allowedPlayModes[0] ?? "LIVE");
    }
  }, [allowedPlayModes, selectedPlayMode, form]);

  const createMutation = useMutation({
    mutationFn: async (values: LauncherFormValues) => {
      const payload: Record<string, unknown> = {
        bank_id: values.bank_id,
        classroom_id: values.classroom_id ? values.classroom_id : null,
        game_mode: values.game_mode,
        play_mode: values.play_mode,
        time_per_question_sec: values.time_per_question_sec,
        max_participants: values.max_participants,
        allow_nickname: values.allow_nickname,
        shuffle_questions: values.shuffle_questions,
        shuffle_options: values.shuffle_options,
      };
      if (values.title && values.title.trim().length >= 2) {
        payload.title = values.title.trim();
      }
      if (values.play_mode === "HOMEWORK" && values.homework_deadline_local) {
        payload.homework_deadline_at = new Date(values.homework_deadline_local).toISOString();
      }
      if (values.game_mode === "TANTANGAN_KELAS") {
        if (values.boss_name && values.boss_name.trim().length >= 2) {
          payload.boss_name = values.boss_name.trim();
        }
        payload.hp_per_question_per_participant = values.hp_per_question_per_participant;
      }

      return fetchApiJson<{ game_session: GameSessionSummaryItem }>("/api/v1/games/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (data) => {
      setSubmitError(null);
      await queryClient.invalidateQueries({ queryKey: ["game-sessions"] });
      onOpenChange(false);
      onCreated(data.game_session);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ApiClientError ? err.message : "Gagal membuat sesi permainan kelas."
      );
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    createMutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Buat Sesi Permainan Kelas</DialogTitle>
          <DialogDescription>
            Pilih Bank Soal Pilihan Ganda (MCQ) dan salah satu dari 3 mode permainan resmi LokaAjar.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4">
          {submitError && (
            <div
              role="alert"
              className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs font-medium"
            >
              {submitError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="game-bank-id">Bank Soal (Minimal 1 Soal MCQ)</Label>
              <Select id="game-bank-id" {...form.register("bank_id")}>
                <option value="">— Pilih Bank Soal —</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.title} ({bank.subject_name} · {bank.question_count} soal)
                  </option>
                ))}
              </Select>
              {form.formState.errors.bank_id && (
                <p className="text-danger-fg text-xs">{form.formState.errors.bank_id.message}</p>
              )}
              {!banksQuery.isLoading && banks.length === 0 && (
                <p className="text-warning-fg text-xs">
                  Belum ada Bank Soal. Buat Bank Soal MCQ di menu Bank Soal terlebih dahulu.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-mode">Mode Permainan</Label>
              <Select id="game-mode" {...form.register("game_mode")}>
                {GAME_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {GAME_MODE_LABELS[mode]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-play-mode">Cara Main</Label>
              <Select id="game-play-mode" {...form.register("play_mode")}>
                {allowedPlayModes.map((pm) => (
                  <option key={pm} value={pm}>
                    {GAME_PLAY_MODE_LABELS[pm]}
                  </option>
                ))}
              </Select>
              {form.formState.errors.play_mode && (
                <p className="text-danger-fg text-xs">{form.formState.errors.play_mode.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-classroom-id">Kelas (Opsional)</Label>
              <Select id="game-classroom-id" {...form.register("classroom_id")}>
                <option value="">Semua Siswa / Nama Bebas</option>
                {classrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} (Fase {cls.phase})
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-title">Judul Sesi (Opsional)</Label>
              <Input
                id="game-title"
                placeholder="Otomatis dari judul Bank Soal jika dikosongkan"
                {...form.register("title")}
              />
              {form.formState.errors.title && (
                <p className="text-danger-fg text-xs">{form.formState.errors.title.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-duration">Durasi per Soal (detik)</Label>
              <Input
                id="game-duration"
                type="number"
                min={10}
                max={300}
                {...form.register("time_per_question_sec")}
              />
              {form.formState.errors.time_per_question_sec && (
                <p className="text-danger-fg text-xs">
                  {form.formState.errors.time_per_question_sec.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="game-max-participants">Kapasitas Peserta (Maks. 60)</Label>
              <Input
                id="game-max-participants"
                type="number"
                min={2}
                max={60}
                {...form.register("max_participants")}
              />
              {form.formState.errors.max_participants && (
                <p className="text-danger-fg text-xs">
                  {form.formState.errors.max_participants.message}
                </p>
              )}
            </div>
          </div>

          {selectedPlayMode === "HOMEWORK" && (
            <div className="border-hairline bg-subtle/50 flex flex-col gap-1.5 rounded-md border p-3">
              <Label htmlFor="game-homework-deadline">Batas Waktu Mode PR</Label>
              <Input
                id="game-homework-deadline"
                type="datetime-local"
                {...form.register("homework_deadline_local")}
              />
              {form.formState.errors.homework_deadline_local && (
                <p className="text-danger-fg text-xs">
                  {form.formState.errors.homework_deadline_local.message}
                </p>
              )}
            </div>
          )}

          {selectedGameMode === "TANTANGAN_KELAS" && (
            <div className="border-hairline bg-subtle/50 grid grid-cols-1 gap-4 rounded-md border p-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="game-boss-name">Nama Bos Pembelajaran</Label>
                <Input
                  id="game-boss-name"
                  placeholder="Penjaga Puncak Ilmu"
                  {...form.register("boss_name")}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="game-boss-hp">HP Bos / Soal / Siswa</Label>
                <Input
                  id="game-boss-hp"
                  type="number"
                  min={50}
                  max={200}
                  {...form.register("hp_per_question_per_participant")}
                />
              </div>
            </div>
          )}

          <div className="border-hairline bg-subtle/40 flex flex-wrap gap-5 rounded-md border p-3">
            <Controller
              control={form.control}
              name="allow_nickname"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                  />
                  <span>Izinkan Nama Panggilan Bebas</span>
                </label>
              )}
            />
            <Controller
              control={form.control}
              name="shuffle_questions"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                  />
                  <span>Acak Urutan Soal</span>
                </label>
              )}
            />
            <Controller
              control={form.control}
              name="shuffle_options"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                  />
                  <span>Acak Opsi Jawaban</span>
                </label>
              )}
            />
          </div>

          <DialogFooter className="mt-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Membuat Ruang..." : "Buat & Buka Arena"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
