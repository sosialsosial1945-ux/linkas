"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Building2, CheckCircle2, Plus, Receipt, Wallet, X } from "lucide-react";
import { apiFetch, createIdempotencyKey } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LetterDrop } from "@/components/linkas/TextFx";
import { LinkasCalendarPopover } from "@/components/linkas/LinkasOwnerCharts";
import {
  EXPENSE_CATEGORY_OPTIONS,
  RECEIVABLE_STATUS_LABEL,
  RECEIVABLE_TYPE_LABEL,
  RECEIVABLE_TYPE_OPTIONS,
  expenseCategoryLabel,
  formatBusinessDate,
  formatRp,
  parseAmountInput,
} from "@/lib/linkas/format";
import { rangeDates, formatDateId } from "@/lib/linkas/owner-range";
import type { DashboardReportResponse, ExpenseDto, ListExpensesResponse, ListReceivablesResponse, PaymentMethod, ReceivableDto, ReceivableStatus, ReceivableType } from "@/types/api";

const inputClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white";
const RECEIVABLE_FILTERS: Array<"Semua" | ReceivableStatus> = ["Semua", "OPEN", "PARTIAL", "SETTLED", "WRITTEN_OFF"];

/** SCR-09 Pengeluaran & Piutang — port 1:1 prototype RapiUI (BR-05, BR-11, BR-17). */
export default function OwnerPengeluaranPage() {
  const { outlets, selectedDate, setSelectedDate, notify } = useOwnerContext();
  const [subTab, setSubTab] = useState<"pengeluaran" | "piutang">("pengeluaran");
  const { startDate, endDate } = useMemo(() => rangeDates(selectedDate, "bulan"), [selectedDate]);

  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [receivables, setReceivables] = useState<ReceivableDto[]>([]);
  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [scopeFilter, setScopeFilter] = useState<"Semua" | "Gerai" | "Pusat">("Semua");
  const [categoryFilter, setCategoryFilter] = useState<string>("Semua");
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expScope, setExpScope] = useState<"Gerai" | "Pusat">("Gerai");
  const [expOutletId, setExpOutletId] = useState<string>("");
  const [expCategory, setExpCategory] = useState<ExpenseDto["category"]>(EXPENSE_CATEGORY_OPTIONS[0]?.value ?? "LAINNYA");
  const [expAmount, setExpAmount] = useState("");
  const [expNote, setExpNote] = useState("");
  const [cancelExpTarget, setCancelExpTarget] = useState<ExpenseDto | null>(null);
  const [cancelExpReason, setCancelExpReason] = useState("Salah input nominal / duplikat");

  const [recStatusFilter, setRecStatusFilter] = useState<"Semua" | ReceivableStatus>("Semua");
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [recOutletId, setRecOutletId] = useState<string>("");
  const [recType, setRecType] = useState<ReceivableType>("SALAH_TF");
  const [recParty, setRecParty] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recNote, setRecNote] = useState("");
  const [payTarget, setPayTarget] = useState<ReceivableDto | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [writeOffTarget, setWriteOffTarget] = useState<ReceivableDto | null>(null);
  const [writeOffReason, setWriteOffReason] = useState("Piutang tidak tertagih, dicatat sebagai kerugian");

  useEffect(() => {
    if (!expOutletId && outlets[0]) setExpOutletId(outlets[0].id);
    if (!recOutletId && outlets[0]) setRecOutletId(outlets[0].id);
  }, [expOutletId, outlets, recOutletId]);

  const load = useCallback(async () => {
    const [exps, recs, rep] = await Promise.all([
      apiFetch<ListExpensesResponse>(`/api/v1/expenses?startDate=${startDate}&endDate=${endDate}`).catch(() => null),
      apiFetch<ListReceivablesResponse>("/api/v1/receivables").catch(() => null),
      apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${startDate}&endDate=${endDate}`).catch(() => null),
    ]);
    setExpenses(exps?.data ?? []);
    setReceivables(recs?.data ?? []);
    setReport(rep);
  }, [endDate, startDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : `${label} gagal.`, "error");
    } finally {
      setBusy(false);
    }
  };

  const activeExpenses = useMemo(() => expenses.filter((e) => e.status === "ACTIVE"), [expenses]);
  const outletCostTotal = report?.kpi.outletExpense ?? activeExpenses.filter((e) => e.outletId).reduce((s, e) => s + e.amount, 0);
  const centralCostTotal = report?.kpi.centralExpense ?? activeExpenses.filter((e) => !e.outletId).reduce((s, e) => s + e.amount, 0);
  const grossProfitTotal = report?.kpi.grossProfit ?? 0;
  const netProfitTotal = report?.kpi.netBusinessProfit ?? grossProfitTotal - outletCostTotal - centralCostTotal;

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        if (scopeFilter === "Gerai" && !e.outletId) return false;
        if (scopeFilter === "Pusat" && e.outletId) return false;
        if (categoryFilter !== "Semua" && e.category !== categoryFilter) return false;
        return true;
      }),
    [categoryFilter, expenses, scopeFilter]
  );

  const openReceivables = receivables.filter((r) => r.status === "OPEN" || r.status === "PARTIAL");
  const activeReceivableTotal = openReceivables.reduce((s, r) => s + Math.max(0, r.remainingAmount), 0);
  const filteredReceivables = recStatusFilter === "Semua" ? receivables : receivables.filter((r) => r.status === recStatusFilter);

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseAmountInput(expAmount);
    if (numeric < 1_000 || !expNote.trim()) {
      notify("Isi nominal minimal Rp1.000 dan keterangan pengeluaran.", "error");
      return;
    }
    void run("Tambah pengeluaran", async () => {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        idempotencyKey: createIdempotencyKey(),
        body: { outletId: expScope === "Gerai" ? expOutletId : undefined, category: expCategory, amount: numeric, note: expNote.trim() },
      });
      notify(`Pengeluaran ${expenseCategoryLabel(expCategory)} (${formatRp(numeric)}) tersimpan.`);
      setExpAmount("");
      setExpNote("");
      setExpModalOpen(false);
    });
  };

  const handleCancelExpense = () => {
    if (!cancelExpTarget) return;
    const target = cancelExpTarget;
    void run("Batalkan pengeluaran", async () => {
      await apiFetch(`/api/v1/expenses/${target.id}/void`, { method: "POST", body: { reason: cancelExpReason.trim() || "Dibatalkan Owner" } });
      notify("Catatan pengeluaran berhasil dibatalkan.", "info");
      setCancelExpTarget(null);
    });
  };

  const handleCreateReceivable = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseAmountInput(recAmount);
    if (numeric < 5_000 || !recParty.trim() || recNote.trim().length < 5) {
      notify("Lengkapi nama pihak, nominal minimal Rp5.000, dan catatan.", "error");
      return;
    }
    void run("Catat piutang", async () => {
      await apiFetch("/api/v1/receivables", {
        method: "POST",
        body: { outletId: recOutletId, type: recType, partyName: recParty.trim(), amount: numeric, note: recNote.trim() },
      });
      notify(`Piutang ${recParty.trim()} (${formatRp(numeric)}) tercatat.`);
      setRecParty("");
      setRecAmount("");
      setRecNote("");
      setRecModalOpen(false);
    });
  };

  const handlePay = () => {
    if (!payTarget) return;
    const num = parseAmountInput(payAmount);
    if (num < 1_000) {
      notify("Nominal pelunasan minimal Rp1.000.", "error");
      return;
    }
    const target = payTarget;
    void run("Catat pelunasan", async () => {
      await apiFetch(`/api/v1/receivables/${target.id}/payments`, { method: "POST", body: { amount: num, paymentMethod: payMethod } });
      notify(`Pelunasan ${formatRp(num)} melalui ${payMethod === "CASH" ? "tunai" : "transfer"} berhasil dicatat.`);
      setPayTarget(null);
    });
  };

  const handleWriteOff = () => {
    if (!writeOffTarget) return;
    const target = writeOffTarget;
    void run("Jadikan kerugian", async () => {
      await apiFetch(`/api/v1/receivables/${target.id}/write-off`, { method: "POST", body: { reason: writeOffReason.trim() } });
      notify("Piutang dipindahkan ke status Kerugian dan dicatat sebagai pengeluaran.", "info");
      setWriteOffTarget(null);
    });
  };

  const tabClass = (active: boolean) =>
    `cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
      active ? "bg-white text-slate-900 shadow-2xs dark:bg-[#111827] dark:text-white" : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
    }`;
  const statusTone = (s: ReceivableStatus) =>
    s === "SETTLED" ? "text-[#15803D] dark:text-emerald-400" : s === "WRITTEN_OFF" ? "text-rose-600 dark:text-rose-400" : "text-amber-700 dark:text-amber-400";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"><LetterDrop text="Pengeluaran & Piutang" /></h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pantau biaya operasional gerai maupun pusat serta kelola pelunasan piutang pelanggan. Rentang 30 hari sampai {formatDateId(selectedDate)}.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <LinkasCalendarPopover selectedDate={selectedDate} onSelectDate={setSelectedDate} />
          <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
            <button type="button" onClick={() => setSubTab("pengeluaran")} className={tabClass(subTab === "pengeluaran")}>
              Pengeluaran & Keuntungan
            </button>
            <button type="button" onClick={() => setSubTab("piutang")} className={tabClass(subTab === "piutang")}>
              Piutang ({openReceivables.length})
            </button>
          </div>
        </div>
      </div>

      {subTab === "pengeluaran" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Keuntungan Kotor (Semua Gerai)</p>
              <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(grossProfitTotal)}</p>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">Akumulasi tarif transaksi aktif</p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Biaya Gerai</p>
              <p className="mt-2 font-mono text-xl font-bold text-amber-700 tabular-nums dark:text-amber-400">-{formatRp(outletCostTotal)}</p>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{activeExpenses.filter((e) => e.outletId).length} pos aktif operasional gerai</p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Biaya Pusat</p>
              <p className="mt-2 font-mono text-xl font-bold text-rose-600 tabular-nums dark:text-rose-400">-{formatRp(centralCostTotal)}</p>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{activeExpenses.filter((e) => !e.outletId).length} pos operasional umum/pusat</p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-white p-5 dark:border-emerald-400/25 dark:bg-[#111827]">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Keuntungan Bersih</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#15803D] tabular-nums dark:text-emerald-400">{formatRp(netProfitTotal)}</p>
              <p className="mt-1.5 text-[11px] text-[#15803D] dark:text-emerald-400">Setelah seluruh pengeluaran aktif</p>
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
                  {(["Semua", "Gerai", "Pusat"] as const).map((sc) => (
                    <button key={sc} type="button" onClick={() => setScopeFilter(sc)} className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${scopeFilter === sc ? "bg-white text-slate-900 shadow-2xs dark:bg-[#111827] dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
                      {sc}
                    </button>
                  ))}
                </div>
                <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter kategori pengeluaran" className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white">
                  <option value="Semua">Semua Kategori</option>
                  {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" onClick={() => setExpModalOpen(true)} className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#00529C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#003E78] dark:bg-[#0066C0] dark:hover:bg-[#1679D4]">
                <Plus className="h-4 w-4" />
                <span>Tambah Pengeluaran</span>
              </button>
            </div>

            {/* HP: kartu pengeluaran */}
            <ul className="-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80">
              {filteredExpenses.length === 0 ? (
                <li className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">Tidak ada catatan pengeluaran untuk filter ini.</li>
              ) : (
                filteredExpenses.map((ex) => (
                  <li key={ex.id} className={`space-y-1 px-5 py-3 ${ex.status === "VOIDED" ? "opacity-60" : ""}`}>
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">
                        {expenseCategoryLabel(ex.category)} · {ex.note}
                      </p>
                      <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-rose-600 tabular-nums dark:text-rose-400">-{formatRp(ex.amount)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                        {ex.outletName ?? "Pusat (Umum)"} · {formatBusinessDate(ex.businessDate)} · {ex.createdByName}
                      </p>
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${ex.status === "ACTIVE" ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"}`}>
                        {ex.status === "ACTIVE" ? "Aktif" : "Dibatalkan"}
                      </span>
                    </div>
                    {ex.voidReason && <p className="text-xs text-rose-600 dark:text-rose-400">Alasan batal: {ex.voidReason}</p>}
                    {ex.status === "ACTIVE" && (
                      <button type="button" onClick={() => { setCancelExpTarget(ex); setCancelExpReason("Salah input nominal / duplikat"); }} className="-ml-1 inline-flex h-11 cursor-pointer items-center px-1 text-sm font-semibold text-rose-600 dark:text-rose-400">
                        Batalkan
                      </button>
                    )}
                  </li>
                ))
              )}
            </ul>
            <div className="-mx-5 overflow-x-auto px-5 max-md:hidden">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th className="py-3 pr-4">Cakupan & Gerai</th>
                    <th className="px-4 py-3">Kategori & Keterangan</th>
                    <th className="px-4 py-3">Dicatat Oleh</th>
                    <th className="px-4 py-3 text-right">Nominal</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="py-3 pl-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm dark:divide-slate-800/80">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        Tidak ada catatan pengeluaran untuk filter ini.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((ex) => (
                      <tr key={ex.id} className={ex.status === "VOIDED" ? "opacity-60" : ""}>
                        <td className="py-3.5 pr-4 align-top">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#00529C] dark:bg-slate-800/80 dark:text-[#60B2FF]">
                              {ex.outletId ? <Receipt className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
                            </span>
                            <div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-white">{ex.outletName ?? "Pengeluaran Pusat (Umum)"}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ex.outletId ? "Gerai" : "Pusat"} · {formatBusinessDate(ex.businessDate)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{expenseCategoryLabel(ex.category)}</p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{ex.note}</p>
                          {ex.voidReason && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">Alasan batal: {ex.voidReason}</p>}
                        </td>
                        <td className="px-4 py-3.5 align-top font-mono text-xs text-slate-600 dark:text-slate-300">{ex.createdByName}</td>
                        <td className="px-4 py-3.5 text-right align-top font-mono text-sm font-bold text-rose-600 tabular-nums dark:text-rose-400">-{formatRp(ex.amount)}</td>
                        <td className="px-4 py-3.5 align-top">
                          <span className={`text-xs font-semibold ${ex.status === "ACTIVE" ? "text-[#15803D] dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>{ex.status === "ACTIVE" ? "Aktif" : "Dibatalkan"}</span>
                        </td>
                        <td className="py-3.5 pl-4 text-right align-top">
                          {ex.status === "ACTIVE" ? (
                            <button type="button" onClick={() => { setCancelExpTarget(ex); setCancelExpReason("Salah input nominal / duplikat"); }} className="cursor-pointer text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400">
                              Batalkan
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === "piutang" && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
                <Wallet className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Piutang Aktif (Belum Kembali)</p>
                <p className="mt-0.5 font-display text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-400">{formatRp(activeReceivableTotal)}</p>
              </div>
            </div>
            <button type="button" onClick={() => setRecModalOpen(true)} className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#00529C] px-4 text-xs font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0] dark:hover:bg-[#1679D4]">
              <Plus className="h-4 w-4" />
              <span>Catat Piutang</span>
            </button>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {RECEIVABLE_FILTERS.map((st) => (
                <button key={st} type="button" onClick={() => setRecStatusFilter(st)} className={`cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${recStatusFilter === st ? "border-transparent bg-[#00529C] text-white dark:bg-[#0066C0]" : "border-slate-200/80 bg-white text-slate-600 hover:border-[#0066C0] dark:border-slate-700 dark:bg-[#111827] dark:text-slate-300"}`}>
                  {st === "Semua" ? "Semua" : RECEIVABLE_STATUS_LABEL[st]}
                </button>
              ))}
            </div>

            {filteredReceivables.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-400">
                Tidak ada data piutang pada status {recStatusFilter === "Semua" ? "mana pun" : RECEIVABLE_STATUS_LABEL[recStatusFilter]}.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {filteredReceivables.map((rec) => {
                  const remaining = Math.max(0, rec.remainingAmount);
                  const pct = Math.min(100, Math.round((rec.paidAmount / Math.max(1, rec.amount)) * 100));
                  const isOpen = remaining > 0 && rec.status !== "WRITTEN_OFF";
                  return (
                    <article key={rec.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-display text-base font-bold text-slate-900 dark:text-white">{rec.partyName}</p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {rec.outletName} · {RECEIVABLE_TYPE_LABEL[rec.type]} · {formatBusinessDate(rec.businessDate)}
                            </p>
                          </div>
                          <span className={`shrink-0 text-xs font-semibold ${statusTone(rec.status)}`}>{RECEIVABLE_STATUS_LABEL[rec.status]}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{rec.note}</p>
                        <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/80">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-500 dark:text-slate-400">Sisa belum kembali</span>
                            <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(remaining)}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-[#E3DDD1] dark:bg-white/10">
                            <div style={{ width: `${pct}%` }} className={`h-full rounded-full ${rec.status === "WRITTEN_OFF" ? "bg-rose-500" : "bg-[#15803D] dark:bg-emerald-400"}`} />
                          </div>
                          <div className="flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Dibayar: {formatRp(rec.paidAmount)}</span>
                            <span>Total: {formatRp(rec.amount)}</span>
                          </div>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="flex items-center gap-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <button type="button" onClick={() => { setPayTarget(rec); setPayAmount(String(remaining)); setPayMethod("CASH"); }} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#15803D] text-xs font-semibold text-white hover:bg-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Catat Pelunasan</span>
                          </button>
                          <button type="button" onClick={() => setWriteOffTarget(rec)} className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-rose-200 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-950/30">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Jadikan Kerugian</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {expModalOpen && (
        <div role="dialog" aria-modal="true" onClick={() => setExpModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <form onSubmit={handleCreateExpense} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tambah Pengeluaran</h2>
              <button type="button" onClick={() => setExpModalOpen(false)} aria-label="Tutup modal pengeluaran" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl max-md:h-11 max-md:w-11 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(["Gerai", "Pusat"] as const).map((sc) => (
                <button key={sc} type="button" onClick={() => setExpScope(sc)} className={`h-10 cursor-pointer rounded-xl border text-xs font-semibold transition-colors ${expScope === sc ? "border-[#0066C0] bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]" : "border-slate-200/80 text-slate-600 dark:border-slate-700 dark:text-slate-400"}`}>
                  Biaya {sc}
                </button>
              ))}
            </div>
            {expScope === "Gerai" && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Pilih Gerai</label>
                <select value={expOutletId} onChange={(e) => setExpOutletId(e.target.value)} className={inputClass}>
                  {outlets.filter((o) => o.isActive).map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Kategori</label>
              <select value={expCategory} onChange={(e) => setExpCategory(e.target.value as ExpenseDto["category"])} className={inputClass}>
                {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nominal (Rp)</label>
              <input type="text" inputMode="numeric" value={expAmount} onChange={(e) => setExpAmount(e.target.value.replace(/\D/g, ""))} placeholder="Mis. 125000" className={`${inputClass} font-mono tabular-nums`} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Keterangan</label>
              <input type="text" value={expNote} maxLength={200} onChange={(e) => setExpNote(e.target.value)} placeholder="Mis. Beli kertas thermal atau dropping kas" className={inputClass} />
            </div>
            <button type="submit" disabled={busy} className="h-11 w-full max-md:sticky max-md:bottom-0 max-md:z-10 cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]">{busy ? "Menyimpan…" : "Simpan Pengeluaran"}</button>
          </form>
        </div>
      )}

      {cancelExpTarget && (
        <div role="dialog" aria-modal="true" onClick={() => setCancelExpTarget(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[400px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Batalkan pengeluaran ini?</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {expenseCategoryLabel(cancelExpTarget.category)} ({formatRp(cancelExpTarget.amount)}) akan ditandai dibatalkan dan tidak mengurangi keuntungan bersih.
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Alasan pembatalan</label>
              <input type="text" value={cancelExpReason} maxLength={300} onChange={(e) => setCancelExpReason(e.target.value)} className={inputClass} />
            </div>
            <div className="flex gap-2.5 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 dark:max-md:bg-[#111827]">
              <button type="button" onClick={() => setCancelExpTarget(null)} className="h-10 flex-1 cursor-pointer rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">Batal</button>
              <button type="button" disabled={busy} onClick={handleCancelExpense} className="h-10 flex-1 cursor-pointer rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60">Konfirmasi Batal</button>
            </div>
          </div>
        </div>
      )}

      {recModalOpen && (
        <div role="dialog" aria-modal="true" onClick={() => setRecModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <form onSubmit={handleCreateReceivable} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Catat Piutang Baru</h2>
              <button type="button" onClick={() => setRecModalOpen(false)} aria-label="Tutup modal piutang" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl max-md:h-11 max-md:w-11 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Gerai Terkait</label>
              <select value={recOutletId} onChange={(e) => setRecOutletId(e.target.value)} className={inputClass}>
                {outlets.filter((o) => o.isActive).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {RECEIVABLE_TYPE_OPTIONS.map((tp) => (
                <button key={tp} type="button" onClick={() => setRecType(tp)} className={`h-10 cursor-pointer rounded-xl border text-xs font-semibold transition-colors ${recType === tp ? "border-[#0066C0] bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]" : "border-slate-200/80 text-slate-600 dark:border-slate-700 dark:text-slate-400"}`}>
                  {RECEIVABLE_TYPE_LABEL[tp]}
                </button>
              ))}
            </div>
            <input type="text" value={recParty} maxLength={100} onChange={(e) => setRecParty(e.target.value)} placeholder="Nama pelanggan / pihak terkait" className={inputClass} />
            <input type="text" inputMode="numeric" value={recAmount} onChange={(e) => setRecAmount(e.target.value.replace(/\D/g, ""))} placeholder="Nominal belum kembali (Rp)" className={`${inputClass} font-mono tabular-nums`} />
            <input type="text" value={recNote} maxLength={300} onChange={(e) => setRecNote(e.target.value)} placeholder="Catatan kronologi singkat (min. 5 karakter)" className={inputClass} />
            <button type="submit" disabled={busy} className="h-11 w-full max-md:sticky max-md:bottom-0 max-md:z-10 cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]">{busy ? "Menyimpan…" : "Simpan Piutang"}</button>
          </form>
        </div>
      )}

      {payTarget && (
        <div role="dialog" aria-modal="true" onClick={() => setPayTarget(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[400px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Catat Pelunasan Piutang</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {payTarget.partyName} · Sisa <strong className="font-mono text-slate-900 dark:text-white">{formatRp(Math.max(0, payTarget.remainingAmount))}</strong>
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nominal Dibayar (Rp)</label>
              <input type="text" inputMode="numeric" value={payAmount} onChange={(e) => setPayAmount(e.target.value.replace(/\D/g, ""))} className={`${inputClass} font-mono font-bold tabular-nums`} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Masuk Ke</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className={inputClass}>
                <option value="CASH">Tunai (masuk laci gerai)</option>
                <option value="TRANSFER">Transfer rekening agen</option>
                <option value="QRIS">QRIS</option>
              </select>
            </div>
            <div className="flex gap-2.5 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 dark:max-md:bg-[#111827]">
              <button type="button" onClick={() => setPayTarget(null)} className="h-10 flex-1 cursor-pointer rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">Batal</button>
              <button type="button" disabled={busy} onClick={handlePay} className="h-10 flex-1 cursor-pointer rounded-xl bg-[#15803D] text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">Simpan Pelunasan</button>
            </div>
          </div>
        </div>
      )}

      {writeOffTarget && (
        <div role="dialog" aria-modal="true" onClick={() => setWriteOffTarget(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[400px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Jadikan kerugian?</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sisa {formatRp(Math.max(0, writeOffTarget.remainingAmount))} dari {writeOffTarget.partyName} akan dicatat sebagai kerugian (pengeluaran) agar keuntungan bersih tetap akurat. Tindakan ini permanen.
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Alasan</label>
              <input type="text" value={writeOffReason} maxLength={300} onChange={(e) => setWriteOffReason(e.target.value)} className={inputClass} />
            </div>
            <div className="flex gap-2.5 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 dark:max-md:bg-[#111827]">
              <button type="button" onClick={() => setWriteOffTarget(null)} className="h-10 flex-1 cursor-pointer rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">Batal</button>
              <button type="button" disabled={busy} onClick={handleWriteOff} className="h-10 flex-1 cursor-pointer rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60">Jadikan Kerugian</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
