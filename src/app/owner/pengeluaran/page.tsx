"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileWarning,
  Plus,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { OwnerShell } from "@/components/layout/OwnerShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, downloadCsvExport, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import type {
  DashboardReportResponse,
  ExpenseDto,
  ListExpensesResponse,
  ListReceivablesResponse,
  OutletDto,
  ReceivableDto,
  ReceivableStatus,
  ReceivableType,
} from "@/types/api";

type TabKey = "pengeluaran" | "piutang";

const EXPENSE_CATEGORIES = [
  { value: "KERTAS_STRUK", label: "Kertas struk & ATK" },
  { value: "LISTRIK_AIR", label: "Listrik & air" },
  { value: "INTERNET", label: "Internet / kuota EDC" },
  { value: "GAJI", label: "Gaji pegawai" },
  { value: "SEWA", label: "Sewa kios / tempat" },
  { value: "KONSUMSI", label: "Konsumsi kios" },
  { value: "TRANSPORT", label: "Transport" },
  { value: "LAINNYA", label: "Lainnya" },
] as const;

const RECEIVABLE_TYPES: { value: ReceivableType; label: string; hint: string }[] = [
  { value: "KASBON", label: "Kasbon", hint: "Pelanggan bayar menyusul" },
  { value: "SALAH_TF", label: "Salah TF", hint: "Salah kirim rekening" },
  { value: "DANA_TALANGAN", label: "Dana Talangan", hint: "Talangan sementara" },
];

