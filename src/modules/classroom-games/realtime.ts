import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import type {
  GameMode,
  GamePlayMode,
  GameSessionStatus,
  GameTeamSide,
} from "../../db/schema/types";
import { getEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import { isValidUuid } from "../../lib/uuid";
import type {
  ClientGameQuestionPayload,
  LeaderboardEntryDto,
  StrongestPullerInfo,
  WrongTopicSummaryItem,
} from "./engine";

export const GAME_REALTIME_EVENTS = {
  GAME_STATE_CHANGED: "GAME_STATE_CHANGED",
  SCORE_DELTA_UPDATE: "SCORE_DELTA_UPDATE",
  GAME_FINISHED: "GAME_FINISHED",
} as const;

export type GameRealtimeEventName =
  (typeof GAME_REALTIME_EVENTS)[keyof typeof GAME_REALTIME_EVENTS];

export interface GamePresencePayload {
  participant_id: string;
  display_name: string;
  team_side: GameTeamSide | null;
  is_host: boolean;
}

export interface GameStateChangedPayload {
  game_session_id: string;
  game_mode: GameMode;
  play_mode: GamePlayMode;
  status: GameSessionStatus;
  current_question_index: number;
  question_payload_without_key: ClientGameQuestionPayload | null;
  round_started_at_utc: string | null;
  round_ends_at_utc: string | null;
}

export type ScoreDeltaUpdatePayload =
  | {
      game_mode: "KUIS_SERENTAK";
      top_leaderboard: Array<{
        participant_id: string;
        display_name: string;
        total_score: number;
      }>;
      answered_count: number;
    }
  | {
      game_mode: "TARIK_TAMBANG_TIM";
      rope_position: number;
      team_a_avg_pull: number;
      team_b_avg_pull: number;
      team_a_count: number;
      team_b_count: number;
      strongest_puller: StrongestPullerInfo | null;
    }
  | {
      game_mode: "TANTANGAN_KELAS";
      boss_hp_current: number;
      boss_hp_max: number;
      last_hit_damage: number;
      is_critical: boolean;
      boss_defeated: boolean;
    };

export interface GameFinishedPayload {
  game_session_id: string;
  final_leaderboard: LeaderboardEntryDto[];
  hardest_question_ids: string[];
  wrong_topics_summary: WrongTopicSummaryItem[];
}

export interface GameRealtimePublisherAdapter {
  sendBroadcast(params: {
    channelName: string;
    event: GameRealtimeEventName;
    payload: Record<string, unknown>;
  }): Promise<void>;
}

const FORBIDDEN_REALTIME_PREFIXES = new Set(["public", "auth"]);

/**
 * Builds and validates the strictly-namespaced Supabase Realtime channel `lokaajar:game:{sessionId}` (`NFR-004`, `SEC-002`).
 */
export function buildGameRealtimeChannelName(sessionId: string): string {
  const normalizedId = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!isValidUuid(normalizedId)) {
    throw new Error("Invalid game session UUID for Supabase Realtime channel.");
  }

  const rawPrefix = process.env.REALTIME_CHANNEL_PREFIX?.trim() || "lokaajar";
  const prefix = rawPrefix.toLowerCase();
  if (FORBIDDEN_REALTIME_PREFIXES.has(prefix) || prefix !== "lokaajar") {
    throw new Error(
      `Forbidden or invalid REALTIME_CHANNEL_PREFIX "${rawPrefix}". Must be "lokaajar".`
    );
  }

  return `${prefix}:game:${normalizedId}`;
}

export function assertGameRealtimeChannelNamespace(
  channelName: string,
  expectedSessionId?: string
): string {
  const trimmed = typeof channelName === "string" ? channelName.trim() : "";
  const match = /^lokaajar:game:([0-9a-f-]{36})$/i.exec(trimmed);
  if (!match || !isValidUuid(match[1] ?? "")) {
    throw new Error(
      `Invalid game Realtime channel "${channelName}". Must match "lokaajar:game:{sessionId}".`
    );
  }

  if (expectedSessionId && trimmed !== buildGameRealtimeChannelName(expectedSessionId)) {
    throw new Error(
      `Game Realtime channel "${channelName}" does not match session "${expectedSessionId}".`
    );
  }

  return trimmed;
}

let testRealtimeAdapterOverride: GameRealtimePublisherAdapter | null = null;
let cachedRealtimeServiceClient: SupabaseClient | null = null;

export function setGameRealtimeAdapterForTests(adapter: GameRealtimePublisherAdapter | null): void {
  testRealtimeAdapterOverride = adapter;
}

export function resetGameRealtimeAdapterForTests(): void {
  testRealtimeAdapterOverride = null;
  cachedRealtimeServiceClient = null;
}

function getSupabaseRealtimeClient(): SupabaseClient {
  if (!cachedRealtimeServiceClient) {
    const env = getEnv();
    cachedRealtimeServiceClient = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }
  return cachedRealtimeServiceClient;
}

async function sendViaSupabaseHttpBroadcast(params: {
  channelName: string;
  event: GameRealtimeEventName;
  payload: Record<string, unknown>;
}): Promise<void> {
  const client = getSupabaseRealtimeClient();
  const channel = client.channel(params.channelName);
  try {
    const result = await channel.httpSend(params.event, params.payload);
    if (!result.success) {
      throw new Error(`Supabase Realtime httpSend failed (${result.status}): ${result.error}`);
    }
  } finally {
    await channel.unsubscribe();
    await client.removeChannel(channel);
  }
}

