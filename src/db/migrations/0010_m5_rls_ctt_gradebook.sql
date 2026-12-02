-- Migration 0010: Multi-tenant FORCE RLS on M5 tables (`exam_item_analyses`,
-- `gradebook_columns`, `gradebook_entries`, `attendance_sessions`, `attendance_records`)
-- and `lokaajar_app` runtime privileges.
-- Strictly isolated to DB_SCHEMA (zero touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."exam_item_analyses" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."gradebook_columns" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."gradebook_entries" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."attendance_sessions" TO lokaajar_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."attendance_records" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Enable + Force Row-Level Security on exam_item_analyses
ALTER TABLE "lokaajar_dev"."exam_item_analyses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_item_analyses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "exam_item_analyses_tenant_select" ON "lokaajar_dev"."exam_item_analyses"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_item_analyses_tenant_insert" ON "lokaajar_dev"."exam_item_analyses"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_item_analyses_tenant_update" ON "lokaajar_dev"."exam_item_analyses"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "exam_item_analyses_tenant_delete" ON "lokaajar_dev"."exam_item_analyses"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on gradebook_columns
ALTER TABLE "lokaajar_dev"."gradebook_columns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gradebook_columns_tenant_select" ON "lokaajar_dev"."gradebook_columns"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_columns_tenant_insert" ON "lokaajar_dev"."gradebook_columns"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_columns_tenant_update" ON "lokaajar_dev"."gradebook_columns"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_columns_tenant_delete" ON "lokaajar_dev"."gradebook_columns"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on gradebook_entries
ALTER TABLE "lokaajar_dev"."gradebook_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gradebook_entries_tenant_select" ON "lokaajar_dev"."gradebook_entries"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_entries_tenant_insert" ON "lokaajar_dev"."gradebook_entries"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_entries_tenant_update" ON "lokaajar_dev"."gradebook_entries"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "gradebook_entries_tenant_delete" ON "lokaajar_dev"."gradebook_entries"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on attendance_sessions
ALTER TABLE "lokaajar_dev"."attendance_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "attendance_sessions_tenant_select" ON "lokaajar_dev"."attendance_sessions"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_sessions_tenant_insert" ON "lokaajar_dev"."attendance_sessions"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_sessions_tenant_update" ON "lokaajar_dev"."attendance_sessions"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_sessions_tenant_delete" ON "lokaajar_dev"."attendance_sessions"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Enable + Force Row-Level Security on attendance_records
ALTER TABLE "lokaajar_dev"."attendance_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "attendance_records_tenant_select" ON "lokaajar_dev"."attendance_records"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_records_tenant_insert" ON "lokaajar_dev"."attendance_records"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_records_tenant_update" ON "lokaajar_dev"."attendance_records"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "attendance_records_tenant_delete" ON "lokaajar_dev"."attendance_records"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
