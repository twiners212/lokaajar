-- Migration 0012: Multi-tenant FORCE RLS on M6 tables (`payment_transactions`,
-- `game_sessions`, `game_participants`, `game_responses`), `lokaajar_app` privileges,
-- and narrow SECURITY DEFINER helpers for game room_code lookup & UU PDP erasure lifecycle.
-- Strictly isolated to DB_SCHEMA (zero touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."payment_transactions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."game_sessions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."game_participants" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."game_responses" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Enable + Force Row-Level Security on payment_transactions
ALTER TABLE "lokaajar_dev"."payment_transactions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."payment_transactions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "payment_transactions_tenant_select" ON "lokaajar_dev"."payment_transactions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "payment_transactions_tenant_insert" ON "lokaajar_dev"."payment_transactions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "payment_transactions_tenant_update" ON "lokaajar_dev"."payment_transactions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "payment_transactions_tenant_delete" ON "lokaajar_dev"."payment_transactions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on game_sessions
ALTER TABLE "lokaajar_dev"."game_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "game_sessions_tenant_select" ON "lokaajar_dev"."game_sessions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_sessions_tenant_insert" ON "lokaajar_dev"."game_sessions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_sessions_tenant_update" ON "lokaajar_dev"."game_sessions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_sessions_tenant_delete" ON "lokaajar_dev"."game_sessions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on game_participants
ALTER TABLE "lokaajar_dev"."game_participants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_participants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "game_participants_tenant_select" ON "lokaajar_dev"."game_participants"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_participants_tenant_insert" ON "lokaajar_dev"."game_participants"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_participants_tenant_update" ON "lokaajar_dev"."game_participants"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_participants_tenant_delete" ON "lokaajar_dev"."game_participants"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on game_responses
ALTER TABLE "lokaajar_dev"."game_responses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_responses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "game_responses_tenant_select" ON "lokaajar_dev"."game_responses"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_responses_tenant_insert" ON "lokaajar_dev"."game_responses"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_responses_tenant_update" ON "lokaajar_dev"."game_responses"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "game_responses_tenant_delete" ON "lokaajar_dev"."game_responses"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Narrow SECURITY DEFINER lookup for accountless student game entry by room_code
CREATE OR REPLACE FUNCTION "lokaajar_dev"."resolve_game_session_by_code"(p_room_code text)
RETURNS TABLE (
  game_session_id uuid,
  tenant_id uuid,
  status text,
  game_mode text,
  play_mode text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT
    gs."id" AS game_session_id,
    gs."tenant_id",
    gs."status",
    gs."game_mode",
    gs."play_mode"
  FROM "lokaajar_dev"."game_sessions" gs
  INNER JOIN "lokaajar_dev"."tenants" t ON t."id" = gs."tenant_id"
  WHERE gs."room_code" = upper(trim(p_room_code))
    AND t."status" = 'ACTIVE'
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."resolve_game_session_by_code"(text) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."resolve_game_session_by_code"(text) TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Narrow SECURITY DEFINER lookup allowing an authenticated SCHOOL_ADMIN who re-logged in
-- during the 7-day DELETION_PENDING grace window to inspect or cancel pending tenant deletion
-- without weakening get_user_login_memberships or FORCE RLS.
CREATE OR REPLACE FUNCTION "lokaajar_dev"."get_user_pending_deletion_tenants"(p_user_id uuid)
RETURNS TABLE (
  tenant_id uuid,
  roles text[],
  deletion_requested_at timestamptz,
  deletion_scheduled_for timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT
    tm."tenant_id",
    tm."roles",
    t."deletion_requested_at",
    t."deletion_scheduled_for"
  FROM "lokaajar_dev"."tenant_memberships" tm
  INNER JOIN "lokaajar_dev"."tenants" t ON t."id" = tm."tenant_id"
  WHERE tm."user_id" = p_user_id
    AND tm."is_active" = true
    AND 'SCHOOL_ADMIN' = ANY(tm."roles")
    AND t."status" = 'DELETION_PENDING'
  ORDER BY t."deletion_requested_at" DESC NULLS LAST;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."get_user_pending_deletion_tenants"(uuid) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."get_user_pending_deletion_tenants"(uuid) TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Narrow SECURITY DEFINER helper to list tenants whose 7-day DELETION_PENDING window has elapsed
CREATE OR REPLACE FUNCTION "lokaajar_dev"."list_due_deletion_tenants"(p_now timestamptz)
RETURNS TABLE (
  tenant_id uuid,
  deletion_scheduled_for timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT
    t."id" AS tenant_id,
    t."deletion_scheduled_for"
  FROM "lokaajar_dev"."tenants" t
  WHERE t."status" = 'DELETION_PENDING'
    AND t."deletion_scheduled_for" IS NOT NULL
    AND t."deletion_scheduled_for" <= p_now
  ORDER BY t."deletion_scheduled_for" ASC;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."list_due_deletion_tenants"(timestamptz) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."list_due_deletion_tenants"(timestamptz) TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Narrow SECURITY DEFINER helper to purge orphaned auth_users after Right to Erasure
-- ONLY when the user has zero remaining memberships or authored content in any remaining tenant.
CREATE OR REPLACE FUNCTION "lokaajar_dev"."purge_unaffiliated_auth_users"(p_user_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  IF p_user_ids IS NULL OR cardinality(p_user_ids) = 0 THEN
    RETURN 0;
  END IF;

  DELETE FROM "lokaajar_dev"."auth_users" u
  WHERE u."id" = ANY(p_user_ids)
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."tenant_memberships" tm WHERE tm."user_id" = u."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."curriculum_documents" cd WHERE cd."author_id" = u."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."question_banks" qb WHERE qb."author_id" = u."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."exam_sessions" es WHERE es."created_by" = u."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."attendance_sessions" ats WHERE ats."teacher_id" = u."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "lokaajar_dev"."game_sessions" gs WHERE gs."host_user_id" = u."id"
    );

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."purge_unaffiliated_auth_users"(uuid[]) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."purge_unaffiliated_auth_users"(uuid[]) TO lokaajar_app';
  END IF;
END
$$;
