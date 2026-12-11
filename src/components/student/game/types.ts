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

/**
 * GM-12 semantic answer pairs (`▲ A` Cobalt, `● B` Emerald, `■ C` Amber, `◆ D` Crimson).
 * Each option combines icon/shape + color + letter so status never relies on color alone
 * (`NFR-006`). `idleClasses` is the resting high-contrast pair; `selectedClasses` is the
 * pressed state; `iconClasses` tints the shape/letter chip. Light/Dark WCAG 2.1 AA verified.
 */
export const OPTION_SHAPE_MAP: Record<
  McqOptionKey,
  {
    shape: "triangle" | "circle" | "square" | "diamond" | "star";
    idleClasses: string;
    selectedClasses: string;
    iconClasses: string;
  }
> = {
  A: {
    shape: "triangle",
    idleClasses:
      "border-[#1E40AF] bg-[#EFF6FF] text-[#1E40AF] hover:bg-[#DBEAFE] dark:border-[#60A5FA] dark:bg-[#172554] dark:text-[#93C5FD]",
    selectedClasses:
      "border-[#1E40AF] bg-[#DBEAFE] dark:border-[#60A5FA] dark:bg-[#1E3A8A] ring-2 ring-[#1E40AF] ring-offset-1 dark:ring-[#60A5FA] dark:ring-offset-0",
    iconClasses: "bg-[#1E40AF] text-[#EFF6FF] dark:bg-[#60A5FA] dark:text-[#172554]",
  },
  B: {
    shape: "circle",
    idleClasses:
      "border-[#047857] bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5] dark:border-[#34D399] dark:bg-[#064E3B] dark:text-[#6EE7B7]",
    selectedClasses:
      "border-[#047857] bg-[#D1FAE5] dark:border-[#34D399] dark:bg-[#065F46] ring-2 ring-[#047857] ring-offset-1 dark:ring-[#34D399] dark:ring-offset-0",
    iconClasses: "bg-[#047857] text-[#ECFDF5] dark:bg-[#34D399] dark:text-[#064E3B]",
  },
  C: {
    shape: "square",
    idleClasses:
      "border-[#B45309] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7] dark:border-[#FBBF24] dark:bg-[#78350F] dark:text-[#FCD34D]",
    selectedClasses:
      "border-[#B45309] bg-[#FEF3C7] dark:border-[#FBBF24] dark:bg-[#92400E] ring-2 ring-[#B45309] ring-offset-1 dark:ring-[#FBBF24] dark:ring-offset-0",
    iconClasses: "bg-[#B45309] text-[#FFFBEB] dark:bg-[#FBBF24] dark:text-[#78350F]",
  },
  D: {
    shape: "diamond",
    idleClasses:
      "border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#FCA5A5] dark:bg-[#7F1D1D] dark:text-[#FEE2E2]",
    selectedClasses:
      "border-[#B91C1C] bg-[#FEE2E2] dark:border-[#FCA5A5] dark:bg-[#991B1B] ring-2 ring-[#B91C1C] ring-offset-1 dark:ring-[#FCA5A5] dark:ring-offset-0",
    iconClasses: "bg-[#B91C1C] text-[#FEF2F2] dark:bg-[#FCA5A5] dark:text-[#7F1D1D]",
  },
  E: {
    shape: "star",
    idleClasses:
      "border-[#0369A1] bg-[#F0F9FF] text-[#0369A1] hover:bg-[#E0F2FE] dark:border-[#38BDF8] dark:bg-[#0C4A6E] dark:text-[#BAE6FD]",
    selectedClasses:
      "border-[#0369A1] bg-[#E0F2FE] dark:border-[#38BDF8] dark:bg-[#075985] ring-2 ring-[#0369A1] ring-offset-1 dark:ring-[#38BDF8] dark:ring-offset-0",
    iconClasses: "bg-[#0369A1] text-[#F0F9FF] dark:bg-[#38BDF8] dark:text-[#0C4A6E]",
  },
};
