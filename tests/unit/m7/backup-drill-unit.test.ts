import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assertValidRestoreDrillSchema,
  assertValidSourceSchema,
  buildLibpqEnv,
  buildPgDumpArgs,
  buildPgRestoreToSqlArgs,
  buildPsqlExecuteArgs,
  buildTempDrillSchemaName,
  checkPostgresClientTools,
  inspectRewrittenSqlForCoexistence,
  parseCliArgs,
  redactConnectionString,
  rewriteDumpSqlForDrillSchema,
  runBackupRestoreDrill,
  type CommandExecFn,
  type SchemaVerificationSummary,
} from "../../../scripts/db-backup-restore-drill";

describe("M7 logical backup & restore drill (scripts/db-backup-restore-drill.ts)", () => {
  describe("schema guards & shared-Supabase coexistence", () => {
    it("unconditionally rejects public, auth, and system schemas as source or restore target", () => {
      for (const forbidden of [
        "public",
        "PUBLIC",
        "auth",
        "AUTH",
        "pg_catalog",
        "information_schema",
      ]) {
        expect(() => assertValidSourceSchema(forbidden)).toThrow(/Forbidden source schema/i);
        expect(() => assertValidSourceSchema(forbidden, { allowProductionBackup: true })).toThrow(
          /Forbidden source schema/i
        );
        expect(() => assertValidRestoreDrillSchema(forbidden)).toThrow(
          /Forbidden restore\/drop schema/i
        );
      }
    });

    it("rejects production lokaajar without explicit backup flag, and never permits restoring/dropping lokaajar", () => {
      expect(() => assertValidSourceSchema("lokaajar")).toThrow(
        /Refusing to target production schema "lokaajar"/i
      );
      expect(assertValidSourceSchema("lokaajar", { allowProductionBackup: true })).toBe("lokaajar");

      for (const reserved of ["lokaajar", "lokaajar_dev", "lokaajar_test", "lokaajar_staging"]) {
        expect(() => assertValidRestoreDrillSchema(reserved)).toThrow(
          /Forbidden restore\/drop schema/i
        );
      }
    });

    it("validates temporary drill schema names strictly under lokaajar_restore_drill_* prefix", () => {
      const generated = buildTempDrillSchemaName(new Date("2026-12-02T08:15:30Z"));
      expect(generated).toMatch(/^lokaajar_restore_drill_20261202081530_[a-f0-9]{6}$/);
      expect(generated.length).toBeLessThanOrEqual(63);
      expect(assertValidRestoreDrillSchema(generated)).toBe(generated);

      expect(() => assertValidRestoreDrillSchema("other_schema_drill")).toThrow(
        /Invalid ephemeral drill schema/i
      );
    });
  });

  describe("execFileSync argument safety & credential redaction", () => {
    it("builds array args for pg_dump/pg_restore/psql with no credentials in argv", () => {
      const dumpArgs = buildPgDumpArgs({
        sourceSchema: "lokaajar_test",
        dumpFilePath: "/tmp/lokaajar_test.dump",
      });
      expect(dumpArgs).toEqual([
        "--schema",
        "lokaajar_test",
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--file",
        "/tmp/lokaajar_test.dump",
      ]);

      expect(
        buildPgRestoreToSqlArgs({
          dumpFilePath: "/tmp/lokaajar_test.dump",
          outputSqlPath: "/tmp/raw.sql",
        })
      ).toEqual([
        "--no-owner",
        "--no-privileges",
        "--file",
        "/tmp/raw.sql",
        "/tmp/lokaajar_test.dump",
      ]);

      expect(buildPsqlExecuteArgs({ sqlFilePath: "/tmp/rewritten.sql" })).toEqual([
        "--set",
        "ON_ERROR_STOP=1",
        "--single-transaction",
        "--file",
        "/tmp/rewritten.sql",
      ]);
    });

    it("extracts libpq env vars cleanly and redacts connection URLs", () => {
      const url =
        "postgresql://lokaajar_migrator:SuperSecretPass!@db.example.supabase.co:5432/postgres";
      const env = buildLibpqEnv(url, { NODE_ENV: "test" });
      expect(env.PGHOST).toBe("db.example.supabase.co");
      expect(env.PGPORT).toBe("5432");
      expect(env.PGUSER).toBe("lokaajar_migrator");
      expect(env.PGPASSWORD).toBe("SuperSecretPass!");
      expect(env.PGDATABASE).toBe("postgres");
      expect(env.PGSSLMODE).toBe("require");

      const redacted = redactConnectionString(url);
      expect(redacted).not.toContain("SuperSecretPass!");
      expect(redacted).toBe("postgresql://[REDACTED]@db.example.supabase.co:5432/postgres");
    });

    it("never uses shell interpolation (execSync/exec/shell:true) or supabase db reset in script source", () => {
      const scriptSource = fs.readFileSync(
        path.resolve(process.cwd(), "scripts/db-backup-restore-drill.ts"),
        "utf8"
      );
      expect(scriptSource).toContain("execFileSync");
      expect(scriptSource).not.toMatch(/\bexecSync\b/);
      expect(scriptSource).not.toMatch(/\bshell\s*:\s*true\b/);
      expect(scriptSource).not.toMatch(/\bsupabase\s+db\s+reset\b/i);
    });
  });

  describe("SQL schema rewriting & coexistence verification", () => {
    it("rewrites schema DDL, policies, functions, search_path, and COPY headers while preserving COPY data & game check literals", () => {
      const sampleDumpSql = [
        "-- PostgreSQL database dump",
        "CREATE SCHEMA lokaajar;",
        "SET search_path = lokaajar, pg_catalog;",
        'CREATE TABLE "lokaajar"."game_sessions" (',
        '  "id" uuid PRIMARY KEY NOT NULL,',
        '  "realtime_channel" text NOT NULL,',
        '  CONSTRAINT "game_sessions_realtime_channel_chk" CHECK ("lokaajar"."game_sessions"."realtime_channel" = (\'lokaajar:game:\' || "lokaajar"."game_sessions"."id"::text))',
        ");",
        'ALTER TABLE "lokaajar"."game_sessions" FORCE ROW LEVEL SECURITY;',
        "CREATE POLICY \"game_sessions_tenant_select\" ON lokaajar.game_sessions FOR SELECT USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);",
        "CREATE FUNCTION lokaajar.get_user_login_memberships(p_user_id uuid) RETURNS TABLE(tenant_id uuid)",
        "    LANGUAGE sql STABLE SECURITY DEFINER",
        "    SET search_path TO 'lokaajar', 'pg_catalog', 'pg_temp'",
        '    AS $$ SELECT tm."tenant_id" FROM "lokaajar"."tenant_memberships" tm; $$;',
        "SELECT pg_catalog.setval('lokaajar.__drizzle_migrations_id_seq', 13, true);",
        "COPY lokaajar.tenants (id, name) FROM stdin;",
        "01950000-0000-7000-8000-000000000001\tSekolah lokaajar.example.id",
        "\\.",
      ].join("\n");

      const drillSchema = "lokaajar_restore_drill_20261202_abc123";
      const rewritten = rewriteDumpSqlForDrillSchema(sampleDumpSql, "lokaajar", drillSchema);

      expect(rewritten).toContain(`CREATE SCHEMA IF NOT EXISTS "${drillSchema}";`);
      expect(rewritten).toContain(`SET search_path = ${drillSchema}, pg_catalog;`);
      expect(rewritten).toContain(`CREATE TABLE "${drillSchema}"."game_sessions"`);
      expect(rewritten).toContain(`'lokaajar:game:'`);
      expect(rewritten).toContain(
        `ALTER TABLE "${drillSchema}"."game_sessions" FORCE ROW LEVEL SECURITY;`
      );
      expect(rewritten).toContain(`ON ${drillSchema}.game_sessions FOR SELECT`);
      expect(rewritten).toContain(`CREATE FUNCTION ${drillSchema}.get_user_login_memberships`);
      expect(rewritten).toContain(`SET search_path TO '${drillSchema}', 'pg_catalog', 'pg_temp'`);
      expect(rewritten).toContain(`FROM "${drillSchema}"."tenant_memberships"`);
      expect(rewritten).toContain(`setval('${drillSchema}.__drizzle_migrations_id_seq'`);
      expect(rewritten).toContain(`COPY ${drillSchema}.tenants (id, name) FROM stdin;`);
      expect(rewritten).toContain("Sekolah lokaajar.example.id");
      expect(() => inspectRewrittenSqlForCoexistence(rewritten)).not.toThrow();
    });

    it("rejects rewritten SQL if any reference to public. or auth. is present", () => {
      const unsafeSql = `CREATE TABLE lokaajar_restore_drill_abc1.bad (id uuid REFERENCES public.users(id));`;
      expect(() => inspectRewrittenSqlForCoexistence(unsafeSql)).toThrow(
        /shared-Supabase safety guard/i
      );
    });
  });

  describe("tool detection, CLI parsing & drill orchestration", () => {
    it("reports missing vs installed PostgreSQL client tools cleanly", () => {
      const missingAll: CommandExecFn = () => {
        throw new Error("ENOENT");
      };
      const statusMissing = checkPostgresClientTools(missingAll);
      expect(statusMissing.allAvailable).toBe(false);
      expect(statusMissing.missing).toEqual(["pg_dump", "pg_restore", "psql"]);

      const allPresent: CommandExecFn = (bin) => Buffer.from(`${bin} (PostgreSQL) 16.4\n`);
      const statusOk = checkPostgresClientTools(allPresent);
      expect(statusOk.allAvailable).toBe(true);
      expect(statusOk.missing).toEqual([]);
      expect(statusOk.pgDump.version).toContain("16.4");
    });

    it("supports --dry-run cleanly even when pg_dump/pg_restore are missing locally", async () => {
      const execSpy = vi.fn<CommandExecFn>(() => {
        throw new Error("ENOENT");
      });

      const report = await runBackupRestoreDrill(
        {
          sourceSchema: "lokaajar_test",
          connectionString: "postgresql://migrator:secret@localhost:5432/postgres",
          dryRun: true,
          suffix: "dry01",
        },
        { execFile: execSpy }
      );

      expect(report.mode).toBe("dry-run");
      expect(report.sourceSchema).toBe("lokaajar_test");
      expect(report.tempSchema).toBe("lokaajar_restore_drill_dry01");
      expect(report.redactedDatabaseTarget).toBe("postgresql://[REDACTED]@localhost:5432/postgres");
      expect(report.tools.allAvailable).toBe(false);
      expect(report.plannedCommands.map((c) => c.binary)).toEqual([
        "pg_dump",
        "pg_restore",
        "psql",
      ]);
      expect(report.plannedCommands[0]?.args).toContain("--format=custom");
      expect(report.plannedCommands[0]?.args).toContain("--no-owner");
      expect(report.plannedCommands[0]?.args).toContain("--no-privileges");
      expect(report.cleanupVerified).toBe(true);
    });

    it("runs full live drill workflow with array args and guarantees DROP SCHEMA cleanup in finally even on verification failure", async () => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lokaajar-unit-drill-"));
      try {
        const execCalls: Array<{ bin: string; args: readonly string[] }> = [];
        const execMock: CommandExecFn = (bin, args) => {
          execCalls.push({ bin, args });
          if (args[0] === "--version") {
            return Buffer.from(`${bin} (PostgreSQL) 16.4`);
          }
          if (bin === "pg_dump") {
            const fileIdx = args.indexOf("--file");
            fs.writeFileSync(args[fileIdx + 1] as string, "MOCK_CUSTOM_DUMP", "utf8");
          }
          if (bin === "pg_restore") {
            const fileIdx = args.indexOf("--file");
            fs.writeFileSync(
              args[fileIdx + 1] as string,
              'CREATE SCHEMA lokaajar_test;\nCREATE TABLE "lokaajar_test"."tenants" (id uuid);',
              "utf8"
            );
          }
          return Buffer.from("");
        };

        const mockSummary: SchemaVerificationSummary = {
          sourceSchema: "lokaajar_test",
          drillSchema: "lokaajar_restore_drill_live01",
          tableCount: 28,
          rowCountMismatches: [],
          rlsTablesChecked: 22,
          rlsParityPassed: true,
          rlsParityMismatches: [],
          policyParityPassed: true,
          policyParityMismatches: [],
          seedCountsVerified: true,
          failClosedRlsProbePassed: true,
          test003Executed: false,
        };

        const dropMock = vi.fn(async () => []);
        const test003Mock = vi.fn();

        const report = await runBackupRestoreDrill(
          {
            sourceSchema: "lokaajar_test",
            connectionString: "postgresql://migrator:secret@localhost:5432/postgres",
            suffix: "live01",
            withTest003: true,
          },
          {
            execFile: execMock,
            verifyRestoredSchema: async () => mockSummary,
            dropDrillSchema: dropMock,
            runTest003Suites: test003Mock,
          }
        );

        expect(report.mode).toBe("live-drill");
        expect(report.cleanupVerified).toBe(true);
        expect(report.verification?.test003Executed).toBe(true);
        expect(dropMock).toHaveBeenCalledWith(
          "postgresql://migrator:secret@localhost:5432/postgres",
          "lokaajar_restore_drill_live01"
        );
        expect(test003Mock).toHaveBeenCalledTimes(1);
        expect(execCalls.some((c) => c.bin === "pg_dump")).toBe(true);
        expect(execCalls.some((c) => c.bin === "pg_restore")).toBe(true);
        expect(execCalls.some((c) => c.bin === "psql")).toBe(true);

        // Ensure finally STILL runs dropDrillSchema when verification throws
        const dropOnErrorMock = vi.fn(async () => []);
        await expect(
          runBackupRestoreDrill(
            {
              sourceSchema: "lokaajar_test",
              connectionString: "postgresql://migrator:secret@localhost:5432/postgres",
              suffix: "fail01",
            },
            {
              execFile: execMock,
              verifyRestoredSchema: async () => {
                throw new Error("Simulated RLS parity failure");
              },
              dropDrillSchema: dropOnErrorMock,
            }
          )
        ).rejects.toThrow("Simulated RLS parity failure");

        expect(dropOnErrorMock).toHaveBeenCalledWith(
          "postgresql://migrator:secret@localhost:5432/postgres",
          "lokaajar_restore_drill_fail01"
        );
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });

    it("parses CLI flags cleanly and rejects unknown flags", () => {
      const parsed = parseCliArgs(
        ["--source-schema", "lokaajar_test", "--dry-run", "--with-test-003"],
        "lokaajar_dev"
      );
      expect(parsed).toMatchObject({
        sourceSchema: "lokaajar_test",
        dryRun: true,
        withTest003: true,
      });

      expect(() => parseCliArgs(["--unknown-flag"])).toThrow(/Unknown CLI argument/i);
    });
  });
});
