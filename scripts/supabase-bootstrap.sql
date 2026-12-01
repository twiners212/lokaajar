-- ==============================================================================
-- LokaAjar Shared Supabase Bootstrap Script (Reviewable SQL Editor Script)
-- References: docs/DATABASE_SCHEMA.md (§1, §4) & docs/SECURITY_PRIVACY.md (§3)
--
-- COEXISTENCE GUARANTEES:
-- 1. Creates ONLY isolated schemas `lokaajar_dev` and `lokaajar_test`.
-- 2. Configures dedicated runtime role `lokaajar_app` with NOBYPASSRLS.
-- 3. Grants privileges ONLY on `lokaajar_dev` and `lokaajar_test`.
-- 4. ZERO touches to Supabase built-in `public` or `auth` schemas.
--
-- NOTE BEFORE EXECUTION:
-- Replace 'CHANGE_ME_STRONG_RUNTIME_PASSWORD' with a strong generated password
-- stored in your secret manager (never commit real credentials to Git).
-- Also create private Storage bucket `lokaajar-files` in Supabase Storage UI.
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS lokaajar_dev;
CREATE SCHEMA IF NOT EXISTS lokaajar_test;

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

-- Restrict default search_path to LokaAjar's isolated schema
ALTER ROLE lokaajar_app SET search_path = lokaajar_dev;

-- Lock down schema access to least privilege
REVOKE ALL ON SCHEMA lokaajar_dev FROM PUBLIC;
REVOKE ALL ON SCHEMA lokaajar_test FROM PUBLIC;

-- Grant runtime privileges ONLY on lokaajar_dev
GRANT USAGE ON SCHEMA lokaajar_dev TO lokaajar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA lokaajar_dev TO lokaajar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA lokaajar_dev TO lokaajar_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar_dev
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lokaajar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar_dev
  GRANT USAGE, SELECT ON SEQUENCES TO lokaajar_app;

-- Grant runtime privileges ONLY on lokaajar_test
GRANT USAGE ON SCHEMA lokaajar_test TO lokaajar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA lokaajar_test TO lokaajar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA lokaajar_test TO lokaajar_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar_test
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lokaajar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA lokaajar_test
  GRANT USAGE, SELECT ON SEQUENCES TO lokaajar_app;
