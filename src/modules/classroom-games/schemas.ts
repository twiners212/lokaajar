import { z } from "zod";
import {
  GAME_MODES,
  GAME_PLAY_MODES,
  GAME_SESSION_STATUSES,
  MCQ_OPTION_KEYS,
  type GameMode,
  type GamePlayMode,
} from "../../db/schema/types";

export const GAME_CONTROL_ACTIONS = [
  "START",
  "NEXT_QUESTION",
  "PAUSE",
  "RESUME",
  "FINISH",
  "SPLIT_SCREEN_ANSWER",
] as const;
export type GameControlAction = (typeof GAME_CONTROL_ACTIONS)[number];

const GAME_MODE_INPUT_MAP: Readonly<
  Record<string, { game_mode: GameMode; implied_play_mode: GamePlayMode | null }>
> = {
  KUIS_SERENTAK: { game_mode: "KUIS_SERENTAK", implied_play_mode: null },
  TARIK_TAMBANG_TIM: { game_mode: "TARIK_TAMBANG_TIM", implied_play_mode: null },
  TANTANGAN_KELAS: { game_mode: "TANTANGAN_KELAS", implied_play_mode: null },
  // API_CONTRACTS.md §2.9 English aliases mapped strictly to the 3 official MVP modes:
  QUIZ_LIVE: { game_mode: "KUIS_SERENTAK", implied_play_mode: "LIVE" },
  QUIZ_HOMEWORK: { game_mode: "KUIS_SERENTAK", implied_play_mode: "HOMEWORK" },
  TUG_OF_WAR: { game_mode: "TARIK_TAMBANG_TIM", implied_play_mode: null },
  COOP_CHALLENGE: { game_mode: "TANTANGAN_KELAS", implied_play_mode: null },
};

const VALID_GAME_MODE_INPUTS = Object.keys(GAME_MODE_INPUT_MAP);

export function normalizeGameModeInput(raw: string): {
  game_mode: GameMode;
  implied_play_mode: GamePlayMode | null;
} | null {
  const key = raw.trim().toUpperCase();
  return GAME_MODE_INPUT_MAP[key] ?? null;
}

function parseOptionalIsoUtc(raw: string): Date | null {
  const parsed = new Date(raw.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const rawCreateGameSessionSchema = z
  .object({
    bank_id: z.string().uuid("ID Bank Soal tidak valid."),
    classroom_id: z
      .string()
      .uuid("ID kelas tidak valid.")
      .optional()
      .nullable()
      .transform((val) => (val === undefined ? null : val)),
    title: z
      .string()
      .trim()
      .min(2, "Judul sesi permainan minimal 2 karakter.")
      .max(160, "Judul sesi permainan maksimal 160 karakter.")
      .optional(),
    game_mode: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => VALID_GAME_MODE_INPUTS.includes(val), {
        message:
          "Hanya 3 mode permainan resmi Phase 1 MVP yang didukung: KUIS_SERENTAK, TARIK_TAMBANG_TIM, dan TANTANGAN_KELAS.",
      }),
    play_mode: z.enum(GAME_PLAY_MODES).optional(),
    question_ids: z
      .array(z.string().uuid("ID soal tidak valid."))
      .min(1, "Pilih minimal 1 soal Pilihan Ganda.")
      .max(50, "Maksimal 50 soal per sesi permainan.")
      .optional(),
    time_per_question_sec: z.coerce
      .number()
      .int("Durasi per soal harus bilangan bulat.")
      .min(10, "Durasi per soal minimal 10 detik.")
      .max(300, "Durasi per soal maksimal 300 detik.")
      .default(30),
    max_participants: z.coerce
      .number()
      .int("Batas peserta harus bilangan bulat.")
      .min(2, "Minimal kapasitas peserta adalah 2.")
      .max(60, "Maksimal kapasitas ruang permainan MVP adalah 60 peserta.")
      .default(60),
    allow_nickname: z.boolean().default(true),
    shuffle_questions: z.boolean().default(false),
    shuffle_options: z.boolean().default(false),
    homework_deadline_at: z
      .string()
      .trim()
      .refine((val) => parseOptionalIsoUtc(val) !== null, {
        message: "Format batas waktu PR harus ISO-8601 yang valid.",
      })
      .optional()
      .nullable()
      .transform((val) => (val === undefined ? null : val)),
    boss_name: z
      .string()
      .trim()
      .min(2, "Nama bos minimal 2 karakter.")
      .max(80, "Nama bos maksimal 80 karakter.")
      .optional(),
    hp_per_question_per_participant: z.coerce
      .number()
      .int("HP bos per soal harus bilangan bulat.")
      .min(50, "HP bos per soal minimal 50.")
      .max(200, "HP bos per soal maksimal 200.")
      .default(70),
  })
  .strict();

export const createGameSessionSchema = rawCreateGameSessionSchema
  .superRefine((data, ctx) => {
    const mapped = normalizeGameModeInput(data.game_mode);
    if (!mapped) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["game_mode"],
        message: "Mode permainan tidak didukung.",
      });
      return;
    }

    if (mapped.implied_play_mode && data.play_mode && data.play_mode !== mapped.implied_play_mode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: `play_mode '${data.play_mode}' tidak cocok dengan mode '${data.game_mode}'.`,
      });
      return;
    }

    const effectivePlayMode: GamePlayMode = data.play_mode ?? mapped.implied_play_mode ?? "LIVE";

    if (mapped.game_mode === "KUIS_SERENTAK" && effectivePlayMode === "SPLIT_SCREEN") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Mode KUIS_SERENTAK hanya mendukung play_mode LIVE atau HOMEWORK.",
      });
    }

    if (mapped.game_mode === "TARIK_TAMBANG_TIM" && effectivePlayMode === "HOMEWORK") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Mode TARIK_TAMBANG_TIM hanya mendukung play_mode LIVE atau SPLIT_SCREEN.",
      });
    }

    if (mapped.game_mode === "TANTANGAN_KELAS" && effectivePlayMode !== "LIVE") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["play_mode"],
        message: "Mode TANTANGAN_KELAS hanya mendukung play_mode LIVE.",
      });
    }

    if (data.homework_deadline_at && effectivePlayMode !== "HOMEWORK") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["homework_deadline_at"],
        message: "homework_deadline_at hanya berlaku untuk KUIS_SERENTAK mode HOMEWORK.",
      });
    }

    if (data.homework_deadline_at) {
      const deadline = parseOptionalIsoUtc(data.homework_deadline_at);
      if (deadline && deadline.getTime() <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["homework_deadline_at"],
          message: "Batas waktu mode PR harus berada di masa mendatang.",
        });
      }
    }
  })
  .transform((data) => {
    const mapped = normalizeGameModeInput(data.game_mode)!;
    const playMode: GamePlayMode = data.play_mode ?? mapped.implied_play_mode ?? "LIVE";
    return {
      bank_id: data.bank_id,
      classroom_id: data.classroom_id,
      title: data.title,
      game_mode: mapped.game_mode,
      play_mode: playMode,
      question_ids: data.question_ids,
      time_per_question_sec: data.time_per_question_sec,
      max_participants: data.max_participants,
      allow_nickname: data.allow_nickname,
      shuffle_questions: data.shuffle_questions,
      shuffle_options: data.shuffle_options,
      homework_deadline_at: data.homework_deadline_at,
      boss_name: data.boss_name,
      hp_per_question_per_participant: data.hp_per_question_per_participant,
    };
  });

