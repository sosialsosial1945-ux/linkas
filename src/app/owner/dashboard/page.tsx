"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { OutletLink, rowButtonProps } from "@/components/owner/OutletLink";
import { LinkasCalendarPopover, LinkasDonutRing, LinkasProfitTrendChart } from "@/components/linkas/LinkasOwnerCharts";
import { formatRp, formatTxTitle, timeLabelWib, TX_STATUS_LABEL } from "@/lib/linkas/format";
import { DATE_RANGE_OPTIONS, buildTrendPoints, rangeDates, rangeTitle, formatDateId } from "@/lib/linkas/owner-range";
import { useColorScheme } from "@/lib/linkas/theme";
import { ParallaxDecor, Reveal, usePastTop } from "@/components/linkas/ScrollEffects";
import { LetterDrop, SlotRoll, SplitFlap, SplitReveal } from "@/components/linkas/TextFx";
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
  const netProfitLabel = formatRp(kpi?.netBusinessProfit ?? 0);
  const pastHero = deskPastHero;
  const [insightAll, setInsightAll] = useState(false);
  const insightPoints = [
    ...(insights?.summaryBullets ?? []),
    ...(insights?.anomalies ?? []).map((a) => `${a.outletName}: ${a.message}`),
  ];
  useEffect(() => {
    setHeaderPin({ solid: pastHero, summaryLabel: "Keuntungan bersih", summaryValue: netProfitLabel });
  }, [netProfitLabel, pastHero, setHeaderPin]);
  useEffect(() => () => setHeaderPin(null), [setHeaderPin]);


  return (
    <div className={`space-y-6 transition-opacity ${loading ? "opacity-70" : ""}`}>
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
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"><LetterDrop text="Ringkasan" /></h1>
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
          {dashOutletId !== "ALL" && (
            <Link
              href={`/owner/gerai/${dashOutletId}`}
              className="inline-flex h-9 items-center rounded-xl border border-[#00529C]/25 bg-white px-3 text-xs font-semibold text-[#00529C] hover:bg-[#EBF4FC] max-md:h-11 dark:border-[#60B2FF]/30 dark:bg-[#111827] dark:text-[#60B2FF]"
            >
              Detail gerai →
            </Link>
          )}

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
            <p className="font-display text-3xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white"><SplitFlap value={String(kpi?.activeTxCount ?? 0)} /></p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Omzet <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{formatRp(totalTurnover)}</span>
            </p>
            <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {kpi?.pendingVoidCount ? `${kpi.pendingVoidCount} menunggu persetujuan batal` : `${kpi?.voidedCount ?? 0} transaksi dibatalkan`}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{target ? `Rata-rata hari yang sama (${target.targetTrx} trx)` : "Rata-rata hari yang sama"}</span>
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{target ? `${target.pct}%` : "—"}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
              <div
                key={`target-${target?.pct ?? 0}`}
                style={{ width: `${target?.pct ?? 0}%` }}
                className="lk-liquid h-full rounded-full bg-gradient-to-r from-[#00529C] via-[#0072CE] to-[#38BDF8] transition-all duration-500"
              />
            </div>
          </div>
        </article>

        <article className="linkas-hero-bri-card lk-shine relative isolate flex flex-col justify-between gap-3.5 overflow-hidden rounded-2xl border border-[#3898F0]/30 p-5 text-white shadow-[0_18px_38px_-14px_rgba(0,82,156,0.52)]">
          <ParallaxDecor />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-sky-100/90">Keuntungan Bersih & Perputaran</h2>
            <Link href="/owner/pengaturan" className="cursor-pointer text-xs font-semibold text-sky-100 hover:text-white hover:underline">
              Atur Tarif
            </Link>
          </div>

          <div className="space-y-3">
            <div>
              <p className="font-display text-3xl font-bold tracking-tight text-white tabular-nums"><SlotRoll value={formatRp(kpi?.netBusinessProfit ?? 0)} /></p>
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

      {/* Catatan penting (narasi /ai/insights; angka tetap dari SQL, BR-14) */}
      {insightPoints.length > 0 && (
        <section className="rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.16)] backdrop-blur-xl dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#F28C28]" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white"><SplitReveal text="Catatan Penting untuk Anda" /></h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Dari data transaksi Anda
            </span>
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {(insightAll ? insightPoints : insightPoints.slice(0, 2)).map((point, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00529C] dark:bg-[#60B2FF]" />
                <span className="min-w-0">{point}</span>
              </li>
            ))}
          </ul>
          {insightPoints.length > 2 && (
            <button type="button" onClick={() => setInsightAll((v) => !v)} className="mt-2 inline-flex h-11 cursor-pointer items-center text-sm font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              {insightAll ? "Tampilkan lebih sedikit" : `Lihat semua (${insightPoints.length})`}
            </button>
          )}
        </section>
      )}

      {/* Transaksi terbaru + grafik tren */}
      <Reveal as="section" className="grid grid-cols-1 gap-5 md:max-lg:grid-cols-2 xl:grid-cols-12">
        <div className="flex flex-col rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-5 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-4 max-lg:sticky max-lg:top-16 max-lg:z-10 max-lg:-mx-5 max-lg:-mt-5 max-lg:rounded-t-2xl max-lg:bg-white/95 max-lg:px-5 max-lg:pt-5 max-lg:backdrop-blur-md dark:border-white/8 dark:max-lg:bg-[#0E192D]/95">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white"><SplitReveal text="Transaksi Terbaru" /></h2>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                +{kpi?.activeTxCount ?? 0} aktif
              </span>
            </div>
            <Link href={txHref()} className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Lihat Semua
            </Link>
          </div>

          {recent.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada transaksi.</p>
          ) : (
            <ul className="flex-1 divide-y divide-slate-100 dark:divide-slate-800/80">
              {recent.map((tx) => {
                const status = TX_STATUS_LABEL[tx.status];
                return (
                  <li key={tx.id}>
                    <div
                      {...rowButtonProps(() => openReceipt(tx))}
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
                            <OutletLink outletId={tx.outletId} name={tx.outletName.split(" · ")[0] ?? tx.outletName} /> · {tx.userName} · {timeLabelWib(tx.createdAt).replace(" WIB", "")}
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
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_10px_30px_-14px_rgba(0,82,156,0.14)] backdrop-blur-xl xl:col-span-7 dark:border-white/10 dark:bg-[#0E192D]/82 dark:shadow-none">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white"><SplitReveal key={dateRange} text={`Keuntungan ${rangeTitle(dateRange)}`} /></h2>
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
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white"><SplitReveal text="Rincian Bank & E-Wallet" /></h2>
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
                    className={`lk-liquid h-full rounded-full transition-all duration-300 ${item.category === "E-Wallet" ? "bg-[#0066C0] dark:bg-[#3898F0]" : "bg-[#00529C] dark:bg-[#60B2FF]"}`}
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
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white"><SplitReveal text={`Performa Gerai (${outletRows.length})`} /></h2>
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
  );
}
