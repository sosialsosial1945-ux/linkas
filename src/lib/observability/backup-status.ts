/**
 * Jembatan antara job backup (`infra/scripts/backup-db.sh`) dan metrik
 * `linkkas_backup_last_success_timestamp_seconds` (docs/09 bagian 1.4).
 *
 * Script backup berjalan sebagai proses cron terpisah, jadi tidak bisa
 * memanggil meter OTel milik aplikasi. Kontraknya sederhana: script menulis
 * epoch detik ke satu file state, aplikasi membacanya berkala dan
 * melaporkannya sebagai gauge. Kalau file tidak ada atau tidak terbaca,
 * gauge tetap 0 dan alert "backup tidak jalan" memang harus menyala.
 */
import { readFile } from "node:fs/promises";
import { appMetrics } from "./metrics";

export const DEFAULT_BACKUP_STATE_FILE = "/var/lib/linkkas/backup-last-success";
const DEFAULT_REFRESH_MS = 5 * 60_000;

/** Ambil epoch detik dari isi file state; `null` jika tidak masuk akal. */
export function parseBackupState(raw: string): number | null {
  const epochSeconds = Number(raw.trim());
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return null;
  // Tolak nilai yang jelas salah satuan (milidetik) atau jauh di masa depan.
  const nowSeconds = Date.now() / 1000;
  if (epochSeconds > nowSeconds + 86_400) return null;
  return Math.trunc(epochSeconds);
}

export function backupStateFilePath(): string {
  return process.env.BACKUP_STATE_FILE ?? DEFAULT_BACKUP_STATE_FILE;
}

/** Baca file state sekali dan perbarui gauge. Mengembalikan epoch atau `null`. */
export async function refreshBackupMetric(
  filePath = backupStateFilePath()
): Promise<number | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const epochSeconds = parseBackupState(raw);
    if (epochSeconds === null) return null;
    appMetrics.setLastBackupSuccessTimestamp(epochSeconds);
    return epochSeconds;
  } catch {
    // File belum pernah dibuat (backup belum pernah sukses) — biarkan 0.
    return null;
  }
}

let timer: NodeJS.Timeout | undefined;

/** Mulai pembacaan berkala. Idempoten: pemanggilan kedua diabaikan. */
export function startBackupStatusWatcher(
  intervalMs = Number(process.env.BACKUP_STATE_REFRESH_MS ?? DEFAULT_REFRESH_MS)
): void {
  if (timer) return;
  void refreshBackupMetric();
  timer = setInterval(() => {
    void refreshBackupMetric();
  }, intervalMs);
  // Jangan menahan proses tetap hidup hanya karena timer ini.
  timer.unref?.();
}

export function stopBackupStatusWatcher(): void {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
}
