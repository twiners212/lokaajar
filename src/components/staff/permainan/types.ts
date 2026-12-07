import type {
  GameCoopBossConfigJson,
  GameMode,
  GamePlayMode,
  GameSessionStatus,
  GameTeamSide,
  GameTugOfWarConfigJson,
  McqOptionKey,
} from "@/db/schema/types";
import type {
  ClientGameQuestionPayload,
  HardestQuestionSummaryItem,
  LeaderboardEntryDto,
  TugOfWarComputedState,
  WrongTopicSummaryItem,
} from "@/modules/classroom-games/engine";

export interface GameSessionSummaryItem {
  id: string;
  host_user_id: string;
  bank_id: string;
  classroom_id: string | null;
  title: string;
  game_mode: GameMode;
  play_mode: GamePlayMode;
  room_code: string;
  realtime_channel: string;
  status: GameSessionStatus;
  current_question_index: number;
  question_count: number;
  time_per_question_sec: number;
  max_participants: number;
  allow_nickname: boolean;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  round_started_at_utc: string | null;
  round_ends_at_utc: string | null;
  tug_of_war: GameTugOfWarConfigJson | null;
  coop_boss: GameCoopBossConfigJson | null;
  participant_count: number | null;
  homework_deadline_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GameParticipantItem {
  id: string;
  game_session_id: string;
  student_id: string | null;
  display_name: string;
  team_side: GameTeamSide | null;
  total_score: number;
  correct_count: number;
  answered_count: number;
  pull_force_total: number;
  is_connected: boolean;
  joined_at: string;
}

export interface GameSessionListResponse {
  game_sessions: GameSessionSummaryItem[];
}

export interface GameSessionDetailResponse {
  game_session: GameSessionSummaryItem;
  current_question: ClientGameQuestionPayload | null;
  participants: GameParticipantItem[];
  tug_of_war: TugOfWarComputedState | null;
  coop_boss: GameCoopBossConfigJson | null;
}

export interface GameSessionSummaryResponse {
  game_session: GameSessionSummaryItem;
  leaderboard: LeaderboardEntryDto[];
  wrong_topics_summary: WrongTopicSummaryItem[];
  hardest_questions: HardestQuestionSummaryItem[];
  hardest_question_ids: string[];
  tug_of_war?: TugOfWarComputedState;
  coop_boss?: GameCoopBossConfigJson;
}

export interface GameControlResponse {
  game_session: GameSessionSummaryItem;
  current_question?: ClientGameQuestionPayload | null;
  summary?: {
    leaderboard: LeaderboardEntryDto[];
    wrong_topics_summary: WrongTopicSummaryItem[];
    hardest_questions: HardestQuestionSummaryItem[];
    hardest_question_ids: string[];
  };
  split_screen_result?: {
    team_side: "A" | "B";
    question_id: string;
    is_correct: boolean;
    score_awarded: number;
    pull_delta: number;
    tug_of_war: TugOfWarComputedState;
  };
}

export const GAME_MODE_LABELS: Record<GameMode, string> = {
  KUIS_SERENTAK: "Kuis Serentak",
  TARIK_TAMBANG_TIM: "Tarik Tambang Tim",
  TANTANGAN_KELAS: "Tantangan Kelas",
};

export const GAME_MODE_DESCRIPTIONS: Record<GameMode, string> = {
  KUIS_SERENTAK:
    "Kuis interaktif serentak di proyektor kelas atau mode PR mandiri tanpa proyektor.",
  TARIK_TAMBANG_TIM:
    "Duel 2 tim (Tim Biru vs Tim Zamrud) dengan kekuatan tarikan adil berbasis rata-rata tim atau layar terbagi.",
  TANTANGAN_KELAS:
    "Mode kooperatif satu kelas melawan bos pembelajaran dengan HP bos yang menyesuaikan jumlah peserta.",
};

export const GAME_PLAY_MODE_LABELS: Record<GamePlayMode, string> = {
  LIVE: "Langsung (Proyektor)",
  HOMEWORK: "Mode PR (Tanpa Proyektor)",
  SPLIT_SCREEN: "Layar Terbagi (2 Tim)",
};

export const GAME_STATUS_LABELS: Record<GameSessionStatus, string> = {
  LOBBY: "Lobi Menunggu",
  RUNNING: "Berlangsung",
  PAUSED: "Dijeda",
  FINISHED: "Selesai",
};

export const GAME_STATUS_VARIANTS: Record<
  GameSessionStatus,
  "outline" | "success" | "warning" | "default"
> = {
  LOBBY: "outline",
  RUNNING: "success",
  PAUSED: "warning",
  FINISHED: "default",
};

export const MCQ_OPTION_STYLES: Record<
  McqOptionKey,
  {
    containerClass: string;
    badgeClass: string;
    labelClass: string;
    shape: "circle" | "triangle" | "square" | "diamond" | "star";
  }
> = {
  A: {
    containerClass: "border-brand bg-brand-tint/60",
    badgeClass: "bg-brand text-primary-foreground",
    labelClass: "text-brand-on-tint",
    shape: "circle",
  },
  B: {
    containerClass: "border-success bg-success-bg/70",
    badgeClass: "bg-success text-white dark:text-[#0f141e]",
    labelClass: "text-success-fg",
    shape: "triangle",
  },
  C: {
    containerClass: "border-warning bg-warning-bg/70",
    badgeClass: "bg-warning text-white dark:text-[#0f141e]",
    labelClass: "text-warning-fg",
    shape: "square",
  },
  D: {
    containerClass: "border-hairline bg-subtle",
    badgeClass: "bg-text-primary text-elevated",
    labelClass: "text-text-primary",
    shape: "diamond",
  },
  E: {
    containerClass: "border-info bg-info-bg/70",
    badgeClass: "bg-info text-white dark:text-[#0f141e]",
    labelClass: "text-info-fg",
    shape: "star",
  },
};

export function formatGameDateTime(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}
