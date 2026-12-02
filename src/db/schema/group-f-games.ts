import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "./group-b-auth";
import { classrooms, students, tenants } from "./group-c-tenants";
import { questionBanks, questions } from "./group-d-curriculum-qbank";
import { lokaajarSchema } from "./schema-base";
import type {
  GameMode,
  GamePlayMode,
  GameSessionConfigJson,
  GameSessionStatus,
  GameTeamSide,
  McqOptionKey,
} from "./types";

/**
 * Group F — 3 official Phase 1 MVP classroom game modes (`FR-016`, FORCE RLS on tenant_id):
 * `KUIS_SERENTAK`, `TARIK_TAMBANG_TIM`, and `TANTANGAN_KELAS`.
 */
export const gameSessions = lokaajarSchema.table(
  "game_sessions",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    host_user_id: uuid("host_user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    bank_id: uuid("bank_id")
      .notNull()
      .references(() => questionBanks.id, { onDelete: "cascade" }),
    classroom_id: uuid("classroom_id").references(() => classrooms.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    game_mode: text("game_mode").$type<GameMode>().notNull(),
    play_mode: text("play_mode").$type<GamePlayMode>().notNull().default("LIVE"),
    room_code: text("room_code").notNull(),
    realtime_channel: text("realtime_channel").notNull(),
    config_json: jsonb("config_json").$type<GameSessionConfigJson>().notNull(),
    status: text("status").$type<GameSessionStatus>().notNull().default("LOBBY"),
    current_question_index: integer("current_question_index").notNull().default(-1),
    homework_deadline_at: timestamp("homework_deadline_at", { withTimezone: true }),
    started_at: timestamp("started_at", { withTimezone: true }),
    finished_at: timestamp("finished_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("game_sessions_room_code_uidx").on(table.room_code),
    index("game_sessions_tenant_status_created_idx").on(
      table.tenant_id,
      table.status,
      table.created_at.desc()
    ),
    index("game_sessions_tenant_host_idx").on(table.tenant_id, table.host_user_id),
    index("game_sessions_tenant_bank_idx").on(table.tenant_id, table.bank_id),
    check("game_sessions_title_nonempty_chk", sql`length(trim(${table.title})) > 0`),
    check(
      "game_sessions_mode_chk",
      sql`${table.game_mode} IN ('KUIS_SERENTAK', 'TARIK_TAMBANG_TIM', 'TANTANGAN_KELAS')`
    ),
    check(
      "game_sessions_play_mode_chk",
      sql`${table.play_mode} IN ('LIVE', 'HOMEWORK', 'SPLIT_SCREEN')`
    ),
    check(
      "game_sessions_mode_play_combo_chk",
      sql`(${table.game_mode} = 'KUIS_SERENTAK' AND ${table.play_mode} IN ('LIVE', 'HOMEWORK')) OR (${table.game_mode} = 'TARIK_TAMBANG_TIM' AND ${table.play_mode} IN ('LIVE', 'SPLIT_SCREEN')) OR (${table.game_mode} = 'TANTANGAN_KELAS' AND ${table.play_mode} = 'LIVE')`
    ),
    check("game_sessions_room_code_len_chk", sql`length(${table.room_code}) BETWEEN 4 AND 12`),
    check(
      "game_sessions_realtime_channel_chk",
      sql`${table.realtime_channel} = ('lokaajar:game:' || ${table.id}::text)`
    ),
    check(
      "game_sessions_status_chk",
      sql`${table.status} IN ('LOBBY', 'RUNNING', 'PAUSED', 'FINISHED')`
    ),
    check("game_sessions_qindex_chk", sql`${table.current_question_index} >= -1`),
  ]
);

/**
 * Group F — Accountless student participants in a classroom game session (`FR-016`, FORCE RLS on tenant_id).
 */
export const gameParticipants = lokaajarSchema.table(
  "game_participants",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    game_session_id: uuid("game_session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    student_id: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    display_name: text("display_name").notNull(),
    team_side: text("team_side").$type<GameTeamSide | null>(),
    total_score: integer("total_score").notNull().default(0),
    correct_count: integer("correct_count").notNull().default(0),
    answered_count: integer("answered_count").notNull().default(0),
    pull_force_total: numeric("pull_force_total", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    is_connected: boolean("is_connected").notNull().default(true),
    joined_at: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("game_participants_session_student_uidx")
      .on(table.game_session_id, table.student_id)
      .where(sql`${table.student_id} IS NOT NULL`),
    uniqueIndex("game_participants_session_display_name_uidx").on(
      table.game_session_id,
      table.display_name
    ),
    index("game_participants_tenant_session_idx").on(table.tenant_id, table.game_session_id),
    index("game_participants_tenant_session_score_idx").on(
      table.tenant_id,
      table.game_session_id,
      table.total_score.desc()
    ),
    index("game_participants_session_team_idx").on(table.game_session_id, table.team_side),
    check("game_participants_display_name_chk", sql`length(trim(${table.display_name})) > 0`),
    check(
      "game_participants_team_side_chk",
      sql`${table.team_side} IS NULL OR ${table.team_side} IN ('A', 'B', 'COOP')`
    ),
    check(
      "game_participants_counters_nonneg_chk",
      sql`${table.total_score} >= 0 AND ${table.correct_count} >= 0 AND ${table.answered_count} >= 0 AND ${table.pull_force_total} >= 0`
    ),
  ]
);

/**
 * Group F — Server-validated game answers for post-game "Topik Paling Banyak Salah" summary (`FR-016`, `SEC-003`).
 */
export const gameResponses = lokaajarSchema.table(
  "game_responses",
  {
    id: uuid("id").primaryKey(),
    tenant_id: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    game_session_id: uuid("game_session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    participant_id: uuid("participant_id")
      .notNull()
      .references(() => gameParticipants.id, { onDelete: "cascade" }),
    question_id: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    selected_key: text("selected_key").$type<McqOptionKey>().notNull(),
    is_correct: boolean("is_correct").notNull(),
    score_awarded: integer("score_awarded").notNull().default(0),
    response_time_ms: integer("response_time_ms").notNull(),
    answered_at: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("game_responses_participant_question_uidx").on(
      table.participant_id,
      table.question_id
    ),
    index("game_responses_tenant_session_question_idx").on(
      table.tenant_id,
      table.game_session_id,
      table.question_id
    ),
    index("game_responses_tenant_session_correct_idx").on(
      table.tenant_id,
      table.game_session_id,
      table.is_correct
    ),
    check(
      "game_responses_selected_key_chk",
      sql`${table.selected_key} IN ('A', 'B', 'C', 'D', 'E')`
    ),
    check(
      "game_responses_nonneg_chk",
      sql`${table.score_awarded} >= 0 AND ${table.response_time_ms} >= 0`
    ),
  ]
);
