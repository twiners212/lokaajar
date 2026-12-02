-- Migration 0008: Multi-tenant FORCE RLS on Group E exam engine tables,
-- append-only cascade-aware protection on exam_proctor_logs, lokaajar_app privileges,
-- and narrow SECURITY DEFINER session_code lookup helper for student entry.
-- Strictly isolated to DB_SCHEMA (no touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    -- Group E: Mutable exam tables (protected by FORCE RLS)
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_events" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_sessions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_session_questions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_attempts" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_answers" TO lokaajar_app';

    -- Group E: Append-only proctoring audit log (SELECT + INSERT only)
    EXECUTE 'REVOKE UPDATE, DELETE ON "lokaajar_dev"."exam_proctor_logs" FROM lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT ON "lokaajar_dev"."exam_proctor_logs" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON "lokaajar_dev"."exam_proctor_logs" FROM PUBLIC;
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_events
ALTER TABLE "lokaajar_dev"."exam_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_events_tenant_select" ON "lokaajar_dev"."exam_events"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_events_tenant_insert" ON "lokaajar_dev"."exam_events"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_events_tenant_update" ON "lokaajar_dev"."exam_events"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_events_tenant_delete" ON "lokaajar_dev"."exam_events"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_sessions
ALTER TABLE "lokaajar_dev"."exam_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_sessions_tenant_select" ON "lokaajar_dev"."exam_sessions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_sessions_tenant_insert" ON "lokaajar_dev"."exam_sessions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_sessions_tenant_update" ON "lokaajar_dev"."exam_sessions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_sessions_tenant_delete" ON "lokaajar_dev"."exam_sessions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_session_questions
ALTER TABLE "lokaajar_dev"."exam_session_questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_session_questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_session_questions_tenant_select" ON "lokaajar_dev"."exam_session_questions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_session_questions_tenant_insert" ON "lokaajar_dev"."exam_session_questions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_session_questions_tenant_update" ON "lokaajar_dev"."exam_session_questions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_session_questions_tenant_delete" ON "lokaajar_dev"."exam_session_questions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_attempts
ALTER TABLE "lokaajar_dev"."exam_attempts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_attempts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_attempts_tenant_select" ON "lokaajar_dev"."exam_attempts"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_attempts_tenant_insert" ON "lokaajar_dev"."exam_attempts"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_attempts_tenant_update" ON "lokaajar_dev"."exam_attempts"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_attempts_tenant_delete" ON "lokaajar_dev"."exam_attempts"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_answers
ALTER TABLE "lokaajar_dev"."exam_answers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_answers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_answers_tenant_select" ON "lokaajar_dev"."exam_answers"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_answers_tenant_insert" ON "lokaajar_dev"."exam_answers"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_answers_tenant_update" ON "lokaajar_dev"."exam_answers"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_answers_tenant_delete" ON "lokaajar_dev"."exam_answers"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_proctor_logs (append-only: SELECT + INSERT only)
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_proctor_logs_tenant_select" ON "lokaajar_dev"."exam_proctor_logs"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_proctor_logs_tenant_insert" ON "lokaajar_dev"."exam_proctor_logs"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Append-only trigger protection for exam_proctor_logs (blocks direct UPDATE/DELETE,
-- while permitting FK ON DELETE CASCADE when parent tenant/exam_session/attempt is erased).
CREATE OR REPLACE FUNCTION "lokaajar_dev"."prevent_exam_proctor_logs_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'exam_proctor_logs is append-only; UPDATE is forbidden'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 0
      AND (
        NOT EXISTS (
          SELECT 1
          FROM "lokaajar_dev"."tenants" t
          WHERE t."id" = OLD."tenant_id"
        )
        OR NOT EXISTS (
          SELECT 1
          FROM "lokaajar_dev"."exam_sessions" s
          WHERE s."id" = OLD."exam_session_id"
        )
        OR NOT EXISTS (
          SELECT 1
          FROM "lokaajar_dev"."exam_attempts" a
          WHERE a."id" = OLD."attempt_id"
        )
      )
    THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'exam_proctor_logs is append-only; DELETE is forbidden'
      USING ERRCODE = '42501';
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "exam_proctor_logs_append_only_trg" ON "lokaajar_dev"."exam_proctor_logs";
--> statement-breakpoint
CREATE TRIGGER "exam_proctor_logs_append_only_trg"
  BEFORE UPDATE OR DELETE ON "lokaajar_dev"."exam_proctor_logs"
  FOR EACH ROW
  EXECUTE FUNCTION "lokaajar_dev"."prevent_exam_proctor_logs_mutation"();
--> statement-breakpoint
-- Narrow SECURITY DEFINER lookup for student exam entry by session_code without weakening
-- FORCE ROW LEVEL SECURITY on exam_sessions.
CREATE OR REPLACE FUNCTION "lokaajar_dev"."resolve_exam_session_by_code"(p_session_code text)
RETURNS TABLE (
  exam_session_id uuid,
  tenant_id uuid,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT
    es."id" AS exam_session_id,
    es."tenant_id",
    es."status"
  FROM "lokaajar_dev"."exam_sessions" es
  INNER JOIN "lokaajar_dev"."tenants" t ON t."id" = es."tenant_id"
  WHERE es."session_code" = upper(trim(p_session_code))
    AND t."status" = 'ACTIVE'
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."resolve_exam_session_by_code"(text) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."resolve_exam_session_by_code"(text) TO lokaajar_app';
  END IF;
END
$$;
