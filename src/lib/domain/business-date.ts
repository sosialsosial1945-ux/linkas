/**
 * Cut-off harian WIB (`BR-06`).
 *
 * Semua timestamp disimpan UTC (`timestamptz`), tetapi pengelompokan laporan
 * harian memakai tanggal `Asia/Jakarta`. WIB tetap UTC+7 sepanjang tahun
 * (tidak ada DST), jadi konversinya aman dilakukan dengan offset tetap.
 */
export const WIB_OFFSET_MINUTES = 7 * 60;
export const WIB_TIMEZONE = "Asia/Jakarta";

/** `business_date` (YYYY-MM-DD WIB) dari satu instant UTC. */
export function toBusinessDate(instant: Date = new Date()): string {
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MINUTES * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/** Awal hari WIB (00:00:00 WIB) sebagai instant UTC. */
export function startOfBusinessDay(businessDate: string): Date {
  assertBusinessDate(businessDate);
  return new Date(`${businessDate}T00:00:00+07:00`);
}

/** Akhir hari WIB (eksklusif: 00:00:00 WIB hari berikutnya). */
export function endOfBusinessDayExclusive(businessDate: string): Date {
  return new Date(startOfBusinessDay(businessDate).getTime() + 86_400_000);
}

/** Geser `business_date` sejumlah hari (boleh negatif). */
export function addBusinessDays(businessDate: string, days: number): string {
  assertBusinessDate(businessDate);
  const shifted = new Date(
    startOfBusinessDay(businessDate).getTime() + days * 86_400_000
  );
  return toBusinessDate(shifted);
}

/** Nama hari WIB (`Senin`..`Minggu`) untuk pola mingguan `BR-14`. */
const DAY_NAMES = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

export type DayNameWib = (typeof DAY_NAMES)[number];

export function dayNameWib(businessDate: string): DayNameWib {
  assertBusinessDate(businessDate);
  const index = new Date(`${businessDate}T12:00:00+07:00`).getUTCDay();
  return DAY_NAMES[index] as DayNameWib;
}

/** Jam WIB (0–23) dari satu instant UTC, untuk agregasi per jam `BR-14`. */
export function hourWib(instant: Date): number {
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MINUTES * 60_000);
  return shifted.getUTCHours();
}

const BUSINESS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isBusinessDate(value: string): boolean {
  if (!BUSINESS_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function assertBusinessDate(value: string): void {
  if (!isBusinessDate(value)) {
    throw new Error(`business_date tidak valid: ${value}`);
  }
}
