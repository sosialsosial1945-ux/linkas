"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownRight, ArrowLeft, ArrowUpRight, Check, Flag, MapPin, Minus, RotateCw, Smartphone, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { InsightBlock, InsightSourceLabel } from "@/components/linkas/ProgressStrategy";
import { TX_STATUS_LABEL, expenseCategoryLabel, formatRp, formatTxTitle, timeLabelWib } from "@/lib/linkas/format";
import { formatDateId, rangeDates, todayBusinessDate, type DateRangeKey } from "@/lib/linkas/owner-range";
import type {
  DashboardReportResponse,
  ExpenseDto,
  ListExpensesResponse,
  ListTransactionsResponse,
  ListVoidRequestsResponse,
  OwnerOutletInsightResponse,
  TransactionDto,
  UserListItemDto,
  VoidRequestDetailDto,
} from "@/types/api";

type StepState = "done" | "current" | "attention" | "upcoming" | "skipped";

interface Step {
  key: string;
  label: string;
  sub: string;
  state: StepState;
}

const PAGE_SIZE = 100;
const PERIODS: { id: DateRangeKey; label: string; compare: string }[] = [
  { id: "hari", label: "Hari ini", compare: "kemarin" },
  { id: "minggu", label: "7 hari", compare: "7 hari sebelumnya" },
  { id: "bulan", label: "30 hari", compare: "30 hari sebelumnya" },
];

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function Compare({ cur, prev, label }: { cur: number; prev: number | null; label: string }) {
  if (prev === null) return <span className="text-xs text-slate-400">Memuat…</span>;
  if (prev === 0) return <span className="text-xs text-slate-500 dark:text-slate-400">Belum ada data {label}</span>;
  const pct = ((cur - prev) / Math.abs(prev)) * 100;
  const up = pct > 0.05;
  const down = pct < -0.05;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${up ? "text-emerald-700 dark:text-emerald-400" : down ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {up ? "▲" : down ? "▼" : "="} {Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%
      <span className="font-normal text-slate-500 dark:text-slate-400">vs {label}</span>
    </span>
  );
}

const card = "rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]";

/**
 * SCR-12 Detail Gerai (OWNER ONLY). Urutan HP: header, filter periode, ringkasan
 * dengan perbandingan, Progres & Strategi (AI), komposisi, jam ramai, posisi vs
 * gerai lain, 5 transaksi terbaru, lalu alur hari ini. Angka ringkasan memakai
 * `/reports/dashboard` (query yang sama dengan dashboard Owner).
 */
export default function OwnerGeraiDetailPage() {
  const params = useParams<{ outletId: string }>();
  const outletId = params.outletId;
  const router = useRouter();
  const { outlets, openReceipt } = useOwnerContext();
  const outlet = outlets.find((o) => o.id === outletId) ?? null;
  const today = todayBusinessDate();
  const isToday = true;
  const selectedDate = today;

  const [period, setPeriod] = useState<DateRangeKey>("minggu");
  const { startDate, endDate, days } = useMemo(() => rangeDates(today, period), [today, period]);
  const prevEnd = shiftIso(startDate, -1);
  const prevStart = shiftIso(prevEnd, -(days - 1));
  const periodMeta = PERIODS.find((p) => p.id === period) ?? PERIODS[1]!;

  const [cur, setCur] = useState<DashboardReportResponse | null>(null);
  const [prev, setPrev] = useState<DashboardReportResponse | null>(null);
  const [all, setAll] = useState<DashboardReportResponse | null>(null);
  const [recent5, setRecent5] = useState<TransactionDto[]>([]);
  const [periodLoading, setPeriodLoading] = useState(true);

  const [insight, setInsight] = useState<OwnerOutletInsightResponse | null>(null);
  const [insightLoading, setInsightLoading] = useState(true);
  const [insightError, setInsightError] = useState(false);

  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [latestTx, setLatestTx] = useState<TransactionDto[]>([]);
  const [earliestTx, setEarliestTx] = useState<TransactionDto | null>(null);
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [pendingVoids, setPendingVoids] = useState<VoidRequestDetailDto[]>([]);
  const [users, setUsers] = useState<UserListItemDto[]>([]);
  const [loading, setLoading] = useState(true);

  // Data periode terpilih (ringkasan, perbandingan, komposisi, jam, peringkat, 5 transaksi).
  useEffect(() => {
    if (!outletId) return;
    let active = true;
    setPeriodLoading(true);
    setPrev(null);
    Promise.all([
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${startDate}&endDate=${endDate}&outletId=${outletId}`).catch(() => null),
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${prevStart}&endDate=${prevEnd}&outletId=${outletId}`).catch(() => null),
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${startDate}&endDate=${endDate}`).catch(() => null),
      apiFetch<ListTransactionsResponse>(`/api/v1/transactions?startDate=${startDate}&endDate=${endDate}&outletId=${outletId}&pageSize=5`).catch(() => null),
    ])
      .then(([c, p, a, t]) => {
        if (!active) return;
        setCur(c);
        setPrev(p);
        setAll(a);
        setRecent5(t?.data ?? []);
      })
      .finally(() => {
        if (active) setPeriodLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endDate, outletId, prevEnd, prevStart, startDate]);

  // Progres & Strategi: dimuat terpisah agar kegagalan tidak mengganggu bagian lain.
  const loadInsight = useCallback(async () => {
    if (!outletId) return;
    setInsightLoading(true);
    setInsightError(false);
    try {
      const res = await apiFetch<OwnerOutletInsightResponse>(`/api/v1/owner/outlets/${outletId}/insight?period=${period}`);
      setInsight(res);
    } catch {
      setInsight(null);
      setInsightError(true);
    } finally {
      setInsightLoading(false);
    }
  }, [outletId, period]);
  useEffect(() => {
    void loadInsight();
  }, [loadInsight]);

  const sendFeedback = async (block: "PROGRES" | "STRATEGI", vote: "UP" | "DOWN") => {
    await apiFetch(`/api/v1/owner/outlets/${outletId}/insight/feedback`, { method: "POST", body: { period, block, vote } }).catch(() => {});
  };

  // Data hari ini (status di header & alur hari ini).
  useEffect(() => {
    if (!outletId) return;
    let active = true;
    setLoading(true);
    const range = `startDate=${today}&endDate=${today}&outletId=${outletId}`;
    Promise.all([
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?${range}`).catch(() => null),
      apiFetch<ListTransactionsResponse>(`/api/v1/transactions?${range}&pageSize=${PAGE_SIZE}`).catch(() => null),
      apiFetch<ListExpensesResponse>(`/api/v1/expenses?${range}`).catch(() => null),
      apiFetch<ListVoidRequestsResponse>(`/api/v1/void-requests?status=PENDING&outletId=${outletId}&pageSize=50`).catch(() => null),
      apiFetch<UserListItemDto[]>("/api/v1/users").catch(() => [] as UserListItemDto[]),
    ])
      .then(async ([rep, txs, exps, voids, us]) => {
        if (!active) return;
        setReport(rep);
        setLatestTx(txs?.data ?? []);
        setExpenses(exps?.data ?? []);
        setPendingVoids(voids?.data ?? []);
        setUsers(us);
        const total = txs?.meta.total ?? 0;
        const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
        let firstPageData = txs?.data ?? [];
        if (lastPage > 1) {
          const lastRes = await apiFetch<ListTransactionsResponse>(`/api/v1/transactions?${range}&pageSize=${PAGE_SIZE}&page=${lastPage}`).catch(() => null);
          firstPageData = lastRes?.data ?? firstPageData;
        }
        if (active) setEarliestTx(firstPageData.length > 0 ? (firstPageData[firstPageData.length - 1] ?? null) : null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [outletId, today]);

  const kpi = report?.kpi ?? null;
  const activeExpenses = useMemo(() => expenses.filter((e) => e.status === "ACTIVE"), [expenses]);
  const expenseTotal = activeExpenses.reduce((s, e) => s + e.amount, 0);
  const heldAmount = pendingVoids.reduce((s, v) => s + v.totalAmount, 0);
  const guards = useMemo(() => users.filter((u) => u.role === "STAFF" && u.outletId === outletId), [outletId, users]);
  const txCount = kpi?.activeTxCount ?? 0;
  const voidedCount = kpi?.voidedCount ?? 0;
  const newest = latestTx[0] ?? null;

  const steps = useMemo<Step[]>(() => {
    const openState: StepState = txCount > 0 ? "done" : isToday ? "current" : "skipped";
    const txState: StepState = txCount > 0 ? (isToday ? "current" : "done") : isToday ? "upcoming" : "skipped";
    const expState: StepState = activeExpenses.length > 0 ? "done" : isToday ? "upcoming" : "skipped";
    const voidState: StepState =
      pendingVoids.length > 0 ? "attention" : voidedCount > 0 ? "done" : isToday ? "upcoming" : "skipped";
    const recapState: StepState = isToday ? "upcoming" : "done";
    return [
      {
        key: "buka",
        label: "Buka kasir",
        sub: earliestTx ? timeLabelWib(earliestTx.createdAt) : isToday ? "Belum ada transaksi" : "Tidak ada transaksi",
        state: openState,
      },
      {
        key: "transaksi",
        label: "Transaksi",
        sub: txCount > 0 ? `${txCount} trx · keuntungan ${formatRp(kpi?.grossProfit ?? 0)}` : "Belum ada",
        state: txState,
      },
      {
        key: "pengeluaran",
        label: "Pengeluaran",
        sub: activeExpenses.length > 0 ? `${activeExpenses.length} pos · ${formatRp(expenseTotal)}` : "Tidak ada",
        state: expState,
      },
      {
        key: "batal",
        label: "Pengajuan batal",
        sub:
          pendingVoids.length > 0
            ? `${pendingVoids.length} menunggu · ${formatRp(heldAmount)}`
            : voidedCount > 0
              ? `${voidedCount} dibatalkan`
              : "Tidak ada",
        state: voidState,
      },
      {
        key: "rekap",
        label: "Rekap harian",
        sub: isToday ? (newest ? `transaksi terakhir ${timeLabelWib(newest.createdAt)}` : "setelah tutup kasir") : `keuntungan bersih ${formatRp(kpi?.netBusinessProfit ?? 0)}`,
        state: recapState,
      },
    ];
  }, [activeExpenses.length, earliestTx, expenseTotal, heldAmount, isToday, kpi, newest, pendingVoids.length, txCount, voidedCount]);

  const currentStep = steps.find((s) => s.state === "attention") ?? steps.find((s) => s.state === "current") ?? null;

  // Ringkasan periode (sama dengan dashboard Owner untuk gerai & periode yang sama).
  const ck = cur?.kpi;
  const pk = prev?.kpi;
  const top5 = useMemo(() => [...(cur?.byProduct ?? [])].sort((a, b) => b.grossProfit - a.grossProfit).slice(0, 5), [cur]);
  const maxTop = Math.max(1, ...top5.map((p) => p.grossProfit));
  const hours = useMemo(() => {
    const map = new Map((cur?.hourlyTrend ?? []).map((h) => [h.hour, h.txCount] as const));
    return Array.from({ length: 17 }, (_, i) => ({ hour: i + 6, tx: map.get(i + 6) ?? 0 }));
  }, [cur]);
  const maxHour = Math.max(1, ...hours.map((h) => h.tx));
  const peakHour = hours.reduce((best, h) => (h.tx > best.tx ? h : best), hours[0] ?? { hour: 6, tx: 0 });
  const ranking = useMemo(() => [...(all?.byOutlet ?? [])].sort((a, b) => b.netProfit - a.netProfit), [all]);
  const mine = ranking.find((r) => r.outletId === outletId);
  const profitRank = mine ? 1 + ranking.filter((r) => r.netProfit > mine.netProfit).length : null;
  const txRank = mine ? 1 + ranking.filter((r) => r.txCount > mine.txCount).length : null;

  if (!outlet) {
    return (
      <div className="space-y-4">
        <Link href="/owner/dashboard" className="inline-flex h-11 items-center gap-1.5 text-sm font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Ringkasan
        </Link>
        <div className={`${card} text-center text-sm text-slate-500 dark:text-slate-400`}>Gerai tidak ditemukan atau sudah tidak tersedia.</div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 1. Header */}
      <header className="space-y-3">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/owner/dashboard"))}
          className="-ml-2 inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[#00529C] hover:bg-[#EBF4FC] dark:text-[#60B2FF] dark:hover:bg-white/5"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </button>
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 md:text-3xl dark:text-white">{outlet.name}</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Kasir: {guards.length > 0 ? guards.map((g) => g.name).join(", ") : "Belum ada penjaga"}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold ${
                  txCount > 0 ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${txCount > 0 ? "bg-emerald-500" : "bg-slate-400"}`} />
                {loading ? "Memuat status…" : txCount > 0 ? `Buka · ${txCount} transaksi hari ini` : "Belum ada transaksi hari ini"}
              </span>
              {pendingVoids.length > 0 && (
                <Link href="/owner/pembatalan" className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {pendingVoids.length} menunggu batal · {formatRp(heldAmount)}
                </Link>
              )}
              <span>
                Kode <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{outlet.code}</span>
              </span>
              {outlet.address && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {outlet.address}
                </span>
              )}
            </div>
          </div>
          <Link
            href={`/kasir?outletId=${outlet.id}`}
            className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-xl border border-[#00529C]/25 bg-white px-3.5 text-sm font-semibold text-[#00529C] hover:bg-[#EBF4FC] dark:border-[#60B2FF]/30 dark:bg-[#111827] dark:text-[#60B2FF]"
          >
            <Smartphone className="h-4 w-4" />
            Buka Kasir
          </Link>
        </div>
      </header>

      {/* 2. Filter periode */}
      <div role="tablist" aria-label="Periode" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 md:inline-grid dark:bg-slate-800/80">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={period === p.id}
            onClick={() => setPeriod(p.id)}
            className={`h-10 cursor-pointer rounded-lg px-4 text-sm font-semibold transition-colors ${
              period === p.id ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* 3. Ringkasan dengan perbandingan */}
      <section aria-label="Ringkasan" className={`grid grid-cols-1 gap-3 sm:grid-cols-3 ${periodLoading ? "opacity-70" : ""}`}>
        {[
          { label: "Keuntungan bersih", value: formatRp(ck?.netBusinessProfit ?? 0), cur: ck?.netBusinessProfit ?? 0, prev: pk ? pk.netBusinessProfit : null, tone: "text-[#15803D] dark:text-emerald-400" },
          { label: "Jumlah transaksi", value: String(ck?.activeTxCount ?? 0), cur: ck?.activeTxCount ?? 0, prev: pk ? pk.activeTxCount : null, tone: "text-slate-900 dark:text-white" },
          { label: "Omzet", value: formatRp(ck?.totalTurnover ?? 0), cur: ck?.totalTurnover ?? 0, prev: pk ? pk.totalTurnover : null, tone: "text-slate-900 dark:text-white" },
        ].map((m) => (
          <article key={m.label} className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
            <p className="text-sm text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className={`mt-1 font-mono text-2xl font-bold whitespace-nowrap tabular-nums ${m.tone}`}>{m.value}</p>
            <div className="mt-1.5">
              <Compare cur={m.cur} prev={periodLoading ? null : m.prev} label={periodMeta.compare} />
            </div>
          </article>
        ))}
      </section>

      {/* 4. Progres & Strategi (AI) */}
      <section aria-label="Progres dan Strategi" className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-[#F28C28]" />
              Progres & Strategi
            </h2>
            {insight && <InsightSourceLabel source={insight.source} generatedAt={insight.generatedAt} suffix={`data ${formatDateId(insight.windowStart)} – ${formatDateId(insight.windowEnd)}`} />}
          </div>
        </div>
        {insightError ? (
          <div className="flex flex-col items-start gap-2 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/40">
            <p className="text-sm text-slate-600 dark:text-slate-300">Insight belum bisa dimuat.</p>
            <button
              type="button"
              onClick={() => void loadInsight()}
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#00529C] dark:border-slate-700 dark:bg-[#111827] dark:text-[#60B2FF]"
            >
              <RotateCw className="h-4 w-4" />
              Coba lagi
            </button>
          </div>
        ) : insight?.status === "INSUFFICIENT" ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/40 dark:text-slate-300">{insight.message}</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <InsightBlock kind="progres" points={insight?.progres ?? []} facts={insight?.facts ?? []} loading={insightLoading} emptyText="Belum ada progres untuk periode ini." onFeedback={(v) => sendFeedback("PROGRES", v)} />
            <InsightBlock kind="strategi" points={insight?.strategi ?? []} facts={insight?.facts ?? []} loading={insightLoading} onFeedback={(v) => sendFeedback("STRATEGI", v)} />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 5. Komposisi transaksi */}
        <section aria-label="Komposisi transaksi" className={card}>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Komposisi transaksi</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">5 jenis dengan keuntungan terbesar</p>
          {top5.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Belum ada transaksi.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {top5.map((p) => (
                <li key={p.productId} className="space-y-1">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold text-slate-800 dark:text-slate-100">{p.name}</span>
                    <span className="shrink-0 font-mono font-bold whitespace-nowrap text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(p.grossProfit)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div style={{ width: `${Math.max(4, Math.round((p.grossProfit / maxTop) * 100))}%` }} className="lk-liquid h-full rounded-full bg-[#00529C] dark:bg-[#3898F0]" />
                  </div>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{p.count} transaksi</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 6. Jam ramai */}
        <section aria-label="Jam ramai" className={card}>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Jam ramai</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Jumlah transaksi per jam, 06.00–22.00{peakHour && peakHour.tx > 0 ? ` · paling ramai ${String(peakHour.hour).padStart(2, "0")}.00` : ""}
          </p>
          <div className="mt-4 flex h-40 items-end gap-1" role="img" aria-label={`Grafik jam ramai, paling ramai jam ${String(peakHour?.hour ?? 0).padStart(2, "0")}.00`}>
            {hours.map((h) => (
              <div key={h.hour} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <div
                  title={`${String(h.hour).padStart(2, "0")}.00 · ${h.tx} transaksi`}
                  style={{ height: `${Math.max(2, Math.round((h.tx / maxHour) * 100))}%` }}
                  className={`w-full rounded-t ${h.hour === peakHour?.hour && h.tx > 0 ? "bg-[#F28C28]" : "bg-[#00529C]/70 dark:bg-[#3898F0]/70"}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {hours.map((h) => (
              <span key={h.hour} className="min-w-0 flex-1 text-center">
                {h.hour % 4 === 2 ? String(h.hour).padStart(2, "0") : ""}
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* 7. Dibandingkan gerai lain */}
      <section aria-label="Dibandingkan gerai lain" className={card}>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Dibandingkan gerai lain</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
            <p className="text-sm text-slate-500 dark:text-slate-400">Peringkat keuntungan</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
              {profitRank ?? "–"}
              <span className="text-sm font-normal text-slate-500"> dari {ranking.length}</span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
            <p className="text-sm text-slate-500 dark:text-slate-400">Peringkat transaksi</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
              {txRank ?? "–"}
              <span className="text-sm font-normal text-slate-500"> dari {ranking.length}</span>
            </p>
          </div>
        </div>
        <ol className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
          {ranking.map((r, i) => (
            <li key={r.outletId}>
              <Link
                href={`/owner/gerai/${r.outletId}`}
                aria-current={r.outletId === outletId ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm ${r.outletId === outletId ? "bg-[#EBF4FC] font-semibold dark:bg-[#00529C]/20" : ""}`}
              >
                <span className="w-5 shrink-0 font-mono text-slate-500">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-100">{r.name}</span>
                <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">{r.txCount} trx</span>
                <span className="shrink-0 font-mono font-semibold whitespace-nowrap text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(r.netProfit)}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {/* 8. 5 transaksi terbaru */}
      <section aria-label="Transaksi terbaru" className={card}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Transaksi terbaru</h2>
          <Link href={`/owner/transaksi?outletId=${outlet.id}`} className="inline-flex h-11 items-center text-sm font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
            Lihat semua
          </Link>
        </div>
        {recent5.length === 0 ? (
          <p className="py-4 text-sm text-slate-500 dark:text-slate-400">Belum ada transaksi.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recent5.map((tx) => (
              <li key={tx.id}>
                <button type="button" onClick={() => openReceipt(tx)} className="w-full cursor-pointer space-y-0.5 py-3 text-left">
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</p>
                    <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-slate-900 tabular-nums dark:text-white">{formatRp(tx.totalAmount)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                      {timeLabelWib(tx.createdAt)} · {tx.userName} · <span className="text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span>
                    </p>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        tx.status === "POSTED" ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]" : tx.status === "PENDING_VOID" ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300" : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                      }`}
                    >
                      {TX_STATUS_LABEL[tx.status]}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 9. Alur hari ini (tetap dipertahankan) */}
      <section aria-label="Alur hari ini" className={card}>
        <h2 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-white">Alur hari ini</h2>
        <div className="overflow-x-auto">
          <ol className="grid min-w-[560px] grid-cols-5 pt-9">
            {steps.map((step, i) => {
              const next = steps[i + 1];
              const connectorSolid = step.state === "done" || (step.state === "current" && next?.state === "done");
              const node =
                step.state === "done" ? (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_0_0_4px_rgba(16,185,129,0.18)]">
                    <Check className="h-4 w-4" strokeWidth={3} />
                  </span>
                ) : step.state === "current" ? (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-emerald-500 bg-white shadow-[0_0_0_4px_rgba(16,185,129,0.18)] dark:bg-[#111827]">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  </span>
                ) : step.state === "attention" ? (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-amber-500 bg-white shadow-[0_0_0_4px_rgba(245,158,11,0.2)] dark:bg-[#111827]">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  </span>
                ) : step.state === "skipped" ? (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                    <Minus className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white dark:border-slate-600 dark:bg-[#111827]">
                    <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                  </span>
                );
              const bubble =
                step.state === "attention" ? (
                  <span className="absolute -top-9 left-1/2 inline-flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-xl bg-amber-500 text-white shadow-md after:absolute after:-bottom-1 after:h-2 after:w-2 after:rotate-45 after:bg-amber-500">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                ) : step.state === "current" ? (
                  <span className="absolute -top-9 left-1/2 inline-flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-xl bg-white text-[#00529C] shadow-md ring-1 ring-slate-200 after:absolute after:-bottom-1 after:h-2 after:w-2 after:rotate-45 after:bg-white dark:bg-slate-100">
                    <Flag className="h-4 w-4" />
                  </span>
                ) : null;
              const muted = step.state === "upcoming" || step.state === "skipped";
              return (
                <li key={step.key} className="relative flex flex-col items-center px-2 text-center">
                  {i < steps.length - 1 && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-4 left-1/2 h-0 w-full border-t-2 ${
                        connectorSolid ? "border-emerald-500" : "border-dashed border-slate-300 dark:border-slate-600"
                      }`}
                    />
                  )}
                  <span className="relative z-10">
                    {bubble}
                    {node}
                  </span>
                  <p className={`mt-3 text-xs font-semibold ${muted ? "text-slate-400 dark:text-slate-500" : "text-slate-900 dark:text-white"}`}>{step.label}</p>
                  <p className={`mt-0.5 text-[11px] ${muted ? "text-slate-400 dark:text-slate-500" : "text-slate-500 dark:text-slate-400"}`}>{step.sub}</p>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
          {loading ? (
            "Memuat alur gerai…"
          ) : currentStep ? (
            <>
              Di tahap <strong className="text-slate-900 dark:text-white">{currentStep.label}</strong>
              {earliestTx ? ` sejak ${timeLabelWib(earliestTx.createdAt)}` : ""} · {pendingVoids.length} pengajuan batal menunggu dan {activeExpenses.length} pengeluaran tercatat sebelum rekap harian.
            </>
          ) : (
            <>
              Rekap <strong className="text-slate-900 dark:text-white">{formatDateId(selectedDate)}</strong> selesai · {txCount} transaksi aktif, {voidedCount} dibatalkan, {activeExpenses.length} pengeluaran.
            </>
          )}
        </p>
        {activeExpenses.length > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Pengeluaran hari ini</p>
            <ul className="mt-2 space-y-1.5">
              {activeExpenses.slice(0, 4).map((ex) => (
                <li key={ex.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-slate-700 dark:text-slate-200">
                    {expenseCategoryLabel(ex.category)} · {ex.note}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">-{formatRp(ex.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
