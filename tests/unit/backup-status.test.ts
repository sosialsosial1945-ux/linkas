import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseBackupState,
  refreshBackupMetric,
  stopBackupStatusWatcher,
} from "@/lib/observability/backup-status";

afterEach(() => {
  stopBackupStatusWatcher();
});

describe("Bukti backup harian untuk metrik (docs/09 1.4)", () => {
  it("menerima epoch detik yang wajar", () => {
    const nowSeconds = Math.trunc(Date.now() / 1000);
    expect(parseBackupState(`${nowSeconds}\n`)).toBe(nowSeconds);
    expect(parseBackupState(" 1764300000 ")).toBe(1764300000);
  });

  it("menolak nilai kosong, nol, negatif, dan bukan angka", () => {
    expect(parseBackupState("")).toBeNull();
    expect(parseBackupState("0")).toBeNull();
    expect(parseBackupState("-5")).toBeNull();
    expect(parseBackupState("sukses")).toBeNull();
  });

  it("menolak milidetik dan waktu masa depan agar alert tidak tertipu", () => {
    expect(parseBackupState(`${Date.now()}`)).toBeNull();
    const jauhDiDepan = Math.trunc(Date.now() / 1000) + 90_000;
    expect(parseBackupState(`${jauhDiDepan}`)).toBeNull();
  });

  it("mengembalikan null bila file state belum pernah dibuat", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "linkkas-backup-"));
    await expect(
      refreshBackupMetric(path.join(dir, "belum-ada"))
    ).resolves.toBeNull();
  });

  it("membaca epoch dari file state yang ditulis script backup", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "linkkas-backup-"));
    const file = path.join(dir, "backup-last-success");
    const epochSeconds = Math.trunc(Date.now() / 1000) - 3_600;
    await writeFile(file, `${epochSeconds}\n`, "utf8");
    await expect(refreshBackupMetric(file)).resolves.toBe(epochSeconds);
  });
});
