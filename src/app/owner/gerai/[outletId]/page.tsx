"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Flag, MapPin, Minus, Smartphone } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LinkasCalendarPopover } from "@/components/linkas/LinkasOwnerCharts";
import { TX_STATUS_LABEL, expenseCategoryLabel, formatRp, formatTxTitle, timeLabelWib } from "@/lib/linkas/format";
import { formatDateId, todayBusinessDate } from "@/lib/linkas/owner-range";
import type {
  DashboardReportResponse,
  ExpenseDto,
  ListExpensesResponse,
  ListTransactionsResponse,
  ListVoidRequestsResponse,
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

/**
 * SCR-12 Detail Gerai — ringkasan satu gerai untuk satu tanggal: alur hari ini
 * (Buka kasir → Transaksi → Pengeluaran → Pengajuan batal → Rekap harian),
 * rincian gerai, keuntungan, komposisi layanan, dan transaksi terakhir.
 * Semua angka dari SQL deterministik (`/reports/dashboard?outletId`), BR-05/08/14.
 */
export default function OwnerGeraiDetailPage() {
  const params = useParams<{ outletId: string }>();
  const outletId = params.outletId;
  const { outlets, selectedDate, setSelectedDate, openReceipt } = useOwnerContext();
  const outlet = outlets.find((o) => o.id === outletId) ?? null;
  const isToday = selectedDate === todayBusinessDate();

  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [latestTx, setLatestTx] = useState<TransactionDto[]>([]);
  const [earliestTx, setEarliestTx] = useState<TransactionDto | null>(null);
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [pendingVoids, setPendingVoids] = useState<VoidRequestDetailDto[]>([]);
  const [users, setUsers] = useState<UserListItemDto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!outletId) return;
    let active = true;
    setLoading(true);
    const range = `startDate=${selectedDate}&endDate=${selectedDate}&outletId=${outletId}`;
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
        // Transaksi pertama hari itu: daftar terurut terbaru, jadi ambil item terakhir di halaman terakhir.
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
  }, [outletId, selectedDate]);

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

  if (!outlet) {
    return (
      <div className="space-y-4">
        <Link href="/owner/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Ringkasan
        </Link>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-400">
          Gerai tidak ditemukan atau sudah tidak tersedia.
        </div>
      </div>
    );
  }

  const tabs = [
    { label: "Ringkasan", href: `/owner/gerai/${outlet.id}`, active: true },
    { label: "Transaksi", href: `/owner/transaksi?outletId=${outlet.id}`, active: false, badge: txCount },
    { label: "Pengeluaran", href: "/owner/pengeluaran", active: false, badge: activeExpenses.length },
    { label: "Pembatalan", href: "/owner/pembatalan", active: false, badge: pendingVoids.length },
    { label: "Penjaga", href: "/owner/gerai-penjaga", active: false, badge: guards.length },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb + tab halaman (gaya "Overview · Quote · Questions") */}
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Link href="/owner/dashboard" className="hover:text-[#00529C] hover:underline dark:hover:text-[#60B2FF]">Ringkasan</Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href="/owner/gerai-penjaga" className="hover:text-[#00529C] hover:underline dark:hover:text-[#60B2FF]">Gerai</Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-slate-900 dark:text-white">{outlet.name}</span>
        </nav>
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((t) => (
            <Link
              key={t.label}
              href={t.href}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                t.active
                  ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-700 dark:text-slate-200">{t.badge}</span>
              )}
            </Link>
          ))}
        </div>
      </div>

      {/* Judul gerai */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{outlet.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#00529C] dark:bg-[#60B2FF]" />
              BRILink EDC & Mobile
            </span>
            <span>
              Kode gerai <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{outlet.code}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold ${
                outlet.isActive ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-slate-100 text-slate-500 dark:bg-slate-800"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${outlet.isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
              {outlet.isActive ? "Aktif" : "Nonaktif"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 self-start">
          <LinkasCalendarPopover selectedDate={selectedDate} onSelectDate={setSelectedDate} />
          <Link
            href={`/kasir?outletId=${outlet.id}`}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#00529C]/25 bg-white px-3.5 text-xs font-semibold text-[#00529C] hover:bg-[#EBF4FC] dark:border-[#60B2FF]/30 dark:bg-[#111827] dark:text-[#60B2FF] dark:hover:bg-[#00529C]/20"
          >
            <Smartphone className="h-4 w-4" />
            <span>Buka Kasir</span>
          </Link>
        </div>
      </div>

      {/* Alur hari ini */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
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
      </section>

      {/* Rincian gerai + Keuntungan */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Rincian gerai</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Yang dicatat LinKas untuk gerai ini</p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <MapPin className="h-3.5 w-3.5" />
              {outlet.timezone}
            </span>
          </div>
          <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-3">
            {[
              { k: "Nama gerai", v: outlet.name },
              { k: "Kode gerai", v: outlet.code, mono: true },
              { k: "Status", v: outlet.isActive ? "Aktif beroperasi" : "Nonaktif" },
              { k: "Alamat", v: outlet.address ?? "—" },
              { k: "Kanal", v: "EDC Fisik & BRILink Mobile" },
              { k: "Tanggal laporan", v: formatDateId(selectedDate) },
              { k: "Penjaga", v: guards.length > 0 ? guards.map((g) => `${g.name} (${g.userCode})`).join(", ") : "Belum ada penjaga" },
              { k: "Transaksi pertama", v: earliestTx ? `${timeLabelWib(earliestTx.createdAt)} · ${earliestTx.userName}` : "—" },
              { k: "Transaksi terakhir", v: newest ? `${timeLabelWib(newest.createdAt)} · ${newest.userName}` : "—" },
            ].map((row) => (
              <div key={row.k}>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">{row.k}</dt>
                <dd className={`mt-1 text-sm font-medium text-slate-900 dark:text-white ${row.mono ? "font-mono" : ""}`}>{row.v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Keuntungan bersih</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{formatDateId(selectedDate)} · setelah pengeluaran gerai</p>
          <p className="mt-3 font-display text-4xl font-bold tracking-tight text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(kpi?.netBusinessProfit ?? 0)}</p>
          <dl className="mt-4 divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {[
              { k: "Total perputaran", v: formatRp(kpi?.totalTurnover ?? 0) },
              { k: "Tunai", v: formatRp(kpi?.totalCash ?? 0) },
              { k: "Non tunai", v: formatRp(kpi?.totalNonCash ?? 0) },
              { k: "Transaksi aktif", v: `${txCount} trx` },
              { k: "Keuntungan kotor (tarif)", v: formatRp(kpi?.grossProfit ?? 0), tone: "text-slate-900 dark:text-white" },
              { k: "Pengeluaran gerai", v: `-${formatRp(expenseTotal)}`, tone: "text-rose-600 dark:text-rose-400" },
              { k: "Nilai ditahan (menunggu batal)", v: formatRp(heldAmount), tone: pendingVoids.length > 0 ? "text-amber-700 dark:text-amber-400" : undefined },
              { k: "Dibatalkan", v: `${voidedCount} trx` },
              { k: "Piutang terbuka", v: formatRp(kpi?.openReceivableAmount ?? 0) },
            ].map((row) => (
              <div key={row.k} className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">{row.k}</dt>
                <dd className={`font-mono font-semibold tabular-nums ${row.tone ?? "text-slate-700 dark:text-slate-200"}`}>{row.v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {/* Komposisi layanan + transaksi terakhir + pengeluaran */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Komposisi layanan</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Transaksi aktif per produk</p>
          <table className="mt-3 w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:border-slate-800">
                <th className="py-2 pr-2">Produk</th>
                <th className="px-2 py-2 text-right">Trx</th>
                <th className="py-2 pl-2 text-right">Keuntungan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {(report?.byProduct ?? []).length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500 dark:text-slate-400">Belum ada transaksi pada tanggal ini.</td>
                </tr>
              ) : (
                (report?.byProduct ?? []).map((row) => (
                  <tr key={row.productId}>
                    <td className="py-2.5 pr-2 font-semibold text-slate-900 dark:text-white">{row.name}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-300">{row.count}</td>
                    <td className="py-2.5 pl-2 text-right font-mono font-semibold text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(row.grossProfit)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Transaksi terakhir</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400"><span className="md:hidden">Ketuk untuk membuka struk digital</span><span className="max-md:hidden">Klik untuk membuka struk digital</span></p>
            </div>
            <Link href={`/owner/transaksi?outletId=${outlet.id}`} className="text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
              Lihat semua →
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
            {latestTx.length === 0 ? (
              <li className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">Belum ada transaksi pada tanggal ini.</li>
            ) : (
              latestTx.slice(0, 8).map((tx) => (
                <li key={tx.id}>
                  <button type="button" onClick={() => openReceipt(tx)} className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {timeLabelWib(tx.createdAt)} · {tx.userName} · <span className="font-mono">{tx.txNumber}</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(tx.totalAmount)}</p>
                      <p
                        className={`text-[11px] font-semibold ${
                          tx.status === "POSTED" ? "text-[#15803D] dark:text-emerald-400" : tx.status === "PENDING_VOID" ? "text-amber-700 dark:text-amber-400" : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {TX_STATUS_LABEL[tx.status]}
                      </p>
                    </div>
                  </button>
                </li>
              ))
            )}
          </ul>
          {activeExpenses.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
              <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Pengeluaran gerai</p>
              <ul className="mt-2 space-y-1.5">
                {activeExpenses.slice(0, 4).map((ex) => (
                  <li key={ex.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate text-slate-700 dark:text-slate-200">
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
    </div>
  );
}
