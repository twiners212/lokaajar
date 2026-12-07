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
  TugOfWarComputedState,
} from "@/modules/classroom-games/engine";

export interface StudentGameLookupResponse {
  game_session_id: string;
  title: string;
  game_mode: GameMode;
  play_mode: GamePlayMode;
  status: GameSessionStatus;
  room_code: string;
  realtime_channel: string;
  allow_nickname: boolean;
  requires_student_pick: boolean;
  question_count: number;
  homework_deadline_at: string | null;
  students: Array<{ id: string; full_name: string }>;
}

export interface StudentGameParticipantDto {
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

export interface StudentGameSessionDto {
  id: string;
  title: string;
  game_mode: GameMode;
  play_mode: GamePlayMode;
  room_code: string;
  realtime_channel: string;
  status: GameSessionStatus;
  current_question_index: number;
  question_count: number;
  time_per_question_sec: number;
  round_started_at_utc: string | null;
  round_ends_at_utc: string | null;
  homework_deadline_at: string | null;
}

export interface StudentGameStateResponse {
  participant: StudentGameParticipantDto;
  session: StudentGameSessionDto;
  current_question: ClientGameQuestionPayload | null;
  questions?: ClientGameQuestionPayload[];
  answered_question_ids: string[];
  has_answered_current: boolean;
  tug_of_war: GameTugOfWarConfigJson | null;
  coop_boss: GameCoopBossConfigJson | null;
}

export interface StudentGameAnswerResponse {
  accepted: boolean;
  question_id: string;
  is_correct: boolean;
  score_awarded: number;
  pull_delta: number;
  participant: StudentGameParticipantDto;
  tug_of_war?: TugOfWarComputedState;
  coop_boss?: GameCoopBossConfigJson;
  is_critical?: boolean;
}

export const STUDENT_GAME_MODE_LABELS: Record<GameMode, string> = {
  KUIS_SERENTAK: "Kuis Serentak",
  TARIK_TAMBANG_TIM: "Tarik Tambang Tim",
  TANTANGAN_KELAS: "Tantangan Kelas",
};

export const OPTION_SHAPE_MAP: Record<
  McqOptionKey,
  {
    shape: "triangle" | "circle" | "square" | "diamond" | "star";
    accentText: string;
    selectedBorder: string;
    selectedBg: string;
  }
> = {
  A: {
    shape: "triangle",
    accentText: "text-brand-on-tint",
    selectedBorder: "border-2 border-brand",
    selectedBg: "bg-brand-tint",
  },
  B: {
    shape: "circle",
    accentText: "text-success-fg",
    selectedBorder: "border-2 border-success",
    selectedBg: "bg-success-bg",
  },
  C: {
    shape: "square",
    accentText: "text-warning-fg",
    selectedBorder: "border-2 border-warning",
    selectedBg: "bg-warning-bg",
  },
  D: {
    shape: "diamond",
    accentText: "text-text-primary",
    selectedBorder: "border-2 border-text-primary",
    selectedBg: "bg-subtle",
  },
  E: {
    shape: "star",
    accentText: "text-info-fg",
    selectedBorder: "border-2 border-info",
    selectedBg: "bg-info-bg",
  },
};
