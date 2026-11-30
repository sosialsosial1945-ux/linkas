"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LinkasCalendarPopover, LinkasDonutRing, LinkasProfitTrendChart } from "@/components/linkas/LinkasOwnerCharts";
import { formatRp, formatTxTitle, timeLabelWib, TX_STATUS_LABEL } from "@/lib/linkas/format";
import { DATE_RANGE_OPTIONS, buildTrendPoints, rangeDates, rangeTitle, formatDateId, todayBusinessDate, type DateRangeKey } from "@/lib/linkas/owner-range";
import { useColorScheme } from "@/lib/linkas/theme";
import { ParallaxDecor, Reveal, usePastTop } from "@/components/linkas/ScrollEffects";
import { MobileFilterBar, MobileSheet, SheetChip, SheetGroup, sheetSelectClass, shiftIsoDate } from "@/components/owner/MobileSheet";
import type { AiInsightsResponse, DashboardReportResponse, ListTransactionsResponse, TransactionDto } from "@/types/api";

function providerInitials(provider: string): string {
  const clean = provider.replace(/[^A-Za-z0-9 ]/g, "").trim();
  if (!clean) return "LK";
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return clean.slice(0, 2).toUpperCase();
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

type ChannelMixTab = "Semua" | "Bank" | "E-Wallet";

/** SCR-06 Ringkasan Owner — port 1:1 halaman "Ringkasan" prototype RapiUI, data dari /reports/dashboard. */
export default function OwnerDashboardPage() {
  const { outlets, selectedDate, setSelectedDate, dateRange, setDateRange, notify, openReceipt, setHeaderPin } = useOwnerContext();
  const [filterStickyRef, filterStuck] = usePastTop(64);
  const { isDark } = useColorScheme();
  const router = useRouter();

  const [dashOutletId, setDashOutletId] = useState<string>("ALL");
  const [channelMixTab, setChannelMixTab] = useState<ChannelMixTab>("Semua");
  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [recent, setRecent] = useState<TransactionDto[]>([]);
  const [insights, setInsights] = useState<AiInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const { startDate, endDate, days } = useMemo(() => rangeDates(selectedDate, dateRange), [selectedDate, dateRange]);
  const outletParam = dashOutletId !== "ALL" ? `&outletId=${dashOutletId}` : "";

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${startDate}&endDate=${endDate}${outletParam}`),
      apiFetch<ListTransactionsResponse>(
        `/api/v1/transactions?startDate=${startDate}&endDate=${endDate}&pageSize=6${outletParam}`
      ).catch(() => null),
    ])
      .then(([rep, txs]) => {
        if (!active) return;
        setReport(rep);
        setRecent(txs?.data ?? []);
      })
      .catch((err) => {
        if (active) notify(err instanceof Error ? err.message : "Laporan belum bisa dimuat.", "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endDate, notify, outletParam, startDate]);

  // Rata-rata hari yang sama (AI Insights, angka deterministik) sebagai baseline target.
  useEffect(() => {
    let active = true;
    apiFetch<AiInsightsResponse>(`/api/v1/ai/insights${dashOutletId !== "ALL" ? `?outletId=${dashOutletId}` : ""}`)
      .then((res) => {
        if (active) setInsights(res);
      })
      .catch(() => {
        if (active) setInsights(null);
      });
    return () => {
      active = false;
    };
  }, [dashOutletId]);

  const kpi = report?.kpi ?? null;
  const totalTurnover = kpi?.totalTurnover ?? 0;
  const nonCashPct = kpi && kpi.totalCash + kpi.totalNonCash > 0 ? Math.round((kpi.totalNonCash / (kpi.totalCash + kpi.totalNonCash)) * 100) : 0;

  const target = useMemo(() => {
    if (!insights || !kpi) return null;
    const rows = insights.crowdStatusToday.filter((c) => dashOutletId === "ALL" || c.outletId === dashOutletId);
    const avg = rows.reduce((s, r) => s + r.avgSameDayTx, 0);
    if (avg <= 0) return null;
    const targetTrx = Math.round(avg * days);
    return { targetTrx, pct: Math.min(100, Math.round((kpi.activeTxCount / Math.max(1, targetTrx)) * 100)) };
  }, [dashOutletId, days, insights, kpi]);

  const trendPoints = useMemo(
    () => (report ? buildTrendPoints(dateRange, report.dailyTrend, report.hourlyTrend) : []),
    [dateRange, report]
  );

  const breakdown = useMemo(() => {
    const rows = (report?.byProvider ?? [])
      .filter((r) => r.providerGroup === "BANK" || r.providerGroup === "EWALLET")
      .map((r) => ({
        key: `${r.productId}:${r.provider}`,
        label: formatTxTitle(r.productName, r.provider || null),
        category: (r.providerGroup === "EWALLET" ? "E-Wallet" : "Bank") as "Bank" | "E-Wallet",
        provider: r.provider,
        productId: r.productId,
        trx: r.count,
        profit: r.grossProfit,
      }))
      .filter((r) => (channelMixTab === "Semua" ? true : r.category === channelMixTab))
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 5);
    const maxProfit = Math.max(...rows.map((r) => r.profit), 1);
    return rows.map((r) => ({ ...r, pct: Math.max(10, Math.round((r.profit / maxProfit) * 100)) }));
  }, [channelMixTab, report]);

  const outletRows = report?.byOutlet ?? [];
  const txHref = (extra?: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    if (dashOutletId !== "ALL") params.set("outletId", dashOutletId);
    for (const [k, v] of Object.entries(extra ?? {})) if (v) params.set(k, v);
    const qs = params.toString();
    return `/owner/transaksi${qs ? `?${qs}` : ""}`;
  };
  const outletName = dashOutletId === "ALL" ? null : outlets.find((o) => o.id === dashOutletId)?.name;

  const [heroSentinelRef, deskPastHero] = usePastTop(64);
  const [mobileHeroRef, mobilePastHero] = usePastTop(64);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const netProfitLabel = formatRp(kpi?.netBusinessProfit ?? 0);
  const pastHero = isMobile ? mobilePastHero : deskPastHero;
  useEffect(() => {
    setHeaderPin({ solid: pastHero, summaryLabel: "Keuntungan bersih", summaryValue: netProfitLabel });
  }, [netProfitLabel, pastHero, setHeaderPin]);
  useEffect(() => () => setHeaderPin(null), [setHeaderPin]);

  // ---------- Tampilan HP (< 768px) ----------
  const todayIso = todayBusinessDate();
  const [filterOpen, setFilterOpen] = useState(false);
  const [draft, setDraft] = useState<{ date: string; range: DateRangeKey; outlet: string }>({ date: selectedDate, range: dateRange, outlet: dashOutletId });
  const [insightAll, setInsightAll] = useState(false);
  const dateChipLabel =
    dateRange === "hari"
      ? selectedDate === todayIso
        ? "Hari ini"
        : selectedDate === shiftIsoDate(todayIso, -1)
          ? "Kemarin"
          : formatDateId(selectedDate)
      : `${dateRange === "minggu" ? "7 hari" : "30 hari"} s.d. ${formatDateId(selectedDate)}`;
  const avgOutletTx = outletRows.length > 0 ? outletRows.reduce((sum, r) => sum + r.txCount, 0) / outletRows.length : 0;
  const crowdById = new Map((insights?.crowdStatusToday ?? []).map((c) => [c.outletId, c] as const));
  const isTodayView = dateRange === "hari" && selectedDate === todayIso;
  const crowdOf = (outletId: string, txCount: number): "RAMAI" | "NORMAL" | "SEPI" => {
    const c = crowdById.get(outletId);
    if (isTodayView && c) return c.label;
    if (avgOutletTx <= 0) return "NORMAL";
    const ratio = txCount / avgOutletTx;
    return ratio >= 1.2 ? "RAMAI" : ratio <= 0.8 ? "SEPI" : "NORMAL";
  };
  const insightPoints = [
    ...(insights?.summaryBullets ?? []),
    ...(insights?.anomalies ?? []).map((a) => `${a.outletName}: ${a.message}`),
  ];
  const sortedOutletRows = [...outletRows].sort((a, b) => b.netProfit - a.netProfit);
  const mobileCard = "rounded-2xl border border-white/90 bg-white/90 p-4 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.16)] dark:border-white/10 dark:bg-[#0E192D]/90 dark:shadow-none";

  return (
    <>
    {/* ===== HP: urutan prioritas — perlu tindakan, keuntungan, KPI, gerai, transaksi, grafik, insight ===== */}
    <div className={`space-y-4 transition-opacity md:hidden ${loading ? "opacity-70" : ""}`}>
      <MobileFilterBar
        summary={`${dateChipLabel} · ${outletName ?? "Semua gerai"}`}
        onOpen={() => {
          setDraft({ date: selectedDate, range: dateRange, outlet: dashOutletId });
          setFilterOpen(true);
        }}
      />

      {kpi && kpi.pendingVoidCount > 0 && (
        <Link href="/owner/pembatalan" className="flex min-h-14 items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 active:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-950/40">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-amber-900 dark:text-amber-200">Perlu tindakan</span>
            <span className="block truncate text-sm text-amber-800 dark:text-amber-300">
              {kpi.pendingVoidCount} pembatalan menunggu · <span className="font-mono tabular-nums">{formatRp(kpi.pendingVoidAmount)}</span> tertahan
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
        </Link>
      )}

      <section className="linkas-hero-bri-card relative isolate overflow-hidden rounded-2xl border border-[#3898F0]/30 p-5 text-white shadow-[0_18px_38px_-14px_rgba(0,82,156,0.52)]">
        <ParallaxDecor />
        <p className="text-sm text-sky-100/90">Keuntungan bersih · {dateChipLabel.toLowerCase()}</p>
        <p className="mt-1 font-display text-[32px] leading-tight font-bold tracking-tight tabular-nums">{netProfitLabel}</p>
        <p className="mt-2 text-sm text-sky-100/90">
          <span className="font-mono font-semibold text-white tabular-nums">{kpi?.activeTxCount ?? 0}</span> transaksi · Omzet{" "}
          <span className="font-mono font-semibold text-white tabular-nums">{formatRp(totalTurnover)}</span>
        </p>
      </section>
      <div ref={mobileHeroRef} aria-hidden="true" className="my-0! h-0" />

      {/* KPI lain: geser horizontal, kartu ~160px dengan snap */}
      <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1">
        {[
          { label: "Keuntungan kotor", value: formatRp(kpi?.grossProfit ?? 0), tone: "text-slate-900 dark:text-white", href: "/owner/pengaturan" },
          { label: "Pengeluaran", value: `-${formatRp(kpi?.totalExpense ?? 0)}`, tone: "text-rose-600 dark:text-rose-400", href: "/owner/pengeluaran" },
          { label: `Non tunai · ${nonCashPct}%`, value: formatRp(kpi?.totalNonCash ?? 0), tone: "text-slate-900 dark:text-white", href: txHref() },
          { label: "Tunai", value: formatRp(kpi?.totalCash ?? 0), tone: "text-slate-900 dark:text-white", href: txHref() },
          { label: "Piutang aktif", value: formatRp(kpi?.openReceivableAmount ?? 0), tone: "text-amber-700 dark:text-amber-400", href: "/owner/pengeluaran" },
          { label: "Dibatalkan", value: `${kpi?.voidedCount ?? 0} trx`, tone: "text-rose-600 dark:text-rose-400", href: "/owner/pembatalan" },
          ...(target ? [{ label: `Target ${target.targetTrx} trx`, value: `${target.pct}%`, tone: "text-[#00529C] dark:text-[#60B2FF]", href: txHref() }] : []),
        ].map((k) => (
          <Link key={k.label} href={k.href} className={`${mobileCard} w-[160px] shrink-0 snap-start`}>
            <p className="truncate text-sm text-slate-500 dark:text-slate-400">{k.label}</p>
            <p className={`mt-1.5 truncate font-mono text-base font-bold whitespace-nowrap tabular-nums ${k.tone}`}>{k.value}</p>
          </Link>
        ))}
      </div>

      {/* Performa per gerai: kartu, bukan tabel */}
      <section className={mobileCard}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Performa gerai ({outletRows.length})</h2>
          <Link href="/owner/transaksi" className="inline-flex h-11 items-center text-sm font-semibold text-[#00529C] dark:text-[#60B2FF]">Per gerai →</Link>
        </div>
        <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800/80">
          {sortedOutletRows.map((row) => {
            const crowd = crowdOf(row.outletId, row.txCount);
            const cancel = row.pendingVoidCount + row.voidedCount;
            return (
              <li key={row.outletId}>
                <Link href={`/owner/gerai/${row.outletId}`} className="block space-y-1 py-3 active:bg-[#EBF4FC]/60 dark:active:bg-white/[0.05]">
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{row.name}</p>
                    <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(row.netProfit)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{row.txCount}</span> trx · Omzet <span className="font-mono tabular-nums">{formatRp(row.totalTurnover)}</span>
                    </p>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        crowd === "RAMAI"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                          : crowd === "SEPI"
                            ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            : "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                      }`}
                    >
                      {crowd === "RAMAI" ? "Ramai" : crowd === "SEPI" ? "Sepi" : "Normal"}
                    </span>
                  </div>
                  <p className="truncate font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    Tunai {formatRp(row.totalCash)} · Non tunai {formatRp(row.totalNonCash)}
                    {row.expense > 0 ? ` · Biaya -${formatRp(row.expense)}` : ""}
                    {cancel > 0 ? ` · ${cancel} batal` : ""}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Transaksi terbaru */}
      <section className={mobileCard}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Transaksi terbaru</h2>
          <Link href={txHref()} className="inline-flex h-11 items-center text-sm font-semibold text-[#00529C] dark:text-[#60B2FF]">Lihat semua</Link>
        </div>
        {recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">Belum ada transaksi pada rentang ini.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recent.map((tx) => {
              const status = TX_STATUS_LABEL[tx.status];
              return (
                <li key={tx.id}>
                  <button type="button" onClick={() => openReceipt(tx)} className="w-full cursor-pointer space-y-1 py-3 text-left">
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</p>
                      <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-slate-900 tabular-nums dark:text-white">{formatRp(tx.totalAmount)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                        {tx.outletName.split(" · ")[0]} · {tx.userName} · {timeLabelWib(tx.createdAt)} · <span className="text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span>
                      </p>
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${status === "Aktif" ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]" : status === "Menunggu" ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300" : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"}`}>
                        {status}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Grafik: satu grafik per kartu */}
      <section className={mobileCard}>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tren keuntungan {rangeTitle(dateRange).toLowerCase()}</h2>
        <p className="mb-2 text-sm text-slate-500 dark:text-slate-400">Total <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">{netProfitLabel}</span></p>
        <LinkasProfitTrendChart data={trendPoints} compact />
      </section>

      <section className={mobileCard}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Rincian perputaran</h2>
          <Link href="/owner/pengeluaran" className="inline-flex h-11 items-center text-sm font-semibold text-[#00529C] dark:text-[#60B2FF]">Lihat biaya</Link>
        </div>
        <div className="flex items-center gap-4">
          <LinkasDonutRing percentage={nonCashPct} primaryColor={isDark ? "#3898F0" : "#00529C"} label="Non tunai" />
          <dl className="min-w-0 flex-1 space-y-2 text-sm">
            {[
              { k: "Non tunai", v: formatRp(kpi?.totalNonCash ?? 0), dot: "bg-[#00529C] dark:bg-[#3898F0]" },
              { k: "Tunai", v: formatRp(kpi?.totalCash ?? 0), dot: "bg-sky-400" },
              { k: "Total perputaran", v: formatRp(totalTurnover), dot: "bg-slate-400" },
            ].map((r) => (
              <div key={r.k} className="flex items-center gap-2">
                <dt className="flex min-w-0 flex-1 items-center gap-2 truncate text-slate-600 dark:text-slate-300">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${r.dot}`} />
                  {r.k}
                </dt>
                <dd className="shrink-0 font-mono font-bold whitespace-nowrap text-slate-900 tabular-nums dark:text-white">{r.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className={mobileCard}>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Rincian bank & e-wallet</h2>
        <div className="mt-2 mb-1 inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
          {(["Semua", "Bank", "E-Wallet"] as const).map((tab) => (
            <button key={tab} type="button" onClick={() => setChannelMixTab(tab)} className={`h-9 cursor-pointer rounded-lg px-3 text-sm font-semibold ${channelMixTab === tab ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]" : "text-slate-500 dark:text-slate-400"}`}>
              {tab}
            </button>
          ))}
        </div>
        {breakdown.length === 0 ? (
          <p className="py-4 text-sm text-slate-500 dark:text-slate-400">Belum ada transaksi bank atau e-wallet.</p>
        ) : (
          <ul>
            {breakdown.map((item) => (
              <li key={item.key}>
                <Link href={txHref({ productId: item.productId, provider: item.provider })} className="block space-y-1.5 py-2.5">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold text-slate-800 dark:text-white">{item.label}</span>
                    <span className="shrink-0 font-mono font-bold whitespace-nowrap text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(item.profit)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div style={{ width: `${item.pct}%` }} className="h-full rounded-full bg-[#00529C] dark:bg-[#3898F0]" />
                  </div>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{item.trx} transaksi · {item.category}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {insightPoints.length > 0 && (
        <section className={mobileCard}>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#F28C28]" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Insight AI</h2>
          </div>
          <ul className="mt-2 space-y-2">
            {(insightAll ? insightPoints : insightPoints.slice(0, 2)).map((point, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00529C] dark:bg-[#60B2FF]" />
                <span className="min-w-0">{point}</span>
              </li>
            ))}
          </ul>
          {insightPoints.length > 2 && (
            <button type="button" onClick={() => setInsightAll((v) => !v)} className="mt-1 inline-flex h-11 cursor-pointer items-center text-sm font-semibold text-[#00529C] dark:text-[#60B2FF]">
              {insightAll ? "Tampilkan lebih sedikit" : `Lihat semua (${insightPoints.length})`}
            </button>
          )}
        </section>
      )}

      <MobileSheet
        open={filterOpen}
        title="Filter ringkasan"
        onClose={() => setFilterOpen(false)}
        footer={
          <button
            type="button"
            onClick={() => {
              setSelectedDate(draft.date);
              setDateRange(draft.range);
              setDashOutletId(draft.outlet);
              setFilterOpen(false);
            }}
            className="h-12 w-full cursor-pointer rounded-xl bg-[#00529C] text-base font-semibold text-white dark:bg-[#0066C0]"
          >
            Terapkan
          </button>
        }
      >
        <SheetGroup label="Tanggal">
          <div className="flex flex-wrap gap-2">
            <SheetChip active={draft.range === "hari" && draft.date === todayIso} onClick={() => setDraft((d) => ({ ...d, date: todayIso, range: "hari" }))}>Hari ini</SheetChip>
            <SheetChip active={draft.range === "hari" && draft.date === shiftIsoDate(todayIso, -1)} onClick={() => setDraft((d) => ({ ...d, date: shiftIsoDate(todayIso, -1), range: "hari" }))}>Kemarin</SheetChip>
            <SheetChip active={draft.range === "minggu"} onClick={() => setDraft((d) => ({ ...d, date: todayIso, range: "minggu" }))}>7 hari</SheetChip>
            <SheetChip active={draft.range === "bulan"} onClick={() => setDraft((d) => ({ ...d, date: todayIso, range: "bulan" }))}>30 hari</SheetChip>
          </div>
          <label className="mt-2 block text-sm text-slate-500 dark:text-slate-400">
            Pilih tanggal
            <input type="date" value={draft.date} max={todayIso} onChange={(e) => e.target.value && setDraft((d) => ({ ...d, date: e.target.value }))} className={`${sheetSelectClass} mt-1`} />
          </label>
        </SheetGroup>
        <SheetGroup label="Gerai">
          <select value={draft.outlet} onChange={(e) => setDraft((d) => ({ ...d, outlet: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua {outlets.length} gerai</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </SheetGroup>
        <p className="text-sm text-slate-500 dark:text-slate-400">Saring per jenis transaksi tersedia di halaman Transaksi.</p>
      </MobileSheet>
    </div>

    <div className={`space-y-6 transition-opacity max-md:hidden ${loading ? "opacity-70" : ""}`}>
      <div ref={filterStickyRef} aria-hidden="true" className="my-0! h-0" />
      {/* Judul + bar filter: menempel di bawah header (desktop) agar filter selalu terjangkau */}
      <div
        className={`flex flex-col justify-between gap-4 md:flex-row md:items-center lg:sticky lg:top-16 lg:z-20 lg:-mx-8 lg:-mt-3 lg:mb-3 lg:border-b lg:px-8 lg:py-3 lg:transition-[background-color,border-color,box-shadow] lg:duration-200 lg:ease-out motion-reduce:transition-none ${
          filterStuck
            ? "lg:border-slate-200/80 lg:bg-white/95 lg:shadow-[0_6px_16px_-10px_rgba(15,23,42,0.18)] lg:backdrop-blur-xl dark:lg:border-white/10 dark:lg:bg-[#0B1528]/95"
            : "lg:border-transparent lg:bg-transparent"
        }`}
      >
        <div className="flex items-center gap-3">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Ringkasan</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Operasional Aktif
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dashOutletId}
            onChange={(e) => setDashOutletId(e.target.value)}
            aria-label="Pilih cakupan gerai"
            className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200"
          >
            <option value="ALL">Semua {outlets.length} Gerai</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>

          <LinkasCalendarPopover
            selectedDate={selectedDate}
            onSelectDate={(iso) => {
              setSelectedDate(iso);
              notify(`Menampilkan data tanggal ${formatDateId(iso)}`, "info");
            }}
          />

          <div className="inline-flex rounded-xl border border-slate-200/70 bg-slate-100 p-0.5 dark:border-slate-700/70 dark:bg-slate-800/80">
            {DATE_RANGE_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setDateRange(id)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  dateRange === id
                    ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3 kartu KPI utama */}
      <section className="grid grid-cols-1 gap-5 md:max-lg:grid-cols-2 lg:grid-cols-3">
        <article className="flex flex-col justify-between gap-4 rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.16)] backdrop-blur-xl transition-all hover:border-[#00529C]/35 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">Transaksi Tercatat</h2>
            <Link href={txHref()} className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Lihat Data
            </Link>
          </div>

          <div>
            <p className="font-display text-3xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">{kpi?.activeTxCount ?? 0}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Omzet <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{formatRp(totalTurnover)}</span>
            </p>
            <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {kpi?.pendingVoidCount ? `${kpi.pendingVoidCount} menunggu persetujuan batal` : `${kpi?.voidedCount ?? 0} transaksi dibatalkan pada rentang ini`}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{target ? `Rata-rata hari yang sama (${target.targetTrx} trx)` : "Rata-rata hari yang sama"}</span>
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{target ? `${target.pct}%` : "—"}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
              <div
                style={{ width: `${target?.pct ?? 0}%` }}
                className="h-full rounded-full bg-gradient-to-r from-[#00529C] via-[#0072CE] to-[#38BDF8] transition-all duration-500"
              />
            </div>
          </div>
        </article>

        <article className="linkas-hero-bri-card relative isolate flex flex-col justify-between gap-3.5 overflow-hidden rounded-2xl border border-[#3898F0]/30 p-5 text-white shadow-[0_18px_38px_-14px_rgba(0,82,156,0.52)]">
          <ParallaxDecor />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-sky-100/90">Keuntungan Bersih & Perputaran</h2>
            <Link href="/owner/pengaturan" className="cursor-pointer text-xs font-semibold text-sky-100 hover:text-white hover:underline">
              Atur Tarif
            </Link>
          </div>

          <div className="space-y-3">
            <div>
              <p className="font-display text-3xl font-bold tracking-tight text-white tabular-nums">{formatRp(kpi?.netBusinessProfit ?? 0)}</p>
              <p className="mt-1 text-xs text-sky-100/80">
                Kotor <span className="font-mono font-semibold text-white">{formatRp(kpi?.grossProfit ?? 0)}</span> · Biaya{" "}
                <span className="font-mono text-rose-200">-{formatRp(kpi?.totalExpense ?? 0)}</span>
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/20 bg-white/14 px-3.5 py-2.5 backdrop-blur-md">
              <p className="text-[11px] font-semibold text-sky-100">Total Perputaran</p>
              <p className="shrink-0 font-mono text-sm font-bold text-white tabular-nums">{formatRp(totalTurnover)}</p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/15 pt-2">
            {kpi && kpi.pendingVoidCount > 0 ? (
              <Link
                href="/owner/pembatalan"
                className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-amber-300/35 bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-400/30"
              >
                <span>Status: {kpi.pendingVoidCount} batal menunggu</span>
                <span>Tinjau →</span>
              </Link>
            ) : (
              <div className="flex w-full items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-300" />
                  Status: Normal
                </span>
                <span className="text-sky-100/75">Semua gerai aktif</span>
              </div>
            )}
          </div>
        </article>

        <article className="flex flex-col justify-between gap-3.5 rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.16)] backdrop-blur-xl transition-all hover:border-[#00529C]/35 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-400">Rincian Perputaran</h2>
            <Link href="/owner/pengeluaran" className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Lihat Biaya
            </Link>
          </div>

          <div className="flex items-center gap-4">
            <LinkasDonutRing percentage={nonCashPct} primaryColor={isDark ? "#3898F0" : "#00529C"} label="Non tunai" />

            <div className="min-w-0 flex-1 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#00529C] dark:bg-[#3898F0]" />
                  Non tunai
                </span>
                <span className="shrink-0 font-mono font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(kpi?.totalNonCash ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-sky-400" />
                  Tunai
                </span>
                <span className="shrink-0 font-mono font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(kpi?.totalCash ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate text-slate-600 dark:text-slate-300">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                  Keuntungan Bersih
                </span>
                <span className="shrink-0 font-mono font-bold text-[#15803D] tabular-nums dark:text-emerald-400">+{formatRp(kpi?.netBusinessProfit ?? 0)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Piutang Aktif</span>
            <span className="font-mono font-bold text-amber-700 tabular-nums dark:text-amber-400">{formatRp(kpi?.openReceivableAmount ?? 0)}</span>
          </div>
        </article>
      </section>
      <div ref={heroSentinelRef} aria-hidden="true" className="my-0! h-0" />

      {/* Transaksi terbaru + grafik tren */}
      <Reveal as="section" className="grid grid-cols-1 gap-5 md:max-lg:grid-cols-2 xl:grid-cols-12">
        <div className="flex flex-col rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-5 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-4 max-lg:sticky max-lg:top-16 max-lg:z-10 max-lg:-mx-5 max-lg:-mt-5 max-lg:rounded-t-2xl max-lg:bg-white/95 max-lg:px-5 max-lg:pt-5 max-lg:backdrop-blur-md dark:border-white/8 dark:max-lg:bg-[#0E192D]/95">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Transaksi Terbaru</h2>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                +{kpi?.activeTxCount ?? 0} aktif
              </span>
            </div>
            <Link href={txHref()} className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Lihat Semua
            </Link>
          </div>

          {recent.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada transaksi pada rentang ini.</p>
          ) : (
            <ul className="flex-1 divide-y divide-slate-100 dark:divide-slate-800/80">
              {recent.map((tx) => {
                const status = TX_STATUS_LABEL[tx.status];
                return (
                  <li key={tx.id}>
                    <button
                      type="button"
                      onClick={() => openReceipt(tx)}
                      className="group -mx-2 flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2 py-3 text-left transition-colors hover:bg-[#EBF4FC]/60 dark:hover:bg-white/[0.05]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBF4FC] font-mono text-xs font-bold text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]">
                          {providerInitials(tx.provider ?? tx.productName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-[#00529C] dark:text-white dark:group-hover:text-[#60B2FF]">
                            {formatTxTitle(tx.productName, tx.provider)}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {tx.outletName.split(" · ")[0]} · {tx.userName} · {timeLabelWib(tx.createdAt).replace(" WIB", "")}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <div className="text-right">
                          <p className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(tx.totalAmount)}</p>
                          <p className="font-mono text-[10px] whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400">
                            <span className="hidden sm:inline">Pokok {formatRp(tx.principalAmount)} · </span><span className="font-semibold text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span>
                          </p>
                        </div>
                        <span
                          className={`hidden rounded-md px-2 py-0.5 text-[10px] font-semibold sm:inline-block ${
                            status === "Aktif"
                              ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                              : status === "Menunggu"
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                          }`}
                        >
                          {status}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-7 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Tren Keuntungan {rangeTitle(dateRange)}</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {outletName ?? `Akumulasi ${outlets.length} gerai`} · Tanggal {formatDateId(selectedDate)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-display text-xl font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(kpi?.netBusinessProfit ?? 0)}</p>
              <p className="text-[11px] text-slate-400">Total keuntungan bersih</p>
            </div>
          </div>

          <LinkasProfitTrendChart data={trendPoints} />
        </div>
      </Reveal>

      {/* Rincian bank & e-wallet + performa gerai */}
      <Reveal as="section" className="grid grid-cols-1 gap-5 md:max-lg:grid-cols-2 xl:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-5 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Rincian Bank & E-Wallet</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400"><span className="md:hidden">Ketuk baris untuk saring transaksi bank/e-wallet terkait</span><span className="max-md:hidden">Klik baris untuk saring transaksi bank/e-wallet terkait</span></p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              {(["Semua", "Bank", "E-Wallet"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setChannelMixTab(tab)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    channelMixTab === tab ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]" : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {breakdown.length === 0 && <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada transaksi bank/e-wallet.</p>}
            {breakdown.map((item) => (
              <Link
                key={item.key}
                href={txHref({ provider: item.provider, productId: item.productId })}
                className="group -mx-2 block w-full cursor-pointer space-y-1.5 rounded-xl p-2 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-slate-800 transition-colors group-hover:text-[#00529C] dark:text-white dark:group-hover:text-[#60B2FF]">{item.label}</span>
                  <span className="shrink-0 font-mono font-bold text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(item.profit)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    style={{ width: `${item.pct}%` }}
                    className={`h-full rounded-full transition-all duration-300 ${item.category === "E-Wallet" ? "bg-[#0066C0] dark:bg-[#3898F0]" : "bg-[#00529C] dark:bg-[#60B2FF]"}`}
                  />
                </div>
                <p className="font-mono text-[11px] text-slate-400">
                  {item.trx} transaksi · {item.category}
                </p>
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-7 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Performa Gerai ({outletRows.length})</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400"><span className="md:hidden">Ketuk salah satu gerai untuk melihat ringkasan dan alur hari ini di gerai tersebut</span><span className="max-md:hidden">Klik salah satu gerai untuk melihat ringkasan dan alur hari ini di gerai tersebut</span></p>
            </div>
            <Link href="/owner/transaksi" className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Pilih per Gerai →
            </Link>
          </div>

          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:border-slate-800">
                  <th className="py-2.5 pr-3">Gerai</th>
                  <th className="px-2 py-2.5 text-right">Trx</th>
                  <th className="px-2 py-2.5 text-right">Omzet</th>
                  <th className="px-2 py-2.5 text-right">Keuntungan Bersih</th>
                  <th className="px-2 py-2.5 text-right">Tunai / Non tunai</th>
                  <th className="py-2.5 pl-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {outletRows.map((row) => {
                  const outlet = outlets.find((o) => o.id === row.outletId);
                  const cancel = row.pendingVoidCount + row.voidedCount;
                  return (
                    <tr
                      key={row.outletId}
                      onClick={() => router.push(`/owner/gerai/${row.outletId}`)}
                      className="cursor-pointer transition-colors hover:bg-[#EBF4FC]/50 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EBF4FC] font-mono text-[11px] font-bold text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]">
                            {row.code}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">{row.name}</p>
                            <p className="truncate text-[11px] text-slate-400">{outlet?.address ?? ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">{row.txCount}</td>
                      <td className="px-2 py-3 text-right font-mono text-slate-600 tabular-nums dark:text-slate-300">{formatRp(row.totalTurnover)}</td>
                      <td className="px-2 py-3 text-right">
                        <p className="font-mono font-bold text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(row.netProfit)}</p>
                        {row.expense > 0 && <p className="font-mono text-[10px] text-rose-500 tabular-nums">-{formatRp(row.expense)} biaya</p>}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <p className="font-mono font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(row.totalCash)}</p>
                        <p className="font-mono text-[10px] text-slate-400 tabular-nums">{formatRp(row.totalNonCash)} non-tunai</p>
                      </td>
                      <td className="py-3 pl-2 text-right">
                        {cancel > 0 ? (
                          <span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">{cancel} batal</span>
                        ) : (
                          <span className="inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">Normal</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Reveal>
    </div>
    </>
  );
}
