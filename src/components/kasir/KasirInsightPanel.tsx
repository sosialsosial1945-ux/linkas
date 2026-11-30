"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { InsightBlock, InsightSourceLabel } from "@/components/linkas/ProgressStrategy";
import { formatBusinessDate, formatRp, formatTxTitle, timeLabelWib } from "@/lib/linkas/format";
import type { KasirInsightResponse, ListTransactionsResponse, TransactionDto } from "@/types/api";

/** Sapaan pembuka blok kasir; kosong = tanpa sapaan (default). */
export const KASIR_GREETING = "";
const COLLAPSE_KEY = "linkas-kasir-insight-collapsed";

/**
 * Dashboard Kasir: (0) Perlu Perhatian (real-time, bukan AI), (1) Progres, (2) Strategi.
 * Tanpa grafik agar ringan. Gagal memuat AI → blok Progres/Strategi disembunyikan diam-diam.
 */
export function KasirInsightPanel({
  outletId,
  transactions,
  onOpenTx,
  mode = "full",
}: {
  outletId: string;
  transactions: TransactionDto[];
  onOpenTx: (tx: TransactionDto) => void;
  /** `full` = halaman Progres & Strategi; `attention` = satu baris Perlu Perhatian di beranda kasir. */
  mode?: "full" | "attention";
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [data, setData] = useState<KasirInsightResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pendingAll, setPendingAll] = useState<TransactionDto[] | null>(null);

  // Perlu Perhatian: semua transaksi gerai ini yang menunggu persetujuan batal (60 hari terakhir).
  const todayPending = transactions.filter((t) => t.status === "PENDING_VOID").length;
  useEffect(() => {
    let active = true;
    const end = new Date(Date.now() + 7 * 60 * 60_000);
    const start = new Date(end.getTime() - 59 * 24 * 60 * 60_000);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    apiFetch<ListTransactionsResponse>(
      `/api/v1/transactions?status=PENDING_VOID&outletId=${outletId}&startDate=${iso(start)}&endDate=${iso(end)}&pageSize=20`
    )
      .then((res) => {
        if (active) setPendingAll(res.data);
      })
      .catch(() => {
        if (active) setPendingAll(null);
      });
    return () => {
      active = false;
    };
  }, [outletId, todayPending]);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      // localStorage bisa diblokir; abaikan
    }
  }, []);

  useEffect(() => {
    if (mode === "attention") return;
    let active = true;
    setLoading(true);
    setFailed(false);
    apiFetch<KasirInsightResponse>(`/api/v1/kasir/insight?outletId=${outletId}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, outletId]);

  const toggle = () => {
    setCollapsed((v) => {
      const next = !v;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // abaikan
      }
      return next;
    });
  };

  const pending = pendingAll ?? transactions.filter((t) => t.status === "PENDING_VOID");
  const heldAmount = pending.reduce((s, t) => s + t.totalAmount, 0);
  const showAi = !failed;

  if (mode === "attention") {
    if (pending.length === 0) return null;
    return (
      <Link
        href="/kasir/progres"
        aria-label={`Perlu perhatian: ${pending.length} pembatalan menunggu persetujuan, ${formatRp(heldAmount)} tertahan`}
        className="flex min-h-11 items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
      >
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">
          {pending.length} batal menunggu persetujuan · <span className="font-mono font-semibold tabular-nums">{formatRp(heldAmount)}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </Link>
    );
  }

  if (!showAi && pending.length === 0) return null;

  return (
    <section aria-label="Progres dan Strategi" className="space-y-3 rounded-2xl border border-[#00529C]/10 bg-white p-4 dark:border-white/10 dark:bg-[#111C2E]">
      {/* (0) Perlu Perhatian — tampil hanya bila ada isinya */}
      {pending.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Perlu perhatian
          </p>
          <p className="text-sm text-amber-800 dark:text-amber-300">
            {pending.length} pembatalan menunggu persetujuan Owner · dana tertahan <span className="font-mono font-semibold tabular-nums">{formatRp(heldAmount)}</span>
          </p>
          <ul className="space-y-1.5">
            {pending.slice(0, 3).map((tx) => (
              <li key={tx.id}>
                <button
                  type="button"
                  onClick={() => onOpenTx(tx)}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left dark:border-amber-500/30 dark:bg-amber-950/30"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">{formatBusinessDate(tx.businessDate)} · {timeLabelWib(tx.createdAt)}</span>
                  </span>
                  <span className="shrink-0 font-mono text-sm font-bold whitespace-nowrap text-slate-900 tabular-nums dark:text-white">{formatRp(tx.totalAmount)}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showAi && (
        <>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left ${pending.length > 0 ? "border-t border-slate-100 pt-3 dark:border-white/10" : ""}`}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-2 font-display text-sm font-bold text-[#14253B] dark:text-white">
                <Sparkles className="h-4 w-4 text-[#F28C28]" aria-hidden="true" />
                Progres & Strategi
              </span>
              {data && data.status === "READY" && <InsightSourceLabel source={data.source} generatedAt={data.generatedAt} suffix={`data per ${data.asOf}`} />}
            </span>
            <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${collapsed ? "" : "rotate-180"}`} aria-hidden="true" />
          </button>

          {!collapsed && (
            <div className="space-y-4">
              {KASIR_GREETING && <p className="text-sm text-slate-600 dark:text-slate-300">{KASIR_GREETING}</p>}
              {data?.status === "INSUFFICIENT" ? (
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600 dark:bg-slate-800/40 dark:text-slate-300">
                  Progres dan strategi akan muncul setelah 7 hari transaksi.
                </p>
              ) : (
                <>
                  <InsightBlock kind="progres" points={data?.progres ?? []} facts={data?.facts ?? []} loading={loading} emptyText="Belum ada progres untuk ditampilkan." />
                  <InsightBlock kind="strategi" points={data?.strategi ?? []} facts={data?.facts ?? []} loading={loading} />
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
