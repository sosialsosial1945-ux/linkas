import { describe, expect, it } from "vitest";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";

describe("UX Copy Formatters (docs/04 §4.7)", () => {
  it("formats integer Rupiah without space after Rp", () => {
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(1000)).toBe("Rp1.000");
    expect(formatRupiah(1010000)).toBe("Rp1.010.000");
    expect(formatRupiah(148620000n)).toBe("Rp148.620.000");
    expect(formatRupiah(-45000)).toBe("-Rp45.000");
  });

  it("formats WIB date and 24-hour time consistently from UTC", () => {
    // 2026-11-28T07:35:00Z = 28 Nov 2026, 14:35 WIB
    const utcDate = new Date("2026-11-28T07:35:00.000Z");
    expect(formatWibDate(utcDate)).toBe("28 Nov 2026");
    expect(formatWibTime(utcDate)).toBe("14:35 WIB");
  });

  it("rolls WIB business date forward past 17:00 UTC (00:00 WIB)", () => {
    // 2026-11-28T17:05:00Z = 29 Nov 2026, 00:05 WIB
    const lateUtc = new Date("2026-11-28T17:05:00.000Z");
    expect(formatWibDate(lateUtc)).toBe("29 Nov 2026");
    expect(formatWibTime(lateUtc)).toBe("00:05 WIB");
  });
});
