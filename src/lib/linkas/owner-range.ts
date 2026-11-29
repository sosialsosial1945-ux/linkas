import { addBusinessDays, dayNameWib, toBusinessDate } from "@/lib/domain/business-date";
import type { DailyTrendRow, HourlyTrendRow } from "@/types/api";

export type DateRangeKey = "hari" | "minggu" | "bulan";

export const DATE_RANGE_OPTIONS: { id: DateRangeKey; label: string }[] = [
  { id: "hari", label: "Hari Ini" },
  { id: "minggu", label: "7 Hari" },
  { id: "bulan", label: "30 Hari" },
];

/** Rentang tanggal API dari tanggal terpilih + tombol Hari Ini / 7 Hari / 30 Hari. */
export function rangeDates(selectedDate: string, range: DateRangeKey): { startDate: string; endDate: string; days: number } {
  const days = range === "hari" ? 1 : range === "minggu" ? 7 : 30;
  return { startDate: addBusinessDays(selectedDate, -(days - 1)), endDate: selectedDate, days };
}

export function rangeTitle(range: DateRangeKey): string {
  return range === "hari" ? "Harian" : range === "minggu" ? "7 Hari Terakhir" : "30 Hari Terakhir";
}

export interface TrendPoint {
  label: string;
  gross: number;
  net: number;
}

/** Titik grafik tren: per jam (hari), per hari (7 hari), per minggu (30 hari). */
export function buildTrendPoints(
  range: DateRangeKey,
  daily: DailyTrendRow[],
  hourly: HourlyTrendRow[]
): TrendPoint[] {
  if (range === "hari") {
    return hourly.map((h) => ({
      label: `${String(h.hour).padStart(2, "0")}:00`,
      gross: h.grossProfit,
      net: h.netProfit,
    }));
  }
  if (range === "minggu") {
    return daily.map((d) => ({
      label: dayNameWib(d.date).slice(0, 3),
      gross: d.grossProfit,
      net: d.netProfit,
    }));
  }
  // 30 hari -> kelompok mingguan (Mg 1 .. Mg 5) berdasarkan urutan tanggal
  const buckets: TrendPoint[] = [];
  const sorted = [...daily].sort((a, b) => (a.date < b.date ? -1 : 1));
  const first = sorted[0]?.date;
  for (const d of sorted) {
    const idx = first ? Math.floor(diffDays(first, d.date) / 7) : 0;
    const bucket = buckets[idx] ?? (buckets[idx] = { label: `Mg ${idx + 1}`, gross: 0, net: 0 });
    bucket.gross += d.grossProfit;
    bucket.net += d.netProfit;
  }
  return buckets.filter(Boolean);
}

function diffDays(a: string, b: string): number {
  const ms = new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

export function todayBusinessDate(): string {
  return toBusinessDate();
}

/** `29 Nov 2026` dari `2026-11-29`. */
export function formatDateId(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  if (!y || !m || !d) return iso;
  return `${d} ${names[m - 1]} ${y}`;
}
