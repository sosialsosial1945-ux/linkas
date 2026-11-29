"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Clock3,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { OwnerShell } from "@/components/layout/OwnerShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate } from "@/lib/utils";
import type { AiInsightsResponse, DashboardReportResponse } from "@/types/api";

type DatePreset = "today" | "7d" | "30d";

function wibYmdOffset(daysBack: number): string {
  const nowWib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  nowWib.setDate(nowWib.getDate() - daysBack);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${nowWib.getFullYear()}-${pad(nowWib.getMonth() + 1)}-${pad(nowWib.getDate())}`;
}

function DashboardContent() {
  const router = useRouter();
  const outletTableCaptionId = useId();
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [startDate, setStartDate] = useState(() => wibYmdOffset(29));
  const [endDate, setEndDate] = useState(() => wibYmdOffset(0));
  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [ai, setAi] = useState<AiInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiRefreshing, setAiRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (next: DatePreset) => {
    setPreset(next);
    const end = wibYmdOffset(0);
    setEndDate(end);
    if (next === "today") setStartDate(end);
    else if (next === "7d") setStartDate(wibYmdOffset(6));
    else setStartDate(wibYmdOffset(29));
  };

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, aiRes] = await Promise.all([
        apiFetch<DashboardReportResponse>(
          `/api/v1/reports/dashboard?startDate=${startDate}&endDate=${endDate}`
        ),
        apiFetch<AiInsightsResponse>("/api/v1/ai/insights"),
      ]);
      setReport(dashRes);
      setAi(aiRes);
    } catch (err) {
      setError(
        err instanceof LinkKasApiError
          ? err.message
          : "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
      );
    } finally {
      setLoading(false);
    }
  }, [endDate, startDate]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleRefreshAi = async () => {
    setAiRefreshing(true);
    try {
      const fresh = await apiFetch<AiInsightsResponse>("/api/v1/ai/insights?refresh=true");
      setAi(fresh);
    } finally {
      setAiRefreshing(false);
    }
  };

  const maxDailyNet = useMemo(() => {
    if (!report || report.dailyTrend.length === 0) return 1;
    return Math.max(1, ...report.dailyTrend.map((d) => Math.abs(d.netProfit)));
  }, [report]);

  const kpi = report?.kpi;

  return (
    <div className="space-y-5">
      {/* Header + Filter Periode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold leading-tight">Ringkasan</h1>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "today", label: "Hari Ini" },
              { id: "7d", label: "7 Hari" },
              { id: "30d", label: "30 Hari" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className="min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: preset === p.id ? "var(--accent-primary)" : "var(--bg-surface)",
                borderColor: preset === p.id ? "var(--accent-primary)" : "var(--border-subtle)",
                color: preset === p.id ? "#ffffff" : "var(--text-secondary)",
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={loadDashboard}
            aria-label="Muat ulang ringkasan"
            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Alert Banners: Pending Approval & Piutang */}
      {kpi && (kpi.pendingVoidCount > 0 || kpi.openReceivableCount > 0) && (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {kpi.pendingVoidCount > 0 && (
            <Link
              href="/owner/pembatalan?tab=pending"
              className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold"
              style={{
                backgroundColor: "var(--status-warning-soft)",
                borderColor: "color-mix(in srgb, var(--status-warning) 35%, transparent)",
                color: "var(--status-warning)",
              }}
            >
              <span className="flex items-center gap-2">
                <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {kpi.pendingVoidCount} batal menunggu ·{" "}
                  <span className="tabular-rupiah">{formatRupiah(kpi.pendingVoidAmount)}</span>
                </span>
              </span>
              <span className="shrink-0 underline">Tinjau</span>
            </Link>
          )}
          {kpi.openReceivableCount > 0 && (
            <Link
              href="/owner/pengeluaran?tab=piutang"
              className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-warm-soft)",
                borderColor: "color-mix(in srgb, var(--accent-warm) 35%, transparent)",
                color: "var(--accent-warm)",
              }}
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {kpi.openReceivableCount} piutang aktif ·{" "}
                  <span className="tabular-rupiah">{formatRupiah(kpi.openReceivableAmount)}</span>
                </span>
              </span>
              <span className="shrink-0 underline">Lihat</span>
            </Link>
          )}
        </div>
      )}

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border p-5 text-sm"
          style={{
            backgroundColor: "var(--status-danger-soft)",
            borderColor: "color-mix(in srgb, var(--status-danger) 30%, transparent)",
            color: "var(--status-danger)",
          }}
        >
          {error}
        </div>
      ) : loading || !report || !kpi ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          ))}
        </div>
      ) : (
        <>
          {/* 4 Kartu KPI Utama (clamp tabular Rupiah anti-potong) */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <article
              className="rounded-3xl border p-4.5"
              style={{
                background: "linear-gradient(135deg, #153B2E 0%, #225440 100%)",
                borderColor: "transparent",
                color: "#F3F0E9",
              }}
            >
              <p className="text-xs font-medium opacity-80">Laba bersih</p>
              <p
                className="tabular-rupiah mt-1.5 font-bold whitespace-nowrap"
                style={{ fontSize: "clamp(19px, 1.8vw, 24px)" }}
              >
                {formatRupiah(kpi.netBusinessProfit)}
              </p>
              <p className="mt-1.5 text-xs opacity-80">
                {kpi.activeTxCount.toLocaleString("id-ID")} trx · {kpi.voidedCount} batal
              </p>
            </article>

            <article
              className="rounded-3xl border p-4.5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Laba kotor
              </p>
              <p
                className="tabular-rupiah mt-1.5 font-bold whitespace-nowrap"
                style={{ fontSize: "clamp(19px, 1.8vw, 24px)" }}
              >
                {formatRupiah(kpi.grossProfit)}
              </p>
              <p className="mt-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
                {report.byOutlet.length} gerai aktif
              </p>
            </article>

            <article
              className="rounded-3xl border p-4.5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Total omzet
              </p>
              <p
                className="tabular-rupiah mt-1.5 font-bold whitespace-nowrap"
                style={{ fontSize: "clamp(19px, 1.8vw, 24px)" }}
              >
                {formatRupiah(kpi.totalTurnover)}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-x-3 text-[11px]" style={{ color: "var(--text-muted)" }}>
                <span className="inline-flex items-center gap-0.5">
                  <ArrowDownLeft className="h-3 w-3" style={{ color: "var(--status-success)" }} aria-hidden="true" />
                  Tunai {formatRupiah(kpi.totalCash)}
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <ArrowUpRight className="h-3 w-3" style={{ color: "var(--accent-warm)" }} aria-hidden="true" />
                  Non-tunai {formatRupiah(kpi.totalNonCash)}
                </span>
              </div>
            </article>

            <article
              className="rounded-3xl border p-4.5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Pengeluaran
              </p>
              <p
                className="tabular-rupiah mt-1.5 font-bold whitespace-nowrap"
                style={{ fontSize: "clamp(19px, 1.8vw, 24px)" }}
              >
                {formatRupiah(kpi.totalExpense)}
              </p>
              <p className="mt-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
                Gerai {formatRupiah(kpi.outletExpense)} · Pusat {formatRupiah(kpi.centralExpense)}
              </p>
            </article>
          </section>

          {/* Panel Editorial AI Business Insights (BR-14) */}
          {ai && (
            <section
              className="rounded-3xl border border-t-4 p-5"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                borderTopColor: "var(--accent-warm)",
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="h-4 w-4" style={{ color: "var(--accent-warm)" }} aria-hidden="true" />
                  <h2 className="text-base font-bold">Ringkasan AI</h2>
                  <StatusBadge
                    tone={ai.source === "AI_ENHANCED" ? "success" : "warning"}
                    label={ai.source === "AI_ENHANCED" ? "AI Gemini" : "Data SQL"}
                  />
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {formatWibDate(ai.generatedAt)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={aiRefreshing}
                  onClick={handleRefreshAi}
                  className="lk-btn-secondary min-h-[38px] px-3 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${aiRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
                  <span>{aiRefreshing ? "Memperbarui…" : "Perbarui"}</span>
                </button>
              </div>

              <ul className="mt-3.5 space-y-2 text-sm leading-snug">
                {ai.summaryBullets.map((b, idx) => (
                  <li
                    key={idx}
                    className="rounded-2xl px-3.5 py-2.5"
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                  >
                    {b}
                  </li>
                ))}
              </ul>

              <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
                {ai.dayOfWeekPattern && (
                  <div
                    className="rounded-2xl border p-3.5"
                    style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                  >
                    <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Jam sibuk
                    </p>
                    <p className="mt-1 text-sm font-bold">
                      {ai.dayOfWeekPattern.busiestDay} ·{" "}
                      {String(ai.dayOfWeekPattern.peakHourWib).padStart(2, "0")}:00 WIB
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      Tersepi: {ai.dayOfWeekPattern.quietestDay}
                    </p>
                  </div>
                )}

                {ai.topProfitProducts[0] && (
                  <div
                    className="rounded-2xl border p-3.5"
                    style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                  >
                    <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Laba tertinggi
                    </p>
                    <p className="mt-1 text-sm font-bold">
                      {ai.topProfitProducts[0].productName}
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {ai.topProfitProducts[0].outletName} ·{" "}
                      <span className="tabular-rupiah font-semibold">
                        {formatRupiah(ai.topProfitProducts[0].grossProfit)}
                      </span>{" "}
                      ({ai.topProfitProducts[0].profitSharePct}%)
                    </p>
                  </div>
                )}

                <div
                  className="rounded-2xl border p-3.5"
                  style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                >
                  <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                    Pengawasan
                  </p>
                  {ai.anomalies[0] ? (
                    <p className="mt-1 text-xs leading-snug" style={{ color: "var(--text-secondary)" }}>
                      <strong>{ai.anomalies[0].outletName}:</strong> {ai.anomalies[0].message}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm font-semibold" style={{ color: "var(--status-success)" }}>
                      Normal, tanpa anomali.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Grafik Tren Laba Harian + Top Produk */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section
              className="rounded-3xl border p-5 lg:col-span-2"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
                  <h2 className="text-base font-bold">Tren laba harian</h2>
                </div>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {report.dailyTrend.length} hari
                </span>
              </div>

              {report.dailyTrend.length === 0 ? (
                <p className="py-10 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                  Belum ada data pada rentang ini.
                </p>
              ) : (
                <div className="mt-5 flex h-44 items-end gap-1.5 overflow-x-auto pb-2">
                  {report.dailyTrend.slice(-21).map((d) => {
                    const heightPct = Math.max(8, Math.round((Math.abs(d.netProfit) / maxDailyNet) * 100));
                    const positive = d.netProfit >= 0;
                    return (
                      <div
                        key={d.date}
                        className="flex min-w-[26px] flex-1 flex-col items-center gap-1.5"
                        title={`${d.date}: Laba bersih ${formatRupiah(d.netProfit)} (${d.txCount} trx)`}
                      >
                        <div className="flex h-32 w-full items-end justify-center">
                          <div
                            className="w-full max-w-[24px] rounded-t-lg transition-all"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: positive ? "var(--accent-primary)" : "var(--status-danger)",
                            }}
                          />
                        </div>
                        <span className="tabular-rupiah text-[10px]" style={{ color: "var(--text-muted)" }}>
                          {d.date.slice(8, 10)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section
              className="rounded-3xl border p-5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">Produk teratas</h2>
              <ul className="mt-3 space-y-2.5">
                {report.byProduct.slice(0, 6).map((p) => (
                  <li key={p.productId} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {p.count.toLocaleString("id-ID")} trx
                      </p>
                    </div>
                    <span className="tabular-rupiah shrink-0 text-xs font-bold" style={{ color: "var(--accent-primary)" }}>
                      {formatRupiah(p.grossProfit)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Tabel Perbandingan 6 Gerai (responsive-table + klik drill-down ke SCR-07) */}
          <section className="space-y-3">
            <h2 id={outletTableCaptionId} className="text-base font-bold">
              Performa gerai
            </h2>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={outletTableCaptionId}
              className="lk-table-wrapper"
            >
              <table className="lk-table lk-table-stackable">
                <thead>
                  <tr>
                    <th scope="col">Gerai</th>
                    <th scope="col">Trx</th>
                    <th scope="col">Tunai</th>
                    <th scope="col">Non-Tunai</th>
                    <th scope="col">Laba Kotor</th>
                    <th scope="col">Biaya</th>
                    <th scope="col">Laba Bersih</th>
                    <th scope="col">Batal</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byOutlet.map((o) => (
                    <tr
                      key={o.outletId}
                      onClick={() =>
                        router.push(
                          `/owner/transaksi?outletId=${o.outletId}&startDate=${startDate}&endDate=${endDate}`
                        )
                      }
                      className="cursor-pointer"
                    >
                      <th scope="row">
                        <span className="tabular-rupiah mr-2 rounded bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-xs font-bold text-[var(--accent-primary)]">
                          {o.code}
                        </span>
                        <span>{o.name}</span>
                      </th>
                      <td data-label="Trx" className="tabular-rupiah">
                        {o.txCount.toLocaleString("id-ID")}
                      </td>
                      <td data-label="Tunai" className="tabular-rupiah">
                        {formatRupiah(o.totalCash)}
                      </td>
                      <td data-label="Non-Tunai" className="tabular-rupiah">
                        {formatRupiah(o.totalNonCash)}
                      </td>
                      <td data-label="Laba Kotor" className="tabular-rupiah font-semibold">
                        {formatRupiah(o.grossProfit)}
                      </td>
                      <td data-label="Biaya" className="tabular-rupiah">
                        {formatRupiah(o.expense)}
                      </td>
                      <td
                        data-label="Laba Bersih"
                        className="tabular-rupiah font-bold"
                        style={{ color: o.netProfit >= 0 ? "var(--accent-primary)" : "var(--status-danger)" }}
                      >
                        {formatRupiah(o.netProfit)}
                      </td>
                      <td data-label="Batal">
                        {o.pendingVoidCount > 0 ? (
                          <StatusBadge tone="warning" label={`${o.pendingVoidCount} Menunggu`} />
                        ) : (
                          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                            {o.voidedCount} batal
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function OwnerDashboardPage() {
  return <OwnerShell>{() => <DashboardContent />}</OwnerShell>;
}
