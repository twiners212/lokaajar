-- ==============================================================================
-- LokaAjar Production Shared Supabase Bootstrap Script (Reviewable SQL Script)
-- References: docs/DATABASE_SCHEMA.md (§1, §4) & docs/SECURITY_PRIVACY.md (§3)
--
-- COEXISTENCE GUARANTEES:
-- 1. Creates ONLY isolated production schema `lokaajar`.
-- 2. Configures dedicated runtime role `lokaajar_app` with NOBYPASSRLS.
-- 3. Does NOT run ALTER ROLE lokaajar_app SET search_path = ... so the shared
--    runtime role can coexist safely with `lokaajar_dev` and `lokaajar_test`.
-- 4. Grants privileges ONLY on `lokaajar`.
-- 5. ZERO touches to Supabase built-in `public` or `auth` schemas.
--
-- NOTE BEFORE EXECUTION:
-- Replace 'CHANGE_ME_STRONG_RUNTIME_PASSWORD' with a strong generated password
-- stored in your secret manager (never commit real credentials to Git).
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS lokaajar;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lokaajar_app') THEN
    CREATE ROLE lokaajar_app
      WITH LOGIN
      PASSWORD 'CHANGE_ME_STRONG_RUNTIME_PASSWORD'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOBYPASSRLS;
  ELSE
    ALTER ROLE lokaajar_app
      WITH LOGIN
      PASSWORD 'CHANGE_ME_STRONG_RUNTIME_PASSWORD'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOBYPASSRLS;
  END IF;
END
$$;

-- Lock down schema access to least privilege
REVOKE ALL ON SCHEMA lokaajar FROM PUBLIC;

-- Grant runtime privileges ONLY on lokaajar
GRANT USAGE ON SCHEMA lokaajar TO lokaajar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA lokaajar TO lokaajar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA lokaajar TO lokaajar_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lokaajar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar
  GRANT USAGE, SELECT ON SEQUENCES TO lokaajar_app;
