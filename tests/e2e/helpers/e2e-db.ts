import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDbClients, createMigrationDb, withTenantContext } from "../../../src/db";
import {
  authUsers,
  examAnswers,
  examAttempts,
  examProctorLogs,
  examSessions,
  tenants,
} from "../../../src/db/schema";
import { getDbSchemaName } from "../../../src/db/schema/schema-base";
import { resetEnvCache } from "../../../src/lib/env";

const TEST_SCHEMA = "lokaajar_test";
const ADVISORY_LOCK_KEY = 924011325;

export function ensureIsolatedE2eEnv(baseURL: string): void {
  const envLocalPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envLocalPath)) {
    const content = fs.readFileSync(envLocalPath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const eqIndex = line.indexOf("=");
      if (eqIndex <= 0) {
        continue;
      }
      const key = line.slice(0, eqIndex).trim();
      if (
        key === "DB_SCHEMA" ||
        key === "NODE_ENV" ||
        key === "NEXT_PUBLIC_APP_URL" ||
        key === "BETTER_AUTH_URL"
      ) {
        continue;
      }
      if (process.env[key] && process.env[key]?.trim() !== "") {
        continue;
      }
      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }

  process.env.DB_SCHEMA = TEST_SCHEMA;
  process.env.ENABLE_DEMO_SEED = "false";
  process.env.NEXT_PUBLIC_APP_URL = baseURL;
  process.env.BETTER_AUTH_URL = baseURL;
  resetEnvCache();

  const activeSchema = getDbSchemaName();
  if (activeSchema !== TEST_SCHEMA) {
    throw new Error(
      `Safety abort: E2E tests must use DB_SCHEMA=${TEST_SCHEMA}, got "${activeSchema}".`
    );
  }
}

function runTsxScript(scriptRelativePath: string): void {
  const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  execFileSync(pnpmCmd, ["exec", "tsx", scriptRelativePath], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DB_SCHEMA: TEST_SCHEMA,
      ENABLE_DEMO_SEED: "false",
    },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
}

export async function ensureE2eDatabaseReady(): Promise<void> {
  const activeSchema = getDbSchemaName();
  if (activeSchema !== TEST_SCHEMA) {
    throw new Error(`Refusing E2E DB setup on "${activeSchema}". Expected "${TEST_SCHEMA}".`);
  }

  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    throw new Error("DATABASE_MIGRATION_URL is required for E2E tests.");
  }

  const handle = createMigrationDb(migrationUrl);
  try {
    await handle.client`SELECT pg_advisory_lock(${ADVISORY_LOCK_KEY})`;
    try {
      runTsxScript("scripts/run-migrations.ts");
      runTsxScript("src/db/seeds/system-seed.ts");
    } finally {
      await handle.client`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`;
    }
  } finally {
    await handle.close();
  }
}

export async function readPersistedAttemptState(tenantId: string, attemptId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const [attempt] = await tx
      .select({
        id: examAttempts.id,
        status: examAttempts.status,
        strike_count: examAttempts.strike_count,
        submission_reason: examAttempts.submission_reason,
        submitted_at: examAttempts.submitted_at,
        auto_score: examAttempts.auto_score,
      })
      .from(examAttempts)
      .where(and(eq(examAttempts.id, attemptId), eq(examAttempts.tenant_id, tenantId)))
      .limit(1);

    const answers = await tx
      .select({
        session_question_id: examAnswers.session_question_id,
        client_seq: examAnswers.client_seq,
        answer_payload: examAnswers.answer_payload,
        is_flagged_unsure: examAnswers.is_flagged_unsure,
      })
      .from(examAnswers)
      .where(and(eq(examAnswers.attempt_id, attemptId), eq(examAnswers.tenant_id, tenantId)));

    const logs = await tx
      .select({
        event_type: examProctorLogs.event_type,
        actor_type: examProctorLogs.actor_type,
      })
      .from(examProctorLogs)
      .where(
        and(eq(examProctorLogs.attempt_id, attemptId), eq(examProctorLogs.tenant_id, tenantId))
      );

    return { attempt: attempt ?? null, answers, logs };
  });
}

export async function cleanupE2eFixtures(params: {
  tenantIds: string[];
  userEmails: string[];
}): Promise<{
  remainingTenants: number;
  remainingUsers: number;
  remainingSessions: number;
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

    const [sessionCountRow] =
      params.tenantIds.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(examSessions)
            .where(inArray(examSessions.tenant_id, params.tenantIds))
        : [{ count: 0 }];

    return {
      remainingTenants: tenantCountRow?.count ?? 0,
      remainingUsers: userCountRow?.count ?? 0,
      remainingSessions: sessionCountRow?.count ?? 0,
    };
  } finally {
    await handle.close();
    await closeDbClients();
  }
}
