-- Migration 0001: Multi-tenant FORCE RLS, append-only tenant_audit_logs,
-- read-only Group A privileges, and SECURITY DEFINER login context lookup.
-- Strictly isolated to DB_SCHEMA (no touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA "lokaajar_dev" TO lokaajar_app';

    -- Group A: Global read-only references for runtime role
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON "lokaajar_dev"."subscription_plans" FROM lokaajar_app';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON "lokaajar_dev"."curriculum_cp_references" FROM lokaajar_app';
    EXECUTE 'GRANT SELECT ON "lokaajar_dev"."subscription_plans" TO lokaajar_app';
    EXECUTE 'GRANT SELECT ON "lokaajar_dev"."curriculum_cp_references" TO lokaajar_app';

    -- Group B: Better Auth isolated runtime access
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."auth_users" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."auth_sessions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."auth_accounts" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."auth_verifications" TO lokaajar_app';

    -- Group C: Mutable tenant tables (protected by FORCE RLS)
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."tenants" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."tenant_memberships" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."academic_years" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."classrooms" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."subjects" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."students" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."tenant_subscriptions" TO lokaajar_app';

    -- Group C: Append-only audit log (SELECT + INSERT only)
    EXECUTE 'REVOKE UPDATE, DELETE ON "lokaajar_dev"."tenant_audit_logs" FROM lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT ON "lokaajar_dev"."tenant_audit_logs" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON "lokaajar_dev"."subscription_plans" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON "lokaajar_dev"."curriculum_cp_references" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON "lokaajar_dev"."tenant_audit_logs" FROM PUBLIC;
--> statement-breakpoint
-- Enable + Force Row-Level Security on ALL tenant-scoped Group C tables
ALTER TABLE "lokaajar_dev"."tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenants_tenant_select" ON "lokaajar_dev"."tenants"
  FOR SELECT
  USING ("id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenants_tenant_insert" ON "lokaajar_dev"."tenants"
  FOR INSERT
  WITH CHECK ("id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenants_tenant_update" ON "lokaajar_dev"."tenants"
  FOR UPDATE
  USING ("id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenants_tenant_delete" ON "lokaajar_dev"."tenants"
  FOR DELETE
  USING ("id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_memberships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_memberships" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_memberships_tenant_select" ON "lokaajar_dev"."tenant_memberships"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_memberships_tenant_insert" ON "lokaajar_dev"."tenant_memberships"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_memberships_tenant_update" ON "lokaajar_dev"."tenant_memberships"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_memberships_tenant_delete" ON "lokaajar_dev"."tenant_memberships"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."academic_years" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."academic_years" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "academic_years_tenant_select" ON "lokaajar_dev"."academic_years"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "academic_years_tenant_insert" ON "lokaajar_dev"."academic_years"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "academic_years_tenant_update" ON "lokaajar_dev"."academic_years"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "academic_years_tenant_delete" ON "lokaajar_dev"."academic_years"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."classrooms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."classrooms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "classrooms_tenant_select" ON "lokaajar_dev"."classrooms"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "classrooms_tenant_insert" ON "lokaajar_dev"."classrooms"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "classrooms_tenant_update" ON "lokaajar_dev"."classrooms"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "classrooms_tenant_delete" ON "lokaajar_dev"."classrooms"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."subjects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."subjects" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "subjects_tenant_select" ON "lokaajar_dev"."subjects"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "subjects_tenant_insert" ON "lokaajar_dev"."subjects"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "subjects_tenant_update" ON "lokaajar_dev"."subjects"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "subjects_tenant_delete" ON "lokaajar_dev"."subjects"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."students" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."students" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "students_tenant_select" ON "lokaajar_dev"."students"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "students_tenant_insert" ON "lokaajar_dev"."students"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "students_tenant_update" ON "lokaajar_dev"."students"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "students_tenant_delete" ON "lokaajar_dev"."students"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_subscriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_subscriptions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_subscriptions_tenant_select" ON "lokaajar_dev"."tenant_subscriptions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_subscriptions_tenant_insert" ON "lokaajar_dev"."tenant_subscriptions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_subscriptions_tenant_update" ON "lokaajar_dev"."tenant_subscriptions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_subscriptions_tenant_delete" ON "lokaajar_dev"."tenant_subscriptions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_audit_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_audit_logs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_audit_logs_tenant_select" ON "lokaajar_dev"."tenant_audit_logs"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_audit_logs_tenant_insert" ON "lokaajar_dev"."tenant_audit_logs"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Append-only trigger protection for tenant_audit_logs (blocks direct UPDATE/DELETE,
-- while permitting FK ON DELETE CASCADE during Right to Erasure of parent tenant).
CREATE OR REPLACE FUNCTION "lokaajar_dev"."prevent_tenant_audit_log_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'tenant_audit_logs is append-only; UPDATE is forbidden'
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

    RAISE EXCEPTION 'tenant_audit_logs is append-only; DELETE is forbidden'
      USING ERRCODE = '42501';
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "tenant_audit_logs_append_only_trg" ON "lokaajar_dev"."tenant_audit_logs";
--> statement-breakpoint
CREATE TRIGGER "tenant_audit_logs_append_only_trg"
  BEFORE UPDATE OR DELETE ON "lokaajar_dev"."tenant_audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION "lokaajar_dev"."prevent_tenant_audit_log_mutation"();
--> statement-breakpoint
-- Narrow SECURITY DEFINER helper so Better Auth sign-in can initialize active_tenant_id
-- and active_role without weakening FORCE RLS on tenant_memberships.
CREATE OR REPLACE FUNCTION "lokaajar_dev"."get_user_login_memberships"(p_user_id uuid)
RETURNS TABLE (
  tenant_id uuid,
  roles text[],
  is_active boolean,
  tenant_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT tm."tenant_id", tm."roles", tm."is_active", t."status" AS tenant_status
  FROM "lokaajar_dev"."tenant_memberships" tm
  INNER JOIN "lokaajar_dev"."tenants" t ON t."id" = tm."tenant_id"
  WHERE tm."user_id" = p_user_id
    AND t."status" <> 'DELETION_PENDING'
  ORDER BY tm."is_active" DESC, tm."created_at" ASC;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."get_user_login_memberships"(uuid) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."get_user_login_memberships"(uuid) TO lokaajar_app';
  END IF;
END
$$;