/**
 * Server-side Realtime broadcast publisher. Always enforces `lokaajar:game:{sessionId}`
 * and cleans up channel state immediately in `finally`. Failures are logged without failing
 * authoritative DB commits.
 */
export async function publishGameRealtimeEvent(params: {
  sessionId: string;
  tenantId: string;
  event: GameRealtimeEventName;
  payload: GameStateChangedPayload | ScoreDeltaUpdatePayload | GameFinishedPayload;
}): Promise<{ channelName: string; sent: boolean }> {
  const channelName = buildGameRealtimeChannelName(params.sessionId);

  try {
    if (testRealtimeAdapterOverride) {
      await testRealtimeAdapterOverride.sendBroadcast({
        channelName,
        event: params.event,
        payload: params.payload as unknown as Record<string, unknown>,
      });
    } else {
      await sendViaSupabaseHttpBroadcast({
        channelName,
        event: params.event,
        payload: params.payload as unknown as Record<string, unknown>,
      });
    }
    return { channelName, sent: true };
  } catch (error) {
    logger.warn({
      module: "classroom-games",
      event: "realtime_broadcast_failed",
      tenant_id: params.tenantId,
      metadata: {
        channel_name: channelName,
        realtime_event: params.event,
      },
      error,
    });
    return { channelName, sent: false };
  }
}

export interface GameRealtimeSubscriptionHandle {
  channelName: string;
  isUnsubscribed: () => boolean;
  unsubscribe: () => Promise<void>;
}

export interface SubscribableRealtimeClient {
  channel(
    name: string,
    opts?: { config?: { presence?: { key?: string } } }
  ): Pick<RealtimeChannel, "on" | "subscribe" | "track" | "untrack" | "unsubscribe">;
  removeChannel?(
    channel: Pick<RealtimeChannel, "on" | "subscribe" | "track" | "untrack" | "unsubscribe">
  ): Promise<unknown>;
}

/**
 * Client / Lobby subscription wrapper for `lokaajar:game:{sessionId}` (`API_CONTRACTS.md` §2.9.B).
 * Tracks Presence and **automatically calls `unsubscribe()`** when `GAME_FINISHED` arrives
 * or when `unsubscribe()` is called on cleanup/unmount.
 */
export function subscribeToGameRealtimeChannel(params: {
  client: SubscribableRealtimeClient;
  sessionId: string;
  presence: GamePresencePayload;
  onStateChanged?: (payload: GameStateChangedPayload) => void;
  onScoreDelta?: (payload: ScoreDeltaUpdatePayload) => void;
  onGameFinished?: (payload: GameFinishedPayload) => void;
  onPresenceSync?: (state: Record<string, unknown>) => void;
  onAutoUnsubscribed?: () => void;
}): GameRealtimeSubscriptionHandle {
  const channelName = buildGameRealtimeChannelName(params.sessionId);
  let unsubscribed = false;
  let unsubscribePromise: Promise<void> | null = null;

  const channel = params.client.channel(channelName, {
    config: {
      presence: {
        key: params.presence.participant_id,
      },
    },
  });

  const performUnsubscribe = async (): Promise<void> => {
    if (unsubscribePromise) {
      return unsubscribePromise;
    }
    unsubscribed = true;
    unsubscribePromise = (async () => {
      try {
        if (typeof channel.untrack === "function") {
          await channel.untrack();
        }
      } catch {
        // Best effort untrack before unsubscribe
      }
      try {
        await channel.unsubscribe();
      } finally {
        if (typeof params.client.removeChannel === "function") {
          await params.client.removeChannel(channel);
        }
      }
    })();
    return unsubscribePromise;
  };

  channel
    .on("broadcast", { event: GAME_REALTIME_EVENTS.GAME_STATE_CHANGED }, (msg) => {
      if (unsubscribed) return;
      const payload = (msg as { payload?: GameStateChangedPayload }).payload;
      if (payload) {
        params.onStateChanged?.(payload);
      }
    })
    .on("broadcast", { event: GAME_REALTIME_EVENTS.SCORE_DELTA_UPDATE }, (msg) => {
      if (unsubscribed) return;
      const payload = (msg as { payload?: ScoreDeltaUpdatePayload }).payload;
      if (payload) {
        params.onScoreDelta?.(payload);
      }
    })
    .on("broadcast", { event: GAME_REALTIME_EVENTS.GAME_FINISHED }, (msg) => {
      if (unsubscribed) return;
      const payload = (msg as { payload?: GameFinishedPayload }).payload;
      if (payload) {
        params.onGameFinished?.(payload);
      }
      void performUnsubscribe().then(() => {
        params.onAutoUnsubscribed?.();
      });
    })
    .on("presence", { event: "sync" }, () => {
      if (unsubscribed) return;
      const channelWithPresence = channel as unknown as {
        presenceState?: () => Record<string, unknown>;
      };
      if (typeof channelWithPresence.presenceState === "function") {
        params.onPresenceSync?.(channelWithPresence.presenceState());
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED" && !unsubscribed) {
        void channel.track(params.presence);
      }
    });

  return {
    channelName,
    isUnsubscribed: () => unsubscribed,
    unsubscribe: performUnsubscribe,
  };
}
