import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDbClients, createMigrationDb, withTenantContext } from "../../../src/db";
import {
  authUsers,
  gameParticipants,
  gameResponses,
  gameSessions,
  paymentTransactions,
  tenants,
} from "../../../src/db/schema";

export async function readPersistedGameState(tenantId: string, gameSessionId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const [session] = await tx
      .select({
        id: gameSessions.id,
        status: gameSessions.status,
        game_mode: gameSessions.game_mode,
        play_mode: gameSessions.play_mode,
        room_code: gameSessions.room_code,
        current_question_index: gameSessions.current_question_index,
        config_json: gameSessions.config_json,
      })
      .from(gameSessions)
      .where(and(eq(gameSessions.id, gameSessionId), eq(gameSessions.tenant_id, tenantId)))
      .limit(1);

    const participants = await tx
      .select({
        id: gameParticipants.id,
        display_name: gameParticipants.display_name,
        team_side: gameParticipants.team_side,
        total_score: gameParticipants.total_score,
        correct_count: gameParticipants.correct_count,
        answered_count: gameParticipants.answered_count,
        pull_force_total: gameParticipants.pull_force_total,
      })
      .from(gameParticipants)
      .where(
        and(
          eq(gameParticipants.game_session_id, gameSessionId),
          eq(gameParticipants.tenant_id, tenantId)
        )
      );

    const responses = await tx
      .select({
        id: gameResponses.id,
        participant_id: gameResponses.participant_id,
        question_id: gameResponses.question_id,
        selected_key: gameResponses.selected_key,
        is_correct: gameResponses.is_correct,
        score_awarded: gameResponses.score_awarded,
      })
      .from(gameResponses)
      .where(
        and(eq(gameResponses.game_session_id, gameSessionId), eq(gameResponses.tenant_id, tenantId))
      );

    return { session: session ?? null, participants, responses };
  });
}

export async function cleanupGameE2eFixtures(params: {
  tenantIds: string[];
  userEmails: string[];
}): Promise<{
  remainingTenants: number;
  remainingUsers: number;
  remainingGameSessions: number;
  remainingPaymentTransactions: number;
}> {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    throw new Error("DATABASE_MIGRATION_URL is required for E2E cleanup.");
  }

  const handle = createMigrationDb(migrationUrl);
  try {
    if (params.tenantIds.length > 0) {
      await handle.db.delete(tenants).where(inArray(tenants.id, params.tenantIds));
    }
    if (params.userEmails.length > 0) {
      await handle.db.delete(authUsers).where(inArray(authUsers.email, params.userEmails));
    }

    const [tenantCountRow] =
      params.tenantIds.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(tenants)
            .where(inArray(tenants.id, params.tenantIds))
        : [{ count: 0 }];

    const [userCountRow] =
      params.userEmails.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(authUsers)
            .where(inArray(authUsers.email, params.userEmails))
        : [{ count: 0 }];

    const [gameSessionCountRow] =
      params.tenantIds.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(gameSessions)
            .where(inArray(gameSessions.tenant_id, params.tenantIds))
        : [{ count: 0 }];

    const [txCountRow] =
      params.tenantIds.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(paymentTransactions)
            .where(inArray(paymentTransactions.tenant_id, params.tenantIds))
        : [{ count: 0 }];

    return {
      remainingTenants: tenantCountRow?.count ?? 0,
      remainingUsers: userCountRow?.count ?? 0,
      remainingGameSessions: gameSessionCountRow?.count ?? 0,
      remainingPaymentTransactions: txCountRow?.count ?? 0,
    };
  } finally {
    await handle.close();
    await closeDbClients();
  }
}
