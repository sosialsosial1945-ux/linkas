"use client";

import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  FilterX,
  RefreshCw,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, downloadCsvExport, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import type {
  ListTransactionsResponse,
  PaymentMethod,
  TransactionDto,
  TxChannel,
  TxStatus,
} from "@/types/api";

const CHANNEL_LABELS: Record<TxChannel, string> = {
  EDC_FISIK: "EDC Fisik",
  BRILINK_MOBILE: "BRILink Mobile",
  LAINNYA: "Lainnya",
};

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
  DEBIT_EDC: "Debit EDC",
};

function wibYmdOffset(daysBack: number): string {
  const nowWib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  nowWib.setDate(nowWib.getDate() - daysBack);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${nowWib.getFullYear()}-${pad(nowWib.getMonth() + 1)}-${pad(nowWib.getDate())}`;
}

function statusBadgeFor(status: TxStatus) {
  if (status === "POSTED") return <StatusBadge tone="success" label="Aktif" />;
  if (status === "PENDING_VOID") return <StatusBadge tone="warning" label="Menunggu" />;
  return <StatusBadge tone="danger" label="Dibatalkan" />;
}

function OwnerTransaksiInner() {
  const { outlets, products } = useOwnerContext();
  const searchParams = useSearchParams();
  const tableCaptionId = useId();
  const slideTitleId = useId();

  // Filter states (mendukung deep-link dari Dashboard SCR-06 & Command Palette)
  const [outletId, setOutletId] = useState(() => searchParams.get("outletId") ?? "");
  const [productId, setProductId] = useState(() => searchParams.get("productId") ?? "");
  const [channel, setChannel] = useState<"" | TxChannel>("");
  const [paymentMethod, setPaymentMethod] = useState<"" | PaymentMethod>("");
  const [statusFilter, setStatusFilter] = useState<"" | TxStatus>(
    () => (searchParams.get("status") as "" | TxStatus | null) ?? ""
  );
  const [startDate, setStartDate] = useState(
    () => searchParams.get("startDate") ?? wibYmdOffset(29)
  );
  const [endDate, setEndDate] = useState(() => searchParams.get("endDate") ?? wibYmdOffset(0));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [result, setResult] = useState<ListTransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Slide-Over Detail Inspector & Direct Owner Void
  const [selectedTx, setSelectedTx] = useState<TransactionDto | null>(null);
  const [voidFormOpen, setVoidFormOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const slideRef = useRef<HTMLDialogElement>(null);

  // Sinkronkan perubahan URL query (misal dari Command Palette saat sudah berada di SCR-07)
  useEffect(() => {
    const paramOutlet = searchParams.get("outletId");
    const paramStart = searchParams.get("startDate");
    const paramEnd = searchParams.get("endDate");
    if (paramOutlet !== null) setOutletId(paramOutlet);
    if (paramStart) setStartDate(paramStart);
    if (paramEnd) setEndDate(paramEnd);
    setPage(1);
  }, [searchParams]);

  const loadTransactions = useCallback(async () => {
    if (startDate && endDate && endDate < startDate) {
      setError("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        startDate,
        endDate,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (outletId) params.set("outletId", outletId);
      if (productId) params.set("productId", productId);
      if (channel) params.set("channel", channel);
      if (paymentMethod) params.set("paymentMethod", paymentMethod);
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await apiFetch<ListTransactionsResponse>(
        `/api/v1/transactions?${params.toString()}`
      );
      setResult(res);
    } catch (err) {
      setError(
        err instanceof LinkKasApiError
          ? err.message
          : "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
      );
    } finally {
      setLoading(false);
    }
  }, [channel, endDate, outletId, page, paymentMethod, productId, search, startDate, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadTransactions(), 150);
    return () => window.clearTimeout(timer);
  }, [loadTransactions]);

  useEffect(() => {
    const dialog = slideRef.current;
    if (!dialog) return;
    if (selectedTx && !dialog.open) {
      dialog.showModal();
    } else if (!selectedTx && dialog.open) {
      dialog.close();
    }
  }, [selectedTx]);

  const openInspector = (tx: TransactionDto) => {
    setSelectedTx(tx);
    setVoidFormOpen(false);
    setVoidReason("");
    setVoidError(null);
  };

  const closeInspector = () => {
    if (slideRef.current) slideRef.current.returnValue = "";
    setSelectedTx(null);
    setVoidFormOpen(false);
    setVoidReason("");
    setVoidError(null);
  };

  const handleDirectOwnerVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTx) return;
    const trimmed = voidReason.trim();
    if (trimmed.length < 5) {
      setVoidError("Alasan pembatalan wajib diisi minimal 5 karakter.");
      return;
    }

    setVoidBusy(true);
    setVoidError(null);
    try {
      await apiFetch(`/api/v1/transactions/${selectedTx.id}/request-void`, {
        method: "POST",
        body: { reason: trimmed },
      });
      setSelectedTx((prev) => (prev ? { ...prev, status: "VOIDED" } : null));
      setVoidFormOpen(false);
      setVoidReason("");
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Transaksi ${selectedTx.txNumber} berhasil dibatalkan secara permanen.`,
      });
      await loadTransactions();
    } catch (err) {
      setVoidError(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal membatalkan transaksi. Coba lagi nanti, ya."
      );
    } finally {
      setVoidBusy(false);
    }
  };

  const handleExportCsv = async () => {
    if (endDate < startDate) {
      setToast({
        id: Date.now(),
        tone: "error",
        message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.",
      });
      return;
    }
    setExporting(true);
    try {
      const params = new URLSearchParams({
        type: "transactions",
        startDate,
        endDate,
      });
      if (outletId) params.set("outletId", outletId);
      const filename = await downloadCsvExport(
        `/api/v1/exports/report?${params.toString()}`,
        `linkas-transaksi-${startDate}-${endDate}.csv`
      );
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Laporan transaksi berhasil diunduh (${filename}).`,
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        tone: "error",
        message:
          err instanceof LinkKasApiError
            ? err.message
            : "Gagal mengunduh laporan transaksi. Coba lagi nanti, ya.",
      });
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setOutletId("");
    setProductId("");
    setChannel("");
    setPaymentMethod("");
    setStatusFilter("");
    setSearch("");
    setStartDate(wibYmdOffset(29));
    setEndDate(wibYmdOffset(0));
    setPage(1);
  };

  const totalPages = useMemo(() => {
    if (!result) return 1;
    return Math.max(1, Math.ceil(result.meta.total / result.meta.pageSize));
  }, [result]);

  const activeOutletLabel = useMemo(() => {
    if (!outletId) return "Seluruh gerai";
    const found = outlets.find((o) => o.id === outletId);
    return found ? `${found.code} · ${found.name}` : "Gerai terpilih";
  }, [outletId, outlets]);

  const summary = result?.summary;

  return (
    <div className="space-y-5">
      {/* Header & Tombol Ekspor CSV */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-2xl font-bold leading-tight">Transaksi</h1>
          {outletId && (
            <span
              className="rounded-md px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-primary-soft)",
                color: "var(--accent-primary)",
              }}
            >
              {activeOutletLabel}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadTransactions}
            aria-label="Muat ulang transaksi"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportCsv}
            className="lk-btn-primary min-h-[40px] px-3.5 text-xs"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{exporting ? "Menyiapkan…" : "Unduh CSV"}</span>
          </button>
        </div>
      </div>

      {/* Switcher Gerai 1-Ketuk: Keseluruhan vs Masing-Masing Gerai (Terpisah!) */}
      <div
        role="tablist"
        aria-label="Pilih gerai"
        className="flex gap-1.5 overflow-x-auto pb-1"
        style={{ scrollbarWidth: "none" }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={outletId === ""}
          onClick={() => {
            setOutletId("");
            setPage(1);
          }}
          className="shrink-0 min-h-[38px] rounded-full border px-3.5 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: outletId === "" ? "var(--accent-primary)" : "var(--bg-surface)",
            borderColor: outletId === "" ? "var(--accent-primary)" : "var(--border-subtle)",
            color: outletId === "" ? "#ffffff" : "var(--text-secondary)",
          }}
        >
          Semua Gerai ({outlets.length || 6})
        </button>
        {outlets.map((o) => {
          const active = outletId === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setOutletId(o.id);
                setPage(1);
              }}
              className="shrink-0 min-h-[38px] rounded-full border px-3.5 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: active ? "var(--accent-primary)" : "var(--bg-surface)",
                borderColor: active ? "var(--accent-primary)" : "var(--border-subtle)",
                color: active ? "#ffffff" : "var(--text-secondary)",
              }}
            >
              {o.code} · {o.name.replace(/^BRILink\s+/i, "")}
            </button>
          );
        })}
      </div>

      {/* Filter Multi-Dimensi */}
      <section
        aria-label="Filter transaksi"
        className="space-y-3 rounded-3xl border p-4"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari no. transaksi, referensi, atau produk…"
              aria-label="Cari transaksi"
              className="lk-input lk-input-search min-h-[44px] py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { label: "Hari Ini", days: 0 },
                { label: "7 Hari", days: 6 },
                { label: "30 Hari", days: 29 },
              ] as const
            ).map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setStartDate(wibYmdOffset(preset.days));
                  setEndDate(wibYmdOffset(0));
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border px-3 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-secondary)",
              }}
            >
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="flt-start" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Dari tanggal
            </label>
            <input
              id="flt-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="lk-input min-h-[42px] py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="flt-end" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Sampai tanggal
            </label>
            <input
              id="flt-end"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="lk-input min-h-[42px] py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="flt-outlet" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Gerai
            </label>
            <select
              id="flt-outlet"
              value={outletId}
              onChange={(e) => {
                setOutletId(e.target.value);
                setPage(1);
              }}
              className="lk-input min-h-[42px] py-2 text-xs"
            >
              <option value="">Semua gerai</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {o.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="flt-product" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Produk
            </label>
            <select
              id="flt-product"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setPage(1);
              }}
              className="lk-input min-h-[42px] py-2 text-xs"
            >
              <option value="">Semua produk</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="flt-method" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Metode bayar
            </label>
            <select
              id="flt-method"
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value as "" | PaymentMethod);
                setPage(1);
              }}
              className="lk-input min-h-[42px] py-2 text-xs"
            >
              <option value="">Semua metode</option>
              <option value="CASH">Tunai</option>
              <option value="TRANSFER">Transfer</option>
              <option value="QRIS">QRIS</option>
              <option value="DEBIT_EDC">Debit EDC</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="flt-channel" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                Kanal
              </label>
              <select
                id="flt-channel"
                value={channel}
                onChange={(e) => {
                  setChannel(e.target.value as "" | TxChannel);
                  setPage(1);
                }}
                className="lk-input min-h-[42px] px-2 py-2 text-xs"
              >
                <option value="">Semua</option>
                <option value="EDC_FISIK">EDC</option>
                <option value="BRILINK_MOBILE">Mobile</option>
                <option value="LAINNYA">Lainnya</option>
              </select>
            </div>
            <div>
              <label htmlFor="flt-status" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                Status
              </label>
              <select
                id="flt-status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as "" | TxStatus);
                  setPage(1);
                }}
                className="lk-input min-h-[42px] px-2 py-2 text-xs"
              >
                <option value="">Semua</option>
                <option value="POSTED">Aktif</option>
                <option value="PENDING_VOID">Menunggu</option>
                <option value="VOIDED">Batal</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Strip Subtotal Dinamis (khusus transaksi berstatus POSTED + info Hold Cash) */}
      {summary && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Trx aktif
            </p>
            <p className="tabular-rupiah mt-1 text-lg font-bold">
              {summary.count.toLocaleString("id-ID")}
            </p>
          </div>
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Omzet
            </p>
            <p className="tabular-rupiah mt-1 text-base font-bold">
              {formatRupiah(summary.totalAmount)}
            </p>
          </div>
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Tunai
            </p>
            <p className="tabular-rupiah mt-1 text-base font-bold">
              {formatRupiah(summary.totalCash)}
            </p>
          </div>
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Laba
            </p>
            <p className="tabular-rupiah mt-1 text-base font-bold" style={{ color: "var(--accent-primary)" }}>
              {formatRupiah(summary.totalProfit)}
            </p>
          </div>
          <div
            className="col-span-2 rounded-2xl border p-3.5 lg:col-span-1"
            style={{
              backgroundColor:
                summary.pendingVoidCount > 0 ? "var(--status-warning-soft)" : "var(--bg-surface)",
              borderColor:
                summary.pendingVoidCount > 0
                  ? "color-mix(in srgb, var(--status-warning) 35%, transparent)"
                  : "var(--border-subtle)",
            }}
          >
            <p
              className="flex items-center gap-1 text-[11px] font-semibold"
              style={{
                color: summary.pendingVoidCount > 0 ? "var(--status-warning)" : "var(--text-muted)",
              }}
            >
              <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Ditahan</span>
            </p>
            <p
              className="tabular-rupiah mt-1 text-sm font-bold"
              style={{
                color:
                  summary.pendingVoidCount > 0 ? "var(--status-warning)" : "var(--text-primary)",
              }}
            >
              {summary.pendingVoidCount} ({formatRupiah(summary.pendingVoidAmount)})
            </p>
          </div>
        </section>
      )}

      {/* Tabel Transaksi Responsif */}
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border p-4 text-sm font-medium"
          style={{
            backgroundColor: "var(--status-danger-soft)",
            borderColor: "color-mix(in srgb, var(--status-danger) 30%, transparent)",
            color: "var(--status-danger)",
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          ))}
        </div>
      ) : !result || result.data.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div
            className="mx-auto mb-3 h-20 w-20 overflow-hidden rounded-2xl border"
            style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
          >
            <Image
              src="/illustrations/data-tidak-ditemukan.webp"
              alt=""
              width={80}
              height={80}
              className="h-full w-full object-cover"
            />
          </div>
          <h2 className="text-base font-bold">Belum ada transaksi</h2>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Tidak ada transaksi yang cocok dengan filter ini.
          </p>
        </div>
      ) : (
        <section className="space-y-3">
          <h2 id={tableCaptionId} className="text-sm font-bold">
            {result.meta.total.toLocaleString("id-ID")} transaksi
          </h2>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="lk-table-wrapper"
          >
            <table className="lk-table lk-table-stackable">
              <thead>
                <tr>
                  <th scope="col">Transaksi</th>
                  <th scope="col">Nominal</th>
                  <th scope="col">Laba</th>
                  <th scope="col">{outletId ? "Pegawai" : "Gerai"}</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => openInspector(tx)}
                    className="cursor-pointer"
                  >
                    <th scope="row">
                      <span className="block text-sm font-bold leading-snug">
                        {tx.productName}
                      </span>
                      <span className="block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                        {formatWibDate(tx.businessDate)} · {formatWibTime(tx.createdAt)} ·{" "}
                        {CHANNEL_LABELS[tx.channel]}
                      </span>
                      {tx.note && (
                        <span
                          className="mt-0.5 block max-w-[260px] truncate text-[11px] font-normal"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {tx.note}
                        </span>
                      )}
                    </th>
                    <td data-label="Nominal">
                      <span className="tabular-rupiah block text-xs font-bold">
                        {formatRupiah(tx.totalAmount)}
                      </span>
                      <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {PAYMENT_LABELS[tx.paymentMethod]}
                      </span>
                    </td>
                    <td
                      data-label="Laba"
                      className="tabular-rupiah text-xs font-bold"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      +{formatRupiah(tx.netProfit)}
                      {tx.isProfitOverridden && (
                        <span
                          className="ml-1.5 rounded px-1 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: "var(--accent-warm-soft)",
                            color: "var(--accent-warm)",
                          }}
                        >
                          Manual
                        </span>
                      )}
                    </td>
                    <td data-label={outletId ? "Pegawai" : "Gerai"}>
                      {outletId ? (
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold">{tx.userName}</p>
                          <p className="tabular-rupiah text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {tx.userCode}
                          </p>
                        </div>
                      ) : (
                        <div className="min-w-0 max-w-[190px] sm:text-left">
                          <p className="truncate text-xs font-semibold">{tx.outletName}</p>
                          <p className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {tx.userName}
                          </p>
                        </div>
                      )}
                    </td>
                    <td data-label="Status">{statusBadgeFor(tx.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span style={{ color: "var(--text-muted)" }}>
              Halaman {result.meta.page} dari {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="lk-btn-secondary min-h-[40px] px-3 text-xs"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Sebelumnya</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="lk-btn-secondary min-h-[40px] px-3 text-xs"
              >
                <span>Berikutnya</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Slide-Over Detail Inspector (native <dialog className="lk-slideover">) */}
      <dialog
        ref={slideRef}
        className="lk-slideover"
        aria-labelledby={slideTitleId}
        onClose={closeInspector}
      >
        {selectedTx && (
          <div className="flex min-h-full flex-col justify-between p-6">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--border-subtle)" }}>
                <div>
                  <p className="tabular-rupiah text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                    {selectedTx.txNumber}
                  </p>
                  <h1 id={slideTitleId} className="mt-1 text-lg font-bold leading-snug">
                    {selectedTx.productName}
                  </h1>
                  <div className="mt-2">{statusBadgeFor(selectedTx.status)}</div>
                </div>
                <button
                  type="button"
                  onClick={closeInspector}
                  aria-label="Tutup rincian transaksi"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Ringkasan Angka */}
              <div
                className="space-y-2 rounded-2xl border p-4 text-sm"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <div className="flex justify-between">
                  <span style={{ color: "var(--text-secondary)" }}>Nominal pokok</span>
                  <span className="tabular-rupiah font-semibold">
                    {formatRupiah(selectedTx.principalAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: "var(--text-secondary)" }}>
                    Admin / keuntungan
                    {selectedTx.isProfitOverridden ? " (diubah manual)" : ""}
                  </span>
                  <span className="tabular-rupiah font-semibold">
                    {formatRupiah(selectedTx.profitAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: "var(--text-secondary)" }}>Biaya bank</span>
                  <span className="tabular-rupiah font-semibold">
                    {formatRupiah(selectedTx.costAmount)}
                  </span>
                </div>
                <div
                  className="flex justify-between border-t pt-2 font-bold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span>Total transaksi</span>
                  <span className="tabular-rupiah">{formatRupiah(selectedTx.totalAmount)}</span>
                </div>
                <div className="flex justify-between font-bold" style={{ color: "var(--accent-primary)" }}>
                  <span>Keuntungan bersih</span>
                  <span className="tabular-rupiah">{formatRupiah(selectedTx.netProfit)}</span>
                </div>
              </div>

              {/* Metadata Audit */}
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                    Gerai
                  </dt>
                  <dd className="mt-0.5 font-semibold">{selectedTx.outletName}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                    Pegawai pencatat
                  </dt>
                  <dd className="mt-0.5">
                    <span
                      className="tabular-rupiah mr-2 inline-block rounded px-1.5 py-0.5 text-xs font-bold"
                      style={{
                        backgroundColor: "var(--accent-primary-soft)",
                        color: "var(--accent-primary)",
                      }}
                    >
                      {selectedTx.userCode}
                    </span>
                    <span className="line-clamp-2 font-medium leading-snug">
                      {selectedTx.userName}
                    </span>
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Kanal
                    </dt>
                    <dd className="mt-0.5 font-medium">{CHANNEL_LABELS[selectedTx.channel]}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Metode bayar
                    </dt>
                    <dd className="mt-0.5 font-medium">
                      {PAYMENT_LABELS[selectedTx.paymentMethod]}
                    </dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Tanggal bisnis (WIB)
                    </dt>
                    <dd className="mt-0.5 font-medium">{formatWibDate(selectedTx.businessDate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Waktu catat
                    </dt>
                    <dd className="mt-0.5 font-medium">{formatWibTime(selectedTx.createdAt)}</dd>
                  </div>
                </div>
                {selectedTx.referenceNo && (
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Nomor referensi
                    </dt>
                    <dd className="tabular-rupiah mt-0.5 font-medium">{selectedTx.referenceNo}</dd>
                  </div>
                )}
                {selectedTx.note && (
                  <div>
                    <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                      Catatan
                    </dt>
                    <dd className="mt-0.5 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                      {selectedTx.note}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Pembatalan Langsung oleh Owner (hanya untuk POSTED) */}
              {selectedTx.status === "POSTED" && (
                <div
                  className="rounded-2xl border p-4"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {!voidFormOpen ? (
                    <button
                      type="button"
                      onClick={() => setVoidFormOpen(true)}
                      className="lk-btn-secondary w-full text-xs"
                      style={{ color: "var(--status-danger)" }}
                    >
                      <Undo2 className="h-4 w-4" aria-hidden="true" />
                      <span>Batalkan Transaksi Ini</span>
                    </button>
                  ) : (
                    <form onSubmit={handleDirectOwnerVoid} className="space-y-3">
                      <p className="text-xs font-bold" style={{ color: "var(--status-danger)" }}>
                        Batalkan permanen sebagai Owner
                      </p>
                      <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                        Transaksi ini akan langsung berstatus Dibatalkan permanen dan tidak bisa
                        dikembalikan ke aktif.
                      </p>
                      {voidError && (
                        <p
                          role="alert"
                          className="rounded-xl px-3 py-2 text-xs font-medium"
                          style={{
                            backgroundColor: "var(--status-danger-soft)",
                            color: "var(--status-danger)",
                          }}
                        >
                          {voidError}
                        </p>
                      )}
                      <div>
                        <label htmlFor="owner-void-reason" className="mb-1 block text-xs font-semibold">
                          Alasan pembatalan (min. 5 karakter)
                        </label>
                        <textarea
                          id="owner-void-reason"
                          rows={2}
                          required
                          maxLength={300}
                          value={voidReason}
                          onChange={(e) => setVoidReason(e.target.value)}
                          placeholder="Contoh: Dobel pencatatan saat jam ramai"
                          className="lk-input min-h-[68px] text-sm"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={voidBusy}
                          onClick={() => setVoidFormOpen(false)}
                          className="lk-btn-secondary flex-1 text-xs"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={voidBusy}
                          className="lk-btn-danger flex-1 text-xs"
                        >
                          {voidBusy ? "Memproses…" : "Konfirmasi Batal"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <button type="button" onClick={closeInspector} className="lk-btn-secondary w-full">
                Tutup Rincian
              </button>
            </div>
          </div>
        )}
      </dialog>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function OwnerTransaksiPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
      }
    >
      <OwnerTransaksiInner />
    </Suspense>
  );
}
