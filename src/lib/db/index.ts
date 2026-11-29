/**
 * Koneksi PostgreSQL LinkKas (satu proses Node, bukan serverless — docs/09 1.2).
 *
 * Pool sengaja dibuat singleton per proses supaya:
 * - jumlah koneksi ke Neon/VPS terkendali (free tier punya batas),
 * - auto-instrumentasi OTel `pg` (src/lib/observability/otel.ts) menangkap
 *   seluruh query sebagai span database.
 */
import { Pool, type PoolConfig } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { scrubStringSecrets } from "@/lib/observability/pii";
import * as schema from "./schema";

export * from "./schema";

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL belum diatur. Salin .env.example ke .env.local lebih dahulu."
    );
  }
  return url;
}

function isLocalDbHost(connectionString: string): boolean {
  try {
    const { hostname } = new URL(connectionString);
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1"
    );
  } catch {
    return false;
  }
}

export function buildPoolConfig(
  connectionString = requireDatabaseUrl()
): PoolConfig {
  const disableSsl =
    isLocalDbHost(connectionString) || process.env.DATABASE_SSL === "false";

  // TLS diatur eksplisit lewat opsi `ssl` di bawah, jadi parameter sslmode /
  // channel_binding di URL dibuang. Selain menghindari peringatan deprecation
  // dari pg, ini membuat perilakunya tidak berubah saat pg 9 mengganti arti
  // `sslmode=require` menjadi semantik libpq yang lebih lemah.
  const cleanedConnectionString = stripLibpqSslParams(connectionString);

  return {
    connectionString: cleanedConnectionString,
    // Batas koneksi: cukup untuk ~20 gerai, aman untuk Neon free tier.
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    // Neon scale-to-zero bisa butuh belasan detik untuk bangun dari idle.
    connectionTimeoutMillis: Number(
      process.env.DATABASE_CONNECT_TIMEOUT_MS ?? 20_000
    ),
    idleTimeoutMillis: 30_000,
    // Statement timeout menjaga satu query lambat tidak menahan pool.
    statement_timeout: Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS ?? 15_000),
    query_timeout: Number(process.env.DATABASE_QUERY_TIMEOUT_MS ?? 15_000),
    keepAlive: true,
    application_name: process.env.OTEL_SERVICE_NAME ?? "linkkas-web",
    // Postgres lokal / Docker internal network dapat menonaktifkan TLS;
    // semua host eksternal (Neon/managed DB) wajib TLS dengan verifikasi sertifikat penuh.
    ssl: disableSsl ? false : { rejectUnauthorized: true },
  };
}

/** Buang parameter SSL khas libpq yang tidak dipakai driver `pg`. */
function stripLibpqSslParams(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    for (const key of ["sslmode", "channel_binding", "uselibpqcompat"]) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    // Bukan URL yang bisa diparse (misal format key=value libpq) — biarkan apa adanya.
    return connectionString;
  }
}

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool(buildPoolConfig());
    // Error pada koneksi idle tidak boleh menjatuhkan proses.
    pool.on("error", (err) => {
      console.error(
        JSON.stringify({
          level: "error",
          msg: "Postgres idle client error",
          err: scrubStringSecrets(err.message),
        })
      );
    });
  }
  return pool;
}

export const db = drizzle(getPool(), { schema, casing: "snake_case" });

export type Database = typeof db;

/** Dipakai script seed/backup & teardown test agar proses tidak menggantung. */
export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
