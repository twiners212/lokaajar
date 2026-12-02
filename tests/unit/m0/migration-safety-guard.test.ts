import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { inspectSqlSafety, stripSqlComments } from "../../../scripts/migration-safety-guard";

describe("M0 migration safety guard (scripts/migration-safety-guard.ts)", () => {
  it("allows clean SQL operating exclusively on isolated lokaajar_dev schema", () => {
    const cleanSql = `
      CREATE SCHEMA IF NOT EXISTS lokaajar_dev;
      CREATE TABLE lokaajar_dev.tenants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL
      );
      ALTER TABLE lokaajar_dev.tenants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE lokaajar_dev.tenants FORCE ROW LEVEL SECURITY;
    `;

    const result = inspectSqlSafety(cleanSql, "0001_init.sql");

    expect(result.safe).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("allows scripts/supabase-bootstrap.sql without any violations", () => {
    const bootstrapPath = path.resolve(process.cwd(), "scripts/supabase-bootstrap.sql");
    const sqlContent = fs.readFileSync(bootstrapPath, "utf8");

    const result = inspectSqlSafety(sqlContent, "scripts/supabase-bootstrap.sql");

    expect(result.safe).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("ignores forbidden tokens inside SQL line and block comments while preserving line numbers", () => {
    const sqlWithComments = [
      "-- Reminder: never touch public.users or auth.users or DROP SCHEMA",
      "/* Also never run TRUNCATE or supabase db reset */",
      "CREATE TABLE lokaajar_dev.audit_events (",
      "  id uuid PRIMARY KEY",
      ");",
    ].join("\n");

    const stripped = stripSqlComments(sqlWithComments);
    expect(stripped.split("\n")).toHaveLength(5);

    const result = inspectSqlSafety(sqlWithComments, "commented.sql");
    expect(result.safe).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("rejects references to public.users and auth.users", () => {
    const sql = [
      "SELECT id FROM lokaajar_dev.schools;",
      "SELECT * FROM public.users;",
      'INSERT INTO "auth".users (id) VALUES (gen_random_uuid());',
    ].join("\n");

    const result = inspectSqlSafety(sql, "bad_schema.sql");

    expect(result.safe).toBe(false);
    expect(result.violations).toHaveLength(2);
    expect(result.violations[0]).toMatchObject({
      rule: "FORBIDDEN_PUBLIC_SCHEMA",
      line: 2,
    });
    expect(result.violations[1]).toMatchObject({
      rule: "FORBIDDEN_AUTH_SCHEMA",
      line: 3,
    });
  });

  it("rejects DROP SCHEMA, TRUNCATE, and supabase db reset", () => {
    const sql = [
      "DROP SCHEMA lokaajar_dev CASCADE;",
      "TRUNCATE TABLE lokaajar_dev.schools;",
      "supabase db reset",
    ].join("\n");

    const result = inspectSqlSafety(sql, "destructive.sql");

    expect(result.safe).toBe(false);
    expect(result.violations.map((v) => v.rule)).toEqual([
      "FORBIDDEN_DROP_SCHEMA",
      "FORBIDDEN_TRUNCATE",
      "FORBIDDEN_SUPABASE_RESET",
    ]);
    expect(result.violations.map((v) => v.line)).toEqual([1, 2, 3]);
  });

  it("flags schema-level public/auth statements while keeping REVOKE ALL ON SCHEMA ... FROM PUBLIC safe", () => {
    const unsafeSql = [
      "SET search_path = public;",
      "GRANT USAGE ON SCHEMA auth TO lokaajar_app;",
      "ALTER SCHEMA public OWNER TO postgres;",
    ].join("\n");

    const unsafeResult = inspectSqlSafety(unsafeSql, "schema_escape.sql");
    expect(unsafeResult.safe).toBe(false);
    expect(unsafeResult.violations.length).toBeGreaterThanOrEqual(3);
    expect(unsafeResult.violations.map((v) => v.line)).toEqual([1, 2, 3]);

    const safeRevokeSql = [
      "REVOKE ALL ON SCHEMA lokaajar_dev FROM PUBLIC;",
      "REVOKE ALL ON SCHEMA lokaajar_test FROM PUBLIC;",
    ].join("\n");
    const safeResult = inspectSqlSafety(safeRevokeSql, "revoke_public_role.sql");
    expect(safeResult.safe).toBe(true);
    expect(safeResult.violations).toEqual([]);

    const bootstrapPath = path.resolve(process.cwd(), "scripts/supabase-bootstrap.sql");
    const bootstrapSql = fs.readFileSync(bootstrapPath, "utf8");
    const bootstrapResult = inspectSqlSafety(bootstrapSql, "scripts/supabase-bootstrap.sql");
    expect(bootstrapResult.safe).toBe(true);
    expect(bootstrapResult.violations).toEqual([]);
  });
});
