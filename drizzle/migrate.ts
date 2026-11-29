/**
 * Runner migrasi LinkKas.
 *
 * Memakai migrator resmi `drizzle-orm` (bukan `drizzle-kit migrate`) karena
 * CLI drizzle-kit 0.30.x menolak jalan dengan drizzle-orm 0.41.x. File SQL dan
 * journal tetap dihasilkan `drizzle-kit generate`, jadi alur kerjanya sama:
 *   npm run db:generate  -> tulis drizzle/NNNN_*.sql
 *   npm run db:migrate   -> terapkan yang belum pernah jalan
 */
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { buildPoolConfig } from "../src/lib/db";

/**
 * Migrasi butuh hak DDL (CREATE SCHEMA/TABLE). Aplikasi berjalan dengan role
 * least-privilege (`DATABASE_URL`), jadi migrasi memakai `DATABASE_MIGRATION_URL`
 * (role pemilik database) bila tersedia — lihat infra/prod/postgres-least-privilege.sql.
 */
function migrationUrl(): string {
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_MIGRATION_URL atau DATABASE_URL belum diatur.");
  }
  return url;
}

async function main() {
  const pool = new Pool(buildPoolConfig(migrationUrl()));
  const db = drizzle(pool);
  const migrationsFolder = path.join(process.cwd(), "drizzle");

  const startedAt = Date.now();
  try {
    await migrate(db, { migrationsFolder });
    const { rows } = await pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by 1"
    );
    console.log(
      `Migrasi selesai dalam ${Date.now() - startedAt} ms. ${rows.length} tabel di schema public:`
    );
    console.log(rows.map((r) => `  - ${r.table_name}`).join("\n"));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migrasi gagal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
