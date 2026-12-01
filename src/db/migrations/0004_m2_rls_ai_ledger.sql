-- Migration 0004: Multi-tenant FORCE RLS on question_banks, questions, ai_quota_ledger,
-- append-only cascade-aware protection on ai_quota_ledger, and lokaajar_app privileges.
-- Strictly isolated to DB_SCHEMA (no touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    -- Group D: Mutable question bank tables (protected by FORCE RLS)
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."question_banks" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."questions" TO lokaajar_app';

    -- Group C/D: Append-only AI quota ledger (SELECT + INSERT only)
    EXECUTE 'REVOKE UPDATE, DELETE ON "lokaajar_dev"."ai_quota_ledger" FROM lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT ON "lokaajar_dev"."ai_quota_ledger" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON "lokaajar_dev"."ai_quota_ledger" FROM PUBLIC;
--> statement-breakpoint
-- Enable + Force Row-Level Security on question_banks
ALTER TABLE "lokaajar_dev"."question_banks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."question_banks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "question_banks_tenant_select" ON "lokaajar_dev"."question_banks"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "question_banks_tenant_insert" ON "lokaajar_dev"."question_banks"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "question_banks_tenant_update" ON "lokaajar_dev"."question_banks"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "question_banks_tenant_delete" ON "lokaajar_dev"."question_banks"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on questions
ALTER TABLE "lokaajar_dev"."questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "questions_tenant_select" ON "lokaajar_dev"."questions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "questions_tenant_insert" ON "lokaajar_dev"."questions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "questions_tenant_update" ON "lokaajar_dev"."questions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "questions_tenant_delete" ON "lokaajar_dev"."questions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on ai_quota_ledger (append-only: SELECT + INSERT only)
ALTER TABLE "lokaajar_dev"."ai_quota_ledger" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."ai_quota_ledger" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "ai_quota_ledger_tenant_select" ON "lokaajar_dev"."ai_quota_ledger"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "ai_quota_ledger_tenant_insert" ON "lokaajar_dev"."ai_quota_ledger"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Append-only trigger protection for ai_quota_ledger (blocks direct UPDATE/DELETE,
-- while permitting FK ON DELETE CASCADE during Right to Erasure of parent tenant).
CREATE OR REPLACE FUNCTION "lokaajar_dev"."prevent_ai_quota_ledger_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'ai_quota_ledger is append-only; UPDATE is forbidden'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 0
      AND NOT EXISTS (
        SELECT 1
        FROM "lokaajar_dev"."tenants" t
        WHERE t."id" = OLD."tenant_id"
      )
    THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'ai_quota_ledger is append-only; DELETE is forbidden'
      USING ERRCODE = '42501';
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "ai_quota_ledger_append_only_trg" ON "lokaajar_dev"."ai_quota_ledger";
--> statement-breakpoint
CREATE TRIGGER "ai_quota_ledger_append_only_trg"
  BEFORE UPDATE OR DELETE ON "lokaajar_dev"."ai_quota_ledger"
  FOR EACH ROW
  EXECUTE FUNCTION "lokaajar_dev"."prevent_ai_quota_ledger_mutation"();
