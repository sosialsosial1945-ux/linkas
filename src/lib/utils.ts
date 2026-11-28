import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format integer Rupiah sesuai Panduan UX Copy Amartha (docs/04 §4.7):
 * `Rp` tanpa spasi + titik ribuan, tanpa `,00` (contoh: `Rp1.010.000`).
 */
export function formatRupiah(amount: number | bigint): string {
  const n = typeof amount === "bigint" ? amount : BigInt(Math.trunc(amount));
  const negative = n < 0n;
  const absStr = (negative ? -n : n).toString();
  const grouped = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return negative ? `-Rp${grouped}` : `Rp${grouped}`;
}

const SHORT_MONTHS_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

/**
 * Format tanggal ke `28 Nov 2026` berdasarkan zona waktu WIB (`Asia/Jakarta`).
 */
export function formatWibDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(d);

  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const monthIdx = Number(parts.find((p) => p.type === "month")?.value ?? "1") - 1;
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  return `${day} ${SHORT_MONTHS_ID[monthIdx] ?? "Jan"} ${year}`;
}

/**
 * Format waktu ke `14:35 WIB` (24 jam, titik dua).
 */
export function formatWibTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${formatted} WIB`;
}
