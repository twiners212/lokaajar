import { sql } from "drizzle-orm";
import { boolean, check, index, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { lokaajarSchema } from "./schema-base";
import type { StaffRole } from "./types";

/**
 * Group B — Isolated Better Auth user table inside DB_SCHEMA (never touches Supabase auth.users).
 * Students NEVER have rows in auth_users.
 */
export const authUsers = lokaajarSchema.table("auth_users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  email_verified: boolean("email_verified").notNull().default(false),
  name: text("name").notNull(),
  password_hash: text("password_hash"),
  avatar_path: text("avatar_path"),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Group B — Isolated Better Auth active sessions with active tenant & role context for Role Switcher.
 */
export const authSessions = lokaajarSchema.table(
  "auth_sessions",
  {
    id: uuid("id").primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    token_hash: text("token_hash").notNull().unique(),
    active_tenant_id: uuid("active_tenant_id"),
    active_role: text("active_role").$type<StaffRole | null>(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip_address: text("ip_address"),
    user_agent: text("user_agent"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "auth_sessions_active_role_chk",
      sql`${table.active_role} IS NULL OR ${table.active_role} IN ('SCHOOL_ADMIN', 'TEACHER', 'PROCTOR')`
    ),
    index("auth_sessions_user_id_idx").on(table.user_id),
    index("auth_sessions_expires_at_idx").on(table.expires_at),
  ]
);

/**
 * Group B — Isolated Better Auth credentials & provider accounts.
 */
export const authAccounts = lokaajarSchema.table(
  "auth_accounts",
  {
    id: uuid("id").primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    provider_id: text("provider_id").notNull(),
    account_id: text("account_id").notNull(),
    password_hash: text("password_hash"),
    access_token: text("access_token"),
    refresh_token: text("refresh_token"),
    id_token: text("id_token"),
    access_token_expires_at: timestamp("access_token_expires_at", { withTimezone: true }),
    refresh_token_expires_at: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("auth_accounts_provider_account_uidx").on(table.provider_id, table.account_id),
    index("auth_accounts_user_id_idx").on(table.user_id),
  ]
);

/**
 * Group B — Isolated Better Auth short-lived verification & password reset tokens.
 */
export const authVerifications = lokaajarSchema.table(
  "auth_verifications",
  {
    id: uuid("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value_hash: text("value_hash").notNull(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("auth_verifications_identifier_idx").on(table.identifier)]
);