function wibYmdOffset(daysBack: number): string {
  const nowWib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  nowWib.setDate(nowWib.getDate() - daysBack);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${nowWib.getFullYear()}-${pad(nowWib.getMonth() + 1)}-${pad(nowWib.getDate())}`;
}

function parseDigits(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Math.min(500_000_000, Number.parseInt(digits, 10)) : 0;
}

function formatInputDigits(n: number): string {
  return n ? n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function categoryLabel(code: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.value === code)?.label ?? code.replace("_", " ");
}

function receivableBadge(status: ReceivableStatus) {
  if (status === "SETTLED") return <StatusBadge tone="success" label="Lunas" />;
  if (status === "PARTIAL") return <StatusBadge tone="warning" label="Sebagian" />;
  if (status === "WRITTEN_OFF") return <StatusBadge tone="danger" label="Kerugian" />;
  return <StatusBadge tone="warning" label="Belum Lunas" />;
}

function OwnerPengeluaranInner() {
  const searchParams = useSearchParams();
  const initialTab: TabKey = searchParams.get("tab") === "piutang" ? "piutang" : "pengeluaran";

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [outlets, setOutlets] = useState<OutletDto[]>([]);

  // Filter Pengeluaran & P&L
  const [startDate, setStartDate] = useState(() => wibYmdOffset(29));
  const [endDate, setEndDate] = useState(() => wibYmdOffset(0));
  const [scopeFilter, setScopeFilter] = useState<string>("ALL"); // "ALL" | "CENTRAL" | outletId
  const [catFilter, setCatFilter] = useState<string>("");

  // Filter Piutang (BR-17)
  const [recOutletFilter, setRecOutletFilter] = useState<string>("");
  const [recStatusFilter, setRecStatusFilter] = useState<string>("");

  const [dashboard, setDashboard] = useState<DashboardReportResponse | null>(null);
  const [expenses, setExpenses] = useState<ListExpensesResponse | null>(null);
  const [receivables, setReceivables] = useState<ListReceivablesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Form Tambah Pengeluaran (Gerai / Pusat)
  const [expOutletId, setExpOutletId] = useState<string>("CENTRAL");
  const [expCategory, setExpCategory] = useState<string>("GAJI");
  const [expAmount, setExpAmount] = useState<number>(0);
  const [expNote, setExpNote] = useState("");
  const [expDate, setExpDate] = useState(() => wibYmdOffset(0));
  const [expBusy, setExpBusy] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);

  // Form Tambah Uang Belum Kembali
  const [recOutletId, setRecOutletId] = useState<string>("");
  const [recType, setRecType] = useState<ReceivableType>("KASBON");
  const [recParty, setRecParty] = useState("");
  const [recAmount, setRecAmount] = useState<number>(0);
  const [recNote, setRecNote] = useState("");
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  // Modal Batalkan Pengeluaran (BR-11)
  const [voidExpTarget, setVoidExpTarget] = useState<ExpenseDto | null>(null);
  const [voidExpReason, setVoidExpReason] = useState("");
  const [voidExpBusy, setVoidExpBusy] = useState(false);
  const [voidExpError, setVoidExpError] = useState<string | null>(null);
  const voidExpDialogRef = useRef<HTMLDialogElement>(null);

  // Modal Pelunasan Piutang
  const [payTarget, setPayTarget] = useState<ReceivableDto | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<"CASH" | "TRANSFER" | "QRIS">("CASH");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const payDialogRef = useRef<HTMLDialogElement>(null);

  // Modal Jadikan Kerugian (Write-Off Owner Only)
  const [writeOffTarget, setWriteOffTarget] = useState<ReceivableDto | null>(null);
  const [writeOffReason, setWriteOffReason] = useState("");
  const [writeOffBusy, setWriteOffBusy] = useState(false);
  const [writeOffError, setWriteOffError] = useState<string | null>(null);
  const writeOffDialogRef = useRef<HTMLDialogElement>(null);

  const tabExpId = useId();
  const tabRecId = useId();
  const panelExpId = useId();
  const panelRecId = useId();
  const expTableId = useId();
  const voidExpTitleId = useId();
  const payTitleId = useId();
  const writeOffTitleId = useId();

  useEffect(() => {
    apiFetch<OutletDto[]>("/api/v1/outlets")
      .then((list) => {
        setOutlets(list);
        const firstActive = list.find((o) => o.isActive);
        if (firstActive) setRecOutletId((curr) => curr || firstActive.id);
      })
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    if (endDate < startDate) {
      setToast({
        id: Date.now(),
        tone: "error",
        message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.",
      });
      return;
    }

    setLoading(true);
    try {
      const expParams = new URLSearchParams({ startDate, endDate });
      if (scopeFilter === "CENTRAL") expParams.set("scope", "CENTRAL");
      else if (scopeFilter !== "ALL") expParams.set("outletId", scopeFilter);
      if (catFilter) expParams.set("category", catFilter);

      const dashParams = new URLSearchParams({
        startDate,
        endDate,
        bypassCache: "true",
      });
      if (scopeFilter !== "ALL" && scopeFilter !== "CENTRAL") {
        dashParams.set("outletId", scopeFilter);
      }

      const recParams = new URLSearchParams();
      if (recOutletFilter) recParams.set("outletId", recOutletFilter);
      if (recStatusFilter) recParams.set("status", recStatusFilter);

      const [expRes, dashRes, recRes] = await Promise.all([
        apiFetch<ListExpensesResponse>(`/api/v1/expenses?${expParams.toString()}`),
        apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?${dashParams.toString()}`),
        apiFetch<ListReceivablesResponse>(`/api/v1/receivables?${recParams.toString()}`),
      ]);

      setExpenses(expRes);
      setDashboard(dashRes);
      setReceivables(recRes);
    } catch (err) {
      setToast({
        id: Date.now(),
        tone: "error",
        message:
          err instanceof LinkKasApiError
            ? err.message
            : "Gagal memuat data pengeluaran dan P&L. Coba lagi nanti, ya.",
      });
    } finally {
      setLoading(false);
    }
  }, [catFilter, endDate, recOutletFilter, recStatusFilter, scopeFilter, startDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Sinkronisasi native <dialog>
  useEffect(() => {
    const d = voidExpDialogRef.current;
    if (!d) return;
    if (voidExpTarget && !d.open) d.showModal();
    else if (!voidExpTarget && d.open) d.close();
  }, [voidExpTarget]);

  useEffect(() => {
    const d = payDialogRef.current;
    if (!d) return;
    if (payTarget && !d.open) d.showModal();
    else if (!payTarget && d.open) d.close();
  }, [payTarget]);

  useEffect(() => {
    const d = writeOffDialogRef.current;
    if (!d) return;
    if (writeOffTarget && !d.open) d.showModal();
    else if (!writeOffTarget && d.open) d.close();
  }, [writeOffTarget]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    if (expAmount < 500) {
      setExpError("Nominal pengeluaran minimal Rp500.");
      return;
    }
    if (expNote.trim().length < 2) {
      setExpError("Keterangan pengeluaran wajib diisi.");
      return;
    }
    setExpBusy(true);
    try {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        body: {
          outletId: expOutletId === "CENTRAL" ? null : expOutletId,
          category: expCategory,
          amount: expAmount,
          note: expNote.trim(),
          businessDate: expDate,
        },
      });
      setExpAmount(0);
      setExpNote("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Pengeluaran sebesar ${formatRupiah(expAmount)} berhasil dicatat.`,
      });
      await loadData();
    } catch (err) {
      setExpError(err instanceof LinkKasApiError ? err.message : "Gagal mencatat pengeluaran.");
    } finally {
      setExpBusy(false);
    }
  };

  const handleVoidExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidExpTarget) return;
    if (voidExpReason.trim().length < 5) {
      setVoidExpError("Alasan pembatalan wajib diisi minimal 5 karakter.");
      return;
    }
    setVoidExpBusy(true);
    setVoidExpError(null);
    try {
      await apiFetch(`/api/v1/expenses/${voidExpTarget.id}/void`, {
        method: "POST",
        body: { reason: voidExpReason.trim() },
      });
      if (voidExpDialogRef.current) voidExpDialogRef.current.returnValue = "";
      setVoidExpTarget(null);
      setVoidExpReason("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: "Pengeluaran dibatalkan dan otomatis dikeluarkan dari perhitungan P&L.",
      });
      await loadData();
    } catch (err) {
      setVoidExpError(
        err instanceof LinkKasApiError ? err.message : "Gagal membatalkan pengeluaran."
      );
    } finally {
      setVoidExpBusy(false);
    }
  };

  const handleCreateReceivable = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError(null);
    if (!recOutletId) {
      setRecError("Pilih gerai untuk catatan uang belum kembali.");
      return;
    }
    if (recParty.trim().length < 2) {
      setRecError("Nama pelanggan atau pihak terkait wajib diisi.");
      return;
    }
    if (recAmount < 1_000) {
      setRecError("Nominal minimal Rp1.000 dan tidak boleh kosong.");
      return;
    }
    if (recNote.trim().length < 5) {
      setRecError("Catatan wajib diisi minimal 5 karakter.");
      return;
    }

    setRecBusy(true);
    try {
      await apiFetch("/api/v1/receivables", {
        method: "POST",
        body: {
          outletId: recOutletId,
          type: recType,
          partyName: recParty.trim(),
          amount: recAmount,
          note: recNote.trim(),
        },
      });
      setRecParty("");
      setRecAmount(0);
      setRecNote("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: "Catatan uang belum kembali berhasil disimpan.",
      });
      await loadData();
    } catch (err) {
      setRecError(err instanceof LinkKasApiError ? err.message : "Gagal menyimpan catatan.");
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    if (payAmount < 1_000 || payAmount > payTarget.remainingAmount) {
      setPayError(`Nominal harus antara Rp1.000 – ${formatRupiah(payTarget.remainingAmount)}.`);
      return;
    }
    setPayBusy(true);
    setPayError(null);
    try {
      await apiFetch(`/api/v1/receivables/${payTarget.id}/payments`, {
        method: "POST",
        body: {
          amount: payAmount,
          paymentMethod: payMethod,
          note: payNote.trim() || undefined,
        },
      });
      if (payDialogRef.current) payDialogRef.current.returnValue = "";
      setPayTarget(null);
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Pelunasan sebesar ${formatRupiah(payAmount)} berhasil dicatat.`,
      });
      await loadData();
    } catch (err) {
      setPayError(err instanceof LinkKasApiError ? err.message : "Gagal mencatat pelunasan.");
    } finally {
      setPayBusy(false);
    }
  };

  const handleWriteOff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writeOffTarget) return;
    if (writeOffReason.trim().length < 5) {
      setWriteOffError("Alasan penghapusan wajib diisi minimal 5 karakter.");
      return;
    }
    setWriteOffBusy(true);
    setWriteOffError(null);
    try {
      await apiFetch(`/api/v1/receivables/${writeOffTarget.id}/write-off`, {
        method: "POST",
        body: { reason: writeOffReason.trim() },
      });
      if (writeOffDialogRef.current) writeOffDialogRef.current.returnValue = "";
      setWriteOffTarget(null);
      setWriteOffReason("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: "Sisa catatan dijadikan kerugian dan otomatis masuk ke pengeluaran aktif gerai.",
      });
      await loadData();
    } catch (err) {
      setWriteOffError(
        err instanceof LinkKasApiError ? err.message : "Gagal memproses status kerugian."
      );
    } finally {
      setWriteOffBusy(false);
    }
  };

  const handleExportPnl = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams({ type: "pnl", startDate, endDate });
      if (scopeFilter !== "ALL" && scopeFilter !== "CENTRAL") {
        params.set("outletId", scopeFilter);
      }
      const filename = await downloadCsvExport(
        `/api/v1/exports/report?${params.toString()}`,
        `linkas-pnl-${startDate}-${endDate}.csv`
      );
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Laporan P&L berhasil diunduh (${filename}).`,
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        tone: "error",
        message:
          err instanceof LinkKasApiError
            ? err.message
            : "Gagal mengunduh laporan P&L. Coba lagi nanti, ya.",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setTab((prev) => (prev === "pengeluaran" ? "piutang" : "pengeluaran"));
    }
  };

  const openRecCount =
    (receivables?.summary.openCount ?? 0) + (receivables?.summary.partialCount ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            Biaya operasional, laporan laba bersih & piutang
          </p>
          <h1 className="mt-0.5 text-2xl font-bold leading-tight">
            Pengeluaran, P&amp;L &amp; uang belum kembali
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            aria-label="Muat ulang data"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {tab === "pengeluaran" && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportPnl}
              className="lk-btn-primary min-h-[44px] px-4 text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{exporting ? "Menyiapkan CSV…" : "Unduh P&L CSV"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Row Accessible Tabs (modern-web-guidance: tabs) */}
      <div role="tablist" aria-label="Menu pengeluaran dan piutang" className="lk-tablist">
        <button
          id={tabExpId}
          role="tab"
          type="button"
          aria-selected={tab === "pengeluaran"}
          aria-controls={panelExpId}
          tabIndex={tab === "pengeluaran" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setTab("pengeluaran")}
          className="lk-tab"
        >
          Pengeluaran &amp; Laba Bersih
        </button>
        <button
          id={tabRecId}
          role="tab"
          type="button"
          aria-selected={tab === "piutang"}
          aria-controls={panelRecId}
          tabIndex={tab === "piutang" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setTab("piutang")}
          className="lk-tab inline-flex items-center gap-2"
        >
          <span>Uang Belum Kembali</span>
          {openRecCount > 0 && (
            <span
              className="tabular-rupiah rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
              style={{ backgroundColor: "var(--accent-warm)" }}
            >
              {openRecCount}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: PENGELUARAN & P&L */}
      {tab === "pengeluaran" && (
        <div id={panelExpId} role="tabpanel" aria-labelledby={tabExpId} className="space-y-5">
          {/* Ringkasan P&L */}
          {dashboard && (
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div
                className="rounded-2xl border p-4"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Keuntungan kotor
                </p>
                <p className="tabular-rupiah mt-1 text-base font-bold">
                  {formatRupiah(dashboard.kpi.grossProfit)}
                </p>
              </div>
              <div
                className="rounded-2xl border p-4"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Pengeluaran gerai
                </p>
                <p className="tabular-rupiah mt-1 text-base font-bold">
                  {formatRupiah(dashboard.kpi.outletExpense)}
                </p>
              </div>
              <div
                className="rounded-2xl border p-4"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Pengeluaran pusat
                </p>
                <p className="tabular-rupiah mt-1 text-base font-bold">
                  {formatRupiah(dashboard.kpi.centralExpense)}
                </p>
              </div>
              <div
                className="rounded-2xl border p-4"
                style={{
                  backgroundColor: "var(--accent-primary-soft)",
                  borderColor: "color-mix(in srgb, var(--accent-primary) 25%, transparent)",
                }}
              >
                <p className="text-[11px] font-semibold" style={{ color: "var(--accent-primary)" }}>
                  Keuntungan bersih usaha
                </p>
                <p className="tabular-rupiah mt-1 text-base font-bold" style={{ color: "var(--accent-primary)" }}>
                  {formatRupiah(dashboard.kpi.netBusinessProfit)}
                </p>
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Form Catat Pengeluaran Owner (Gerai / Pusat) */}
            <section
              className="rounded-3xl border p-5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">Catat pengeluaran baru</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Owner dapat mencatat biaya untuk gerai tertentu atau pengeluaran pusat.
              </p>

              {expError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--status-danger-soft)",
                    color: "var(--status-danger)",
                  }}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{expError}</span>
                </div>
              )}

              <form onSubmit={handleCreateExpense} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="owner-exp-outlet" className="mb-1 block text-xs font-semibold">
                    Beban biaya untuk
                  </label>
                  <select
                    id="owner-exp-outlet"
                    value={expOutletId}
                    onChange={(e) => setExpOutletId(e.target.value)}
                    className="lk-input min-h-[44px] py-2 text-sm"
                  >
                    <option value="CENTRAL">Pengeluaran Pusat (Umum)</option>
                    {outlets
                      .filter((o) => o.isActive)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.code} · {o.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="owner-exp-cat" className="mb-1 block text-xs font-semibold">
                    Kategori
                  </label>
                  <select
                    id="owner-exp-cat"
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="lk-input min-h-[44px] py-2 text-sm"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="owner-exp-amount" className="mb-1 block text-xs font-semibold">
                    Nominal (Rp)
                  </label>
                  <input
                    id="owner-exp-amount"
                    type="text"
                    inputMode="numeric"
                    required
                    value={formatInputDigits(expAmount)}
                    onChange={(e) => setExpAmount(parseDigits(e.target.value))}
                    placeholder="Contoh: 1.500.000"
                    className="lk-input tabular-rupiah min-h-[44px] py-2"
                  />
                </div>

                <div>
                  <label htmlFor="owner-exp-date" className="mb-1 block text-xs font-semibold">
                    Tanggal bisnis
                  </label>
                  <input
                    id="owner-exp-date"
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="lk-input min-h-[44px] py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="owner-exp-note" className="mb-1 block text-xs font-semibold">
                    Keterangan
                  </label>
                  <input
                    id="owner-exp-note"
                    type="text"
                    required
                    maxLength={200}
                    value={expNote}
                    onChange={(e) => setExpNote(e.target.value)}
                    placeholder="Contoh: Sewa bulanan kios Gerai 2"
                    className="lk-input min-h-[44px] py-2 text-sm"
                  />
                </div>

                <button type="submit" disabled={expBusy} className="lk-btn-primary w-full">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{expBusy ? "Menyimpan…" : "Simpan Pengeluaran"}</span>
                </button>
              </form>
            </section>

            {/* Daftar Pengeluaran & Filter */}
            <section className="space-y-3 lg:col-span-2">
              <div
                className="grid grid-cols-2 gap-2.5 rounded-2xl border p-3 sm:grid-cols-4"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <div>
                  <label htmlFor="exp-flt-start" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    Dari
                  </label>
                  <input
                    id="exp-flt-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="lk-input min-h-[40px] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="exp-flt-end" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    Sampai
                  </label>
                  <input
                    id="exp-flt-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="lk-input min-h-[40px] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="exp-flt-scope" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    Cakupan
                  </label>
                  <select
                    id="exp-flt-scope"
                    value={scopeFilter}
                    onChange={(e) => setScopeFilter(e.target.value)}
                    className="lk-input min-h-[40px] px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">Semua (Gerai + Pusat)</option>
                    <option value="CENTRAL">Pusat saja</option>
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.code} · {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-flt-cat" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    Kategori
                  </label>
                  <select
                    id="exp-flt-cat"
                    value={catFilter}
                    onChange={(e) => setCatFilter(e.target.value)}
                    className="lk-input min-h-[40px] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Semua kategori</option>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <h2 id={expTableId} className="text-sm font-bold">
                  Daftar pengeluaran ({expenses?.data.length ?? 0} catatan)
                </h2>
                <span className="tabular-rupiah text-xs font-bold">
                  Total aktif {formatRupiah(expenses?.totalActiveAmount ?? 0)}
                </span>
              </div>

              {loading ? (
                <div className="h-44 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
              ) : !expenses || expenses.data.length === 0 ? (
                <div
                  className="rounded-3xl border p-8 text-center text-xs"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Belum ada catatan pengeluaran pada filter yang Anda pilih.
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={expTableId}
                  className="lk-table-wrapper"
                >
                  <table className="lk-table lk-table-stackable">
                    <thead>
                      <tr>
                        <th scope="col">Keterangan</th>
                        <th scope="col">Lokasi</th>
                        <th scope="col">Kategori</th>
                        <th scope="col">Nominal</th>
                        <th scope="col">Status</th>
                        <th scope="col">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.data.map((ex) => (
                        <tr key={ex.id}>
                          <th scope="row">
                            <span className="block text-xs font-semibold leading-snug">
                              {ex.note}
                            </span>
                            <span className="block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                              {formatWibDate(ex.businessDate)} · {formatWibTime(ex.createdAt)} ·{" "}
                              {ex.createdByName}
                            </span>
                            {ex.voidReason && (
                              <span
                                className="mt-1 block text-[11px]"
                                style={{ color: "var(--status-danger)" }}
                              >
                                Alasan batal: {ex.voidReason}
                              </span>
                            )}
                          </th>
                          <td data-label="Lokasi" className="text-xs">
                            {ex.outletName ?? (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: "var(--accent-warm-soft)",
                                  color: "var(--accent-warm)",
                                }}
                              >
                                Pusat
                              </span>
                            )}
                          </td>
                          <td data-label="Kategori" className="text-xs">
                            {categoryLabel(ex.category)}
                          </td>
                          <td data-label="Nominal" className="tabular-rupiah text-xs font-bold">
                            {formatRupiah(ex.amount)}
                          </td>
                          <td data-label="Status">
                            <StatusBadge
                              tone={ex.status === "ACTIVE" ? "success" : "danger"}
                              label={ex.status === "ACTIVE" ? "Aktif" : "Dibatalkan"}
                            />
                          </td>
                          <td data-label="Aksi">
                            {ex.status === "ACTIVE" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidExpTarget(ex);
                                  setVoidExpReason("");
                                  setVoidExpError(null);
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold"
                                style={{
                                  backgroundColor: "var(--bg-surface)",
                                  borderColor: "var(--border-strong)",
                                  color: "var(--status-danger)",
                                }}
                              >
                                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Batalkan</span>
                              </button>
                            ) : (
                              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: UANG BELUM KEMBALI (BR-17) */}
      {tab === "piutang" && (
        <div id={panelRecId} role="tabpanel" aria-labelledby={tabRecId} className="space-y-5">
          {/* Ringkasan Piutang Aktif */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4"
            style={{
              backgroundColor: "var(--accent-warm-soft)",
              borderColor: "color-mix(in srgb, var(--accent-warm) 35%, transparent)",
            }}
          >
            <div>
              <p className="text-xs font-semibold" style={{ color: "var(--accent-warm)" }}>
                Total uang belum kembali aktif (lintas gerai)
              </p>
              <p className="tabular-rupiah mt-1 text-2xl font-bold" style={{ color: "var(--accent-warm)" }}>
                {formatRupiah(receivables?.summary.totalOutstanding ?? 0)}
              </p>
            </div>
            <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              {receivables?.summary.openCount ?? 0} belum lunas ·{" "}
              {receivables?.summary.partialCount ?? 0} terbayar sebagian
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Form Tambah Uang Belum Kembali */}
            <section
              className="rounded-3xl border p-5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">Catat uang belum kembali</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Catat kasbon pelanggan, salah kirim transfer, atau dana talangan per gerai.
              </p>

              {recError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--status-danger-soft)",
                    color: "var(--status-danger)",
                  }}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{recError}</span>
                </div>
              )}

              <form onSubmit={handleCreateReceivable} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="owner-rec-outlet" className="mb-1 block text-xs font-semibold">
                    Gerai terkait
                  </label>
                  <select
                    id="owner-rec-outlet"
                    value={recOutletId}
                    onChange={(e) => setRecOutletId(e.target.value)}
                    className="lk-input min-h-[44px] py-2 text-sm"
                  >
                    {outlets
                      .filter((o) => o.isActive)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.code} · {o.name}
                        </option>
                      ))}
                  </select>
                </div>

                <fieldset className="space-y-1.5">
                  <legend className="mb-1 text-xs font-semibold">Kategori</legend>
                  {RECEIVABLE_TYPES.map((t) => (
                    <label key={t.value} className="lk-radio-tile py-2">
                      <input
                        type="radio"
                        name="ownerRecType"
                        value={t.value}
                        checked={recType === t.value}
                        onChange={() => setRecType(t.value)}
                        className="h-4 w-4 shrink-0"
                      />
                      <span>
                        <span className="block text-xs font-bold">{t.label}</span>
                        <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {t.hint}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>

                <div>
                  <label htmlFor="owner-rec-party" className="mb-1 block text-xs font-semibold">
                    Nama pelanggan / pihak terkait
                  </label>
                  <input
                    id="owner-rec-party"
                    type="text"
                    required
                    maxLength={100}
                    value={recParty}
                    onChange={(e) => setRecParty(e.target.value)}
                    placeholder="Contoh: Pak Dedi (Warung Sebelah)"
                    className="lk-input min-h-[44px] py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="owner-rec-amount" className="mb-1 block text-xs font-semibold">
                    Nominal belum kembali (Rp)
                  </label>
                  <input
                    id="owner-rec-amount"
                    type="text"
                    inputMode="numeric"
                    required
                    value={formatInputDigits(recAmount)}
                    onChange={(e) => setRecAmount(parseDigits(e.target.value))}
                    placeholder="Contoh: 250.000"
                    className="lk-input tabular-rupiah min-h-[44px] py-2"
                  />
                </div>

                <div>
                  <label htmlFor="owner-rec-note" className="mb-1 block text-xs font-semibold">
                    Kronologi / catatan (min. 5 karakter)
                  </label>
                  <textarea
                    id="owner-rec-note"
                    rows={2}
                    required
                    maxLength={300}
                    value={recNote}
                    onChange={(e) => setRecNote(e.target.value)}
                    placeholder="Contoh: Salah kirim nominal, penerima sepakat mengembalikan besok"
                    className="lk-input min-h-[68px] text-sm"
                  />
                </div>

                <button type="submit" disabled={recBusy} className="lk-btn-primary w-full">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{recBusy ? "Menyimpan…" : "Simpan Catatan"}</span>
                </button>
              </form>
            </section>

            {/* Daftar Uang Belum Kembali Lintas Gerai */}
            <section className="space-y-3 lg:col-span-2">
              <div className="flex flex-wrap gap-2.5">
                <select
                  aria-label="Filter gerai uang belum kembali"
                  value={recOutletFilter}
                  onChange={(e) => setRecOutletFilter(e.target.value)}
                  className="lk-input min-h-[42px] w-auto py-2 text-xs"
                >
                  <option value="">Semua gerai</option>
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} · {o.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter status uang belum kembali"
                  value={recStatusFilter}
                  onChange={(e) => setRecStatusFilter(e.target.value)}
                  className="lk-input min-h-[42px] w-auto py-2 text-xs"
                >
                  <option value="">Semua status</option>
                  <option value="OPEN">Belum Lunas</option>
                  <option value="PARTIAL">Sebagian</option>
                  <option value="SETTLED">Lunas</option>
                  <option value="WRITTEN_OFF">Kerugian</option>
                </select>
              </div>

              {loading ? (
                <div className="h-44 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
              ) : !receivables || receivables.data.length === 0 ? (
                <div
                  className="rounded-3xl border p-8 text-center text-xs"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Tidak ada catatan kasbon, salah TF, atau dana talangan pada filter ini.
                </div>
              ) : (
                <ul className="space-y-3">
                  {receivables.data.map((r) => (
                    <li
                      key={r.id}
                      className="rounded-2xl border p-4"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold leading-snug">{r.partyName}</p>
                          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                            {r.outletName} · {r.type.replace("_", " ")} ·{" "}
                            {formatWibDate(r.businessDate)}
                            {r.sourceTxNumber ? ` · ${r.sourceTxNumber}` : ""}
                          </p>
                        </div>
                        {receivableBadge(r.status)}
                      </div>

                      <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                        {r.note}
                      </p>

                      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span style={{ color: "var(--text-muted)" }}>
                          Total {formatRupiah(r.amount)} · Terbayar {formatRupiah(r.paidAmount)}
                        </span>
                        <span className="tabular-rupiah text-sm font-bold">
                          Sisa {formatRupiah(r.remainingAmount)}
                        </span>
                      </div>

                      {(r.status === "OPEN" || r.status === "PARTIAL") && (
                        <div
                          className="mt-3 flex flex-col gap-2 border-t pt-3 sm:flex-row"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setPayTarget(r);
                              setPayAmount(r.remainingAmount);
                              setPayMethod("CASH");
                              setPayNote("");
                              setPayError(null);
                            }}
                            className="lk-btn-primary min-h-[42px] flex-1 text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Catat Pelunasan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWriteOffTarget(r);
                              setWriteOffReason("");
                              setWriteOffError(null);
                            }}
                            className="lk-btn-secondary min-h-[42px] flex-1 text-xs"
                            style={{ color: "var(--status-danger)" }}
                          >
                            <FileWarning className="h-4 w-4" aria-hidden="true" />
                            <span>Jadikan Kerugian</span>
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Modal Batalkan Pengeluaran */}
      <dialog
        ref={voidExpDialogRef}
        className="lk-dialog"
        aria-labelledby={voidExpTitleId}
        onClose={() => {
          if (voidExpDialogRef.current) voidExpDialogRef.current.returnValue = "";
          setVoidExpTarget(null);
        }}
      >
        {voidExpTarget && (
          <form onSubmit={handleVoidExpense} className="p-6">
            <h1 id={voidExpTitleId} className="text-lg font-bold">
              Batalkan catatan pengeluaran?
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Pengeluaran <strong>{voidExpTarget.note}</strong> sebesar{" "}
              <strong className="tabular-rupiah">{formatRupiah(voidExpTarget.amount)}</strong> akan
              berstatus Dibatalkan dan tidak mengurangi keuntungan bersih lagi.
            </p>
            {voidExpError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {voidExpError}
              </p>
            )}
            <div className="mt-4">
              <label htmlFor="void-exp-reason" className="mb-1 block text-xs font-semibold">
                Alasan pembatalan (min. 5 karakter)
              </label>
              <textarea
                id="void-exp-reason"
                rows={2}
                required
                maxLength={300}
                value={voidExpReason}
                onChange={(e) => setVoidExpReason(e.target.value)}
                placeholder="Contoh: Salah input nominal, sudah diganti catatan baru"
                className="lk-input min-h-[68px]"
              />
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                disabled={voidExpBusy}
                onClick={() => setVoidExpTarget(null)}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button type="submit" disabled={voidExpBusy} className="lk-btn-danger w-full sm:w-auto">
                {voidExpBusy ? "Memproses…" : "Batalkan Pengeluaran"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* Modal Pelunasan Piutang */}
      <dialog
        ref={payDialogRef}
        className="lk-dialog"
        aria-labelledby={payTitleId}
        onClose={() => {
          if (payDialogRef.current) payDialogRef.current.returnValue = "";
          setPayTarget(null);
        }}
      >
        {payTarget && (
          <form onSubmit={handleRecordPayment} className="p-6">
            <h1 id={payTitleId} className="text-lg font-bold">
              Catat pelunasan
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {payTarget.partyName} ({payTarget.outletName}) · Sisa{" "}
              <strong className="tabular-rupiah">{formatRupiah(payTarget.remainingAmount)}</strong>.
            </p>
            {payError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {payError}
              </p>
            )}
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="owner-pay-amount" className="mb-1 block text-xs font-semibold">
                  Nominal diterima (Rp)
                </label>
                <input
                  id="owner-pay-amount"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(payAmount)}
                  onChange={(e) => setPayAmount(parseDigits(e.target.value))}
                  className="lk-input tabular-rupiah"
                />
              </div>
              <div>
                <label htmlFor="owner-pay-method" className="mb-1 block text-xs font-semibold">
                  Diterima melalui
                </label>
                <select
                  id="owner-pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as "CASH" | "TRANSFER" | "QRIS")}
                  className="lk-input"
                >
                  <option value="CASH">Tunai (masuk laci)</option>
                  <option value="TRANSFER">Transfer bank</option>
                  <option value="QRIS">QRIS</option>
                </select>
              </div>
              <div>
                <label htmlFor="owner-pay-note" className="mb-1 block text-xs font-semibold">
                  Catatan (opsional)
                </label>
                <input
                  id="owner-pay-note"
                  type="text"
                  maxLength={200}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Contoh: Dilunasi langsung ke Owner"
                  className="lk-input"
                />
              </div>
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={payBusy}
                onClick={() => setPayTarget(null)}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button type="submit" disabled={payBusy} className="lk-btn-primary w-full sm:w-auto">
                {payBusy ? "Menyimpan…" : "Simpan Pelunasan"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* Modal Jadikan Kerugian (Write-Off Owner Only) */}
      <dialog
        ref={writeOffDialogRef}
        className="lk-dialog"
        aria-labelledby={writeOffTitleId}
        onClose={() => {
          if (writeOffDialogRef.current) writeOffDialogRef.current.returnValue = "";
          setWriteOffTarget(null);
        }}
      >
        {writeOffTarget && (
          <form onSubmit={handleWriteOff} className="p-6">
            <h1 id={writeOffTitleId} className="text-lg font-bold">
              Jadikan sisa tagihan sebagai kerugian?
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Sisa sebesar{" "}
              <strong className="tabular-rupiah">
                {formatRupiah(writeOffTarget.remainingAmount)}
              </strong>{" "}
              atas nama <strong>{writeOffTarget.partyName}</strong> akan otomatis dicatat sebagai
              pengeluaran aktif {writeOffTarget.outletName} agar laporan laba bersih tetap akurat.
            </p>
            {writeOffError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {writeOffError}
              </p>
            )}
            <div className="mt-4">
              <label htmlFor="wo-reason" className="mb-1 block text-xs font-semibold">
                Alasan penghapusan / kerugian (min. 5 karakter)
              </label>
              <textarea
                id="wo-reason"
                rows={2}
                required
                maxLength={300}
                value={writeOffReason}
                onChange={(e) => setWriteOffReason(e.target.value)}
                placeholder="Contoh: Penerima salah transfer tidak dapat dihubungi lebih dari 30 hari"
                className="lk-input min-h-[68px]"
              />
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                disabled={writeOffBusy}
                onClick={() => setWriteOffTarget(null)}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button type="submit" disabled={writeOffBusy} className="lk-btn-danger w-full sm:w-auto">
                {writeOffBusy ? "Memproses…" : "Jadikan Kerugian"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function OwnerPengeluaranPage() {
  return (
    <OwnerShell>
      {() => (
        <Suspense
          fallback={
            <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          }
        >
          <OwnerPengeluaranInner />
        </Suspense>
      )}
    </OwnerShell>
  );
}
