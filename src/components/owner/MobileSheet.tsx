"use client";

import type { ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { usePastTop } from "@/components/linkas/ScrollEffects";

/**
 * Bottom sheet khusus HP (< 768px) untuk portal Owner: maks. 90dvh, isi bisa
 * digulir, tombol aksi menempel di bawah (safe-area). Tidak dirender di md+.
 */
export function MobileSheet({
  open,
  title,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose} className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-xs md:hidden">
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full flex-col rounded-t-3xl border-t border-slate-200 bg-white dark:border-white/10 dark:bg-[#0F1A2E]"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3 pb-2">
          <div className="min-w-0">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-slate-200 bg-white px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-[#0F1A2E]">{footer}</div>
        )}
      </div>
    </div>
  );
}

/** Kelompok pilihan di dalam sheet. */
export function SheetGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</p>
      {children}
    </section>
  );
}

/** Chip pilihan cepat (target sentuh ≥ 44px, jarak antar chip 8px). */
export function SheetChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-11 cursor-pointer items-center rounded-xl border px-4 text-sm font-semibold transition-colors ${
        active
          ? "border-[#00529C] bg-[#00529C] text-white dark:border-[#0066C0] dark:bg-[#0066C0]"
          : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

export const sheetSelectClass =
  "h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white";

/**
 * Baris chip ringkas filter di HP ("29 Nov 2026 · Semua gerai") + tombol Filter.
 * Menempel tepat di bawah header (64px) saat digulir; latar solid saat menempel.
 */
export function MobileFilterBar({ summary, activeCount = 0, onOpen }: { summary: string; activeCount?: number; onOpen: () => void }) {
  const [sentinelRef, stuck] = usePastTop(64);
  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="my-0! h-0 md:hidden" />
      <div
        className={`sticky top-16 z-20 -mx-4 flex items-center gap-2 px-4 py-2 transition-[background-color,box-shadow] duration-200 ease-out motion-reduce:transition-none md:hidden ${
          stuck ? "bg-white/95 shadow-[0_1px_0_rgba(15,23,42,0.08)] backdrop-blur-md dark:bg-[#0B1528]/95" : "bg-transparent"
        }`}
      >
        <button
          type="button"
          onClick={onOpen}
          className="flex h-11 min-w-0 flex-1 cursor-pointer items-center rounded-full border border-slate-200 bg-white px-4 text-left text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
        >
          <span className="truncate">{summary}</span>
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-[#00529C] px-4 text-sm font-semibold text-white dark:bg-[#0066C0]"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Filter</span>
          {activeCount > 0 && <span className="rounded-full bg-white/25 px-1.5 font-mono text-xs">{activeCount}</span>}
        </button>
      </div>
    </>
  );
}

/** Tanggal ISO (YYYY-MM-DD) digeser n hari. */
export function shiftIsoDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
