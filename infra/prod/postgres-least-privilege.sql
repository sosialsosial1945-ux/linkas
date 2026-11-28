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

-- Hardening tambahan (jalankan ulang setelah migrasi tabel selesai):
-- Pastikan audit_logs benar-benar append-only (hanya INSERT & SELECT, tidak bisa UPDATE/DELETE).
-- REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM linkkas_app;
-- Khusus tabel user_sessions bila perlu hapus sesi expired (atau gunakan kolom revoked_at):
-- GRANT DELETE ON TABLE user_sessions TO linkkas_app;
