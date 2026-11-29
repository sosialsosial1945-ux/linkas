-- Template Least-Privilege Role PostgreSQL untuk runtime aplikasi LinkKas.
-- JANGAN pakai superuser / neondb_owner untuk DATABASE_URL aplikasi!
-- Gunakan role admin/owner HANYA saat menjalankan migrasi (`npm run db:migrate`).
--
-- Cara pakai (ganti PASSWORD_KUAT_ACAK sebelum dijalankan):
--   psql "$DATABASE_ADMIN_URL" -v app_password='PASSWORD_KUAT_ACAK' -f infra/prod/postgres-least-privilege.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'linkkas_app') THEN
    CREATE ROLE linkkas_app LOGIN PASSWORD 'GANTI_DENGAN_PASSWORD_ACAK_64_CHAR'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO linkkas_app;

-- Default: hanya SELECT, INSERT, UPDATE (tanpa DELETE/TRUNCATE/DDL sesuai BR-07)
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO linkkas_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO linkkas_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO linkkas_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO linkkas_app;

-- Pastikan audit_logs benar-benar append-only (hanya SELECT & INSERT, dilarang UPDATE/DELETE/TRUNCATE).
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM linkkas_app;

-- Hanya tabel ephemeral (sesi & cache AI) yang boleh DELETE; tabel keuangan tetap anti-delete (BR-07).
GRANT DELETE ON TABLE user_sessions, ai_insights_cache TO linkkas_app;
