-- Migration 0002: Narrow SECURITY DEFINER lookup for teacher self-join via school join_code.
-- Allows unauthenticated join-by-code endpoint (using NOBYPASSRLS lokaajar_app) to resolve
-- active join_code -> tenant_id without weakening FORCE ROW LEVEL SECURITY on tenants.

CREATE OR REPLACE FUNCTION "lokaajar_dev"."resolve_tenant_by_join_code"(p_join_code text)
RETURNS TABLE (
  tenant_id uuid,
  name text,
  status text,
  join_code_enabled boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = "lokaajar_dev", pg_catalog, pg_temp
AS $$
  SELECT t."id" AS tenant_id, t."name", t."status", t."join_code_enabled"
  FROM "lokaajar_dev"."tenants" t
  WHERE t."join_code" = upper(trim(p_join_code))
    AND t."join_code_enabled" = true
    AND t."status" = 'ACTIVE'
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "lokaajar_dev"."resolve_tenant_by_join_code"(text) FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION "lokaajar_dev"."resolve_tenant_by_join_code"(text) TO lokaajar_app';
  END IF;
END
$$;
