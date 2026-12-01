import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import {
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
} from "../db/schema/group-b-auth";
import { getDbSchemaName } from "../db/schema/schema-base";
import type { StaffRole } from "../db/schema/types";
import { getEnv } from "./env";
import { generateUuidV7, isValidUuid } from "./uuid";
import { validatePasswordStrength } from "../modules/identity-tenant/password-policy";

interface LoginMembershipRow {
  tenant_id: string;
  roles: StaffRole[];
  is_active: boolean;
  tenant_status: string;
}

function resolveInitialRole(roles: readonly StaffRole[]): StaffRole | null {
  if (roles.includes("SCHOOL_ADMIN")) {
    return "SCHOOL_ADMIN";
  }
  if (roles.includes("TEACHER")) {
    return "TEACHER";
  }
  return roles[0] ?? null;
}

function createAuthInstance() {
  const env = getEnv();
  const db = getDb();

  return betterAuth({
    appName: "LokaAjar",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: [env.NEXT_PUBLIC_APP_URL, env.BETTER_AUTH_URL],
    disabledPaths: ["/sign-up/email"],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        auth_users: authUsers,
        auth_sessions: authSessions,
        auth_accounts: authAccounts,
        auth_verifications: authVerifications,
      },
    }),
    user: {
      modelName: "auth_users",
      fields: {
        emailVerified: "email_verified",
        image: "avatar_path",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    session: {
      modelName: "auth_sessions",
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      fields: {
        userId: "user_id",
        token: "token_hash",
        expiresAt: "expires_at",
        ipAddress: "ip_address",
        userAgent: "user_agent",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
      additionalFields: {
        activeTenantId: {
          type: "string",
          required: false,
          fieldName: "active_tenant_id",
          input: false,
        },
        activeRole: {
          type: "string",
          required: false,
          fieldName: "active_role",
          input: false,
        },
      },
    },
    account: {
      modelName: "auth_accounts",
      fields: {
        accountId: "account_id",
        providerId: "provider_id",
        userId: "user_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        scope: "scope",
        password: "password_hash",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    verification: {
      modelName: "auth_verifications",
      storeIdentifier: "hashed",
      fields: {
        value: "value_hash",
        expiresAt: "expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: 60 * 30,
      revokeSessionsOnPasswordReset: true,
    },
    advanced: {
      cookiePrefix: "lokaajar",
      useSecureCookies: env.NODE_ENV === "production",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      },
      database: {
        generateId: () => generateUuidV7(),
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/reset-password" || ctx.path === "/change-password") {
          const body = ctx.body as
            { newPassword?: unknown; revokeOtherSessions?: unknown } | undefined;
          if (typeof body?.newPassword === "string") {
            const check = validatePasswordStrength(body.newPassword);
            if (!check.valid) {
              throw new APIError("BAD_REQUEST", {
                message: check.message ?? "Kata sandi tidak memenuhi kebijakan keamanan.",
              });
            }
          }

          if (ctx.path === "/change-password" && body && typeof body === "object") {
            return {
              context: {
                body: {
                  ...body,
                  revokeOtherSessions: true,
                },
              },
            };
          }
        }
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const presetTenantId =
              typeof session.activeTenantId === "string" && isValidUuid(session.activeTenantId)
                ? session.activeTenantId
                : null;
            const presetRole = typeof session.activeRole === "string" ? session.activeRole : null;

            if (presetTenantId) {
              return {
                data: {
                  ...session,
                  activeTenantId: presetTenantId,
                  activeRole: presetRole,
                },
              };
            }

            const schemaName = getDbSchemaName();
            const fnIdentifier = sql.raw(`"${schemaName}"."get_user_login_memberships"`);
            const result = await getDb().execute(
              sql`SELECT tenant_id, roles, is_active, tenant_status FROM ${fnIdentifier}(${session.userId}::uuid)`
            );
            const rows = result as unknown as LoginMembershipRow[];

            if (!Array.isArray(rows) || rows.length === 0) {
              return { data: session };
            }

            const selected =
              rows.find((row) => row.is_active && row.tenant_status === "ACTIVE") ??
              rows.find((row) => row.is_active) ??
              rows[0];
            if (!selected) {
              return { data: session };
            }

            const activeRole = resolveInitialRole(selected.roles ?? []);
            return {
              data: {
                ...session,
                activeTenantId: selected.tenant_id,
                activeRole,
              },
            };
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type LokaAjarAuth = ReturnType<typeof createAuthInstance>;

let cachedAuth: LokaAjarAuth | null = null;

export function getAuth(): LokaAjarAuth {
  if (!cachedAuth) {
    cachedAuth = createAuthInstance();
  }
  return cachedAuth;
}

export function resetAuthInstanceForTests(): void {
  cachedAuth = null;
}
