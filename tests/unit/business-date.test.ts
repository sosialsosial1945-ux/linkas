import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  dayNameWib,
  endOfBusinessDayExclusive,
  hourWib,
  isBusinessDate,
  startOfBusinessDay,
  toBusinessDate,
} from "@/lib/domain/business-date";

describe("Cut-off harian WIB (BR-06)", () => {
  it("memasukkan 23:59:50 WIB ke tanggal hari itu", () => {
    // 28 Nov 2026 23:59:50 WIB = 28 Nov 2026 16:59:50 UTC
    expect(toBusinessDate(new Date("2026-11-28T16:59:50Z"))).toBe("2026-11-28");
  });

  it("memasukkan 00:00:05 WIB ke tanggal berikutnya", () => {
    // 29 Nov 2026 00:00:05 WIB = 28 Nov 2026 17:00:05 UTC
    expect(toBusinessDate(new Date("2026-11-28T17:00:05Z"))).toBe("2026-11-29");
  });

  it("menghitung batas hari WIB sebagai instant UTC", () => {
    expect(startOfBusinessDay("2026-11-28").toISOString()).toBe(
      "2026-11-27T17:00:00.000Z"
    );
    expect(endOfBusinessDayExclusive("2026-11-28").toISOString()).toBe(
      "2026-11-28T17:00:00.000Z"
    );
  });

  it("menggeser tanggal melewati batas bulan", () => {
    expect(addBusinessDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addBusinessDays("2026-11-28", 3)).toBe("2026-12-01");
    expect(addBusinessDays("2026-11-28", -30)).toBe("2026-10-29");
  });

  it("menamai hari dalam bahasa Indonesia", () => {
    expect(dayNameWib("2026-11-28")).toBe("Sabtu");
    expect(dayNameWib("2026-11-29")).toBe("Minggu");
    expect(dayNameWib("2026-11-30")).toBe("Senin");
  });

  it("menghitung jam WIB untuk agregasi per jam", () => {
    expect(hourWib(new Date("2026-11-28T00:30:00Z"))).toBe(7);
    expect(hourWib(new Date("2026-11-28T17:00:00Z"))).toBe(0);
  });

  it("menolak format tanggal yang tidak valid", () => {
    expect(isBusinessDate("2026-11-28")).toBe(true);
    expect(isBusinessDate("2026-13-01")).toBe(false);
    expect(isBusinessDate("2026-02-30")).toBe(false);
    expect(isBusinessDate("28-11-2026")).toBe(false);
    expect(() => startOfBusinessDay("bukan-tanggal")).toThrow();
  });
});