export type CreateGameSessionInput = z.infer<typeof createGameSessionSchema>;

export const listGameSessionsQuerySchema = z
  .object({
    game_mode: z.enum(GAME_MODES).optional(),
    status: z.enum(GAME_SESSION_STATUSES).optional(),
    bank_id: z.string().uuid("ID Bank Soal tidak valid.").optional(),
    cursor: z.string().uuid("Cursor paginasi tidak valid.").optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type ListGameSessionsQueryInput = z.infer<typeof listGameSessionsQuerySchema>;

export const controlGameSessionSchema = z
  .object({
    action: z.enum(GAME_CONTROL_ACTIONS),
    team_side: z.enum(["A", "B"]).optional(),
    question_id: z.string().uuid("ID soal tidak valid.").optional(),
    selected_key: z.enum(MCQ_OPTION_KEYS).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.action === "SPLIT_SCREEN_ANSWER") {
      if (!data.team_side) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["team_side"],
          message: "team_side (A atau B) wajib diisi untuk aksi SPLIT_SCREEN_ANSWER.",
        });
      }
      if (!data.question_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["question_id"],
          message: "question_id wajib diisi untuk aksi SPLIT_SCREEN_ANSWER.",
        });
      }
      if (!data.selected_key) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["selected_key"],
          message: "selected_key wajib diisi untuk aksi SPLIT_SCREEN_ANSWER.",
        });
      }
    } else if (
      data.team_side !== undefined ||
      data.question_id !== undefined ||
      data.selected_key !== undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action"],
        message:
          "team_side, question_id, dan selected_key hanya berlaku untuk SPLIT_SCREEN_ANSWER.",
      });
    }
  });

export type ControlGameSessionInput = z.infer<typeof controlGameSessionSchema>;

const roomCodeSchema = z
  .string()
  .trim()
  .min(4, "Kode permainan minimal 4 karakter.")
  .max(12, "Kode permainan maksimal 12 karakter.")
  .regex(/^[A-Za-z0-9]+$/, "Kode permainan hanya boleh berisi huruf dan angka.")
  .transform((val) => val.toUpperCase());

export const studentGameLookupSchema = z
  .object({
    room_code: roomCodeSchema,
  })
  .strict();

export type StudentGameLookupInput = z.infer<typeof studentGameLookupSchema>;

export const studentGameJoinSchema = z
  .object({
    room_code: roomCodeSchema,
    display_name: z
      .string()
      .trim()
      .min(1, "Nama tampilan minimal 1 karakter.")
      .max(60, "Nama tampilan maksimal 60 karakter.")
      .optional(),
    student_id: z.string().uuid("ID siswa tidak valid.").optional(),
  })
  .strict()
  .refine(
    (data) =>
      (typeof data.display_name === "string" && data.display_name.length > 0) ||
      Boolean(data.student_id),
    {
      message: "Isi nama panggilan (display_name) atau pilih siswa dari kelas (student_id).",
      path: ["display_name"],
    }
  );

export type StudentGameJoinInput = z.infer<typeof studentGameJoinSchema>;

export const studentGameAnswerSchema = z
  .object({
    question_id: z.string().uuid("ID soal tidak valid."),
    selected_key: z.enum(MCQ_OPTION_KEYS),
    game_session_id: z.string().uuid("ID sesi permainan tidak valid.").optional(),
    client_sent_at: z
      .string()
      .trim()
      .refine((val) => parseOptionalIsoUtc(val) !== null, {
        message: "client_sent_at harus berformat ISO-8601 yang valid.",
      })
      .optional(),
  })
  .strict();

export type StudentGameAnswerInput = z.infer<typeof studentGameAnswerSchema>;
