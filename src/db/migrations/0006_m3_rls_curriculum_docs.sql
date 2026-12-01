-- Migration 0006: Multi-tenant FORCE RLS on curriculum_documents and lokaajar_app privileges.
-- Strictly isolated to DB_SCHEMA (no touches to shared Supabase schemas).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "lokaajar_dev"."curriculum_documents" TO lokaajar_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Enable + Force Row-Level Security on curriculum_documents
ALTER TABLE "lokaajar_dev"."curriculum_documents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "curriculum_documents_tenant_select" ON "lokaajar_dev"."curriculum_documents"
  FOR SELECT
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "curriculum_documents_tenant_insert" ON "lokaajar_dev"."curriculum_documents"
  FOR INSERT
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "curriculum_documents_tenant_update" ON "lokaajar_dev"."curriculum_documents"
  FOR UPDATE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "curriculum_documents_tenant_delete" ON "lokaajar_dev"."curriculum_documents"
  FOR DELETE
  USING ("tenant_id" = nullif(current_setting('app.current_tenant_id', true), '')::uuid);
