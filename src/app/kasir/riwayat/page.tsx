"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Clock3, MessageCircle, RefreshCw, Search, ShieldAlert, Undo2 } from "lucide-react";
import { KasirShell } from "@/components/layout/KasirShell";
import { WhatsAppReceiptDialog } from "@/components/kasir/WhatsAppReceiptDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibTime } from "@/lib/utils";
import type { ListTransactionsResponse, TransactionDto, TxStatus } from "@/types/api";

const STATUS_FILTERS: { value: "" | TxStatus; label: string }[] = [
  { value: "", label: "Semua" },
  { value: "POSTED", label: "Aktif" },
  { value: "PENDING_VOID", label: "Menunggu" },
  { value: "VOIDED", label: "Dibatalkan" },
];

const VOID_REASON_PRESETS = [
  "Salah ketik nominal transaksi",
  "Pelanggan membatalkan transaksi",
  "Transaksi gagal di mesin EDC",
  "Lainnya (tulis alasan di bawah)",
] as const;

function statusBadgeFor(status: TxStatus) {
  if (status === "POSTED") return <StatusBadge tone="success" label="Aktif" />;
  if (status === "PENDING_VOID") return <StatusBadge tone="warning" label="Menunggu Persetujuan" />;
  return <StatusBadge tone="danger" label="Dibatalkan" />;
}

function KasirRiwayatInner() {
  const searchParams = useSearchParams();
  const initialStatus = (searchParams.get("status") as "" | TxStatus | null) ?? "";

  const [statusFilter, setStatusFilter] = useState<"" | TxStatus>(initialStatus);
  const [rangeDays, setRangeDays] = useState<1 | 7>(1);
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<ListTransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [waReceiptTx, setWaReceiptTx] = useState<TransactionDto | null>(null);

  // Modal Ajukan Batal (native <dialog>)
  const [voidTarget, setVoidTarget] = useState<TransactionDto | null>(null);
  const [preset, setPreset] = useState<string>(VOID_REASON_PRESETS[0]);
  const [customReason, setCustomReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const voidDialogRef = useRef<HTMLDialogElement>(null);
  const voidTitleId = useId();

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nowWib = new Date(
        new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
      );
      const pad = (n: number) => String(n).padStart(2, "0");
      const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const endDate = toYmd(nowWib);
      const startObj = new Date(nowWib);
      startObj.setDate(startObj.getDate() - (rangeDays - 1));
      const startDate = toYmd(startObj);

      const params = new URLSearchParams({
        startDate,
        endDate,
        page: "1",
        pageSize: "50",
      });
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
  }, [rangeDays, search, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 150);
    return () => window.clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    const dialog = voidDialogRef.current;
    if (!dialog) return;
    if (voidTarget && !dialog.open) {
      dialog.showModal();
    } else if (!voidTarget && dialog.open) {
      dialog.close();
    }
  }, [voidTarget]);

  const openVoidModal = (tx: TransactionDto) => {
    setVoidTarget(tx);
    setPreset(VOID_REASON_PRESETS[0]);
    setCustomReason("");
    setVoidError(null);
  };

  const closeVoidModal = () => {
    if (voidDialogRef.current) voidDialogRef.current.returnValue = "";
    setVoidTarget(null);
    setVoidError(null);
  };

  const handleSubmitVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    const isCustom = preset.startsWith("Lainnya");
    const reason = (isCustom ? customReason : customReason.trim() ? `${preset} — ${customReason.trim()}` : preset).trim();

    if (reason.length < 5) {
      setVoidError("Alasan pembatalan wajib diisi minimal 5 karakter.");
      return;
    }

    setVoidBusy(true);
    setVoidError(null);
    try {
      await apiFetch(`/api/v1/transactions/${voidTarget.id}/request-void`, {
        method: "POST",
        body: { reason },
      });
      closeVoidModal();
      setToast({
        id: Date.now(),
        tone: "success",
        message: "Pembatalan diajukan. Nilai transaksi ditahan hingga Owner menyetujui.",
      });
      await loadList();
    } catch (err) {
      setVoidError(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal mengajukan pembatalan. Coba lagi nanti, ya."
      );
    } finally {
      setVoidBusy(false);
    }
  };

  const summary = result?.summary;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Riwayat transaksi</h1>
          <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
            Transaksi aktif dan status persetujuan pembatalan gerai Anda.
          </p>
        </div>
        <button
          type="button"
          onClick={loadList}
          aria-label="Muat ulang riwayat transaksi"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Hold Cash Banner CP-004 */}
      {summary && summary.pendingVoidCount > 0 && (
        <div
          className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm"
          style={{
            backgroundColor: "var(--status-warning-soft)",
            borderColor: "color-mix(in srgb, var(--status-warning) 35%, transparent)",
            color: "var(--status-warning)",
          }}
        >
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-snug font-medium">
            {summary.pendingVoidCount} transaksi ({formatRupiah(summary.pendingVoidAmount)}) sedang
            ditahan menunggu persetujuan Owner.
          </p>
        </div>
      )}

      {/* Filter Bar */}
      <section
        className="space-y-3 rounded-3xl border p-4"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk, no. struk, atau catatan…"
              aria-label="Cari riwayat transaksi"
              className="lk-input lk-input-search"
            />
          </div>
          <button
            type="button"
            onClick={() => setRangeDays((d) => (d === 1 ? 7 : 1))}
            className="lk-btn-secondary shrink-0 px-3 text-xs"
          >
            {rangeDays === 1 ? "Hari Ini" : "7 Hari"}
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <button
                key={f.label}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className="min-h-[40px] rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor: active ? "var(--accent-primary-soft)" : "var(--bg-elevated)",
                  borderColor: active ? "var(--accent-primary)" : "var(--border-subtle)",
                  color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {summary && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            <span style={{ color: "var(--text-secondary)" }}>
              {summary.count} aktif · Total {formatRupiah(summary.totalAmount)}
            </span>
            <span className="tabular-rupiah font-bold" style={{ color: "var(--accent-primary)" }}>
              Laba {formatRupiah(summary.totalProfit)}
            </span>
          </div>
        )}
      </section>

      {/* List Transaksi */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-2xl border p-4 text-sm"
          style={{
            backgroundColor: "var(--status-danger-soft)",
            borderColor: "color-mix(in srgb, var(--status-danger) 30%, transparent)",
            color: "var(--status-danger)",
          }}
        >
          {error}
        </div>
      ) : !result || result.data.length === 0 ? (
        <div
          className="rounded-3xl border p-6 text-center"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div
            className="mx-auto mb-3 h-20 w-20 overflow-hidden rounded-2xl border"
            style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
          >
            <Image
              src="/illustrations/belum-ada-transaksi.webp"
              alt="Belum ada transaksi"
              width={80}
              height={80}
              className="h-full w-full object-cover"
            />
          </div>
          <h2 className="text-base font-bold">Belum ada transaksi</h2>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Belum ada transaksi pada filter yang Anda pilih.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {result.data.map((tx) => (
            <li
              key={tx.id}
              className="rounded-2xl border p-4"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-snug">{tx.productName}</p>
                  <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                    <span className="tabular-rupiah">{tx.txNumber}</span> ·{" "}
                    {formatWibTime(tx.createdAt)} · {tx.paymentMethod.replace("_", " ")}
                  </p>
                </div>
                {statusBadgeFor(tx.status)}
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="tabular-rupiah text-base font-bold">
                  {formatRupiah(tx.totalAmount)}
                </span>
                <span className="tabular-rupiah text-xs font-semibold" style={{ color: "var(--accent-primary)" }}>
                  Untung {formatRupiah(tx.netProfit)}
                </span>
              </div>

              {tx.note && (
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  Catatan: {tx.note}
                </p>
              )}

              {tx.status === "POSTED" && (
                <div className="mt-3 flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                  <button
                    type="button"
                    onClick={() => setWaReceiptTx(tx)}
                    className="lk-btn-primary min-h-[42px] flex-1 px-3 text-xs"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kirim WA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openVoidModal(tx)}
                    className="lk-btn-secondary min-h-[42px] flex-1 px-3 text-xs"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ajukan Batal</span>
                  </button>
                  <Link
                    href={`/kasir/pengeluaran?tab=piutang&type=SALAH_TF&sourceTxId=${tx.id}&amount=${tx.principalAmount}&txNumber=${encodeURIComponent(tx.txNumber)}`}
                    className="lk-btn-secondary min-h-[42px] flex-1 px-3 text-xs"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salah TF</span>
                  </Link>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Native <dialog> Modal Ajukan Batal (Zero-Shift Radio Tiles preset alasan) */}
      <dialog
        ref={voidDialogRef}
        className="lk-dialog"
        aria-labelledby={voidTitleId}
        onClose={closeVoidModal}
      >
        <form onSubmit={handleSubmitVoid} className="p-6">
          <h1 id={voidTitleId} className="text-lg font-bold">
            Ajukan pembatalan transaksi
          </h1>
          {voidTarget && (
            <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {voidTarget.productName} sebesar{" "}
              <strong className="tabular-rupiah">{formatRupiah(voidTarget.totalAmount)}</strong> akan
              ditahan sementara dari kas aktif sampai Owner menyetujui.
            </p>
          )}

          {voidError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--status-danger-soft)",
                color: "var(--status-danger)",
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{voidError}</span>
            </div>
          )}

          <fieldset className="mt-4 space-y-2">
            <legend className="mb-1.5 text-xs font-semibold">Pilih alasan pembatalan</legend>
            {VOID_REASON_PRESETS.map((item) => (
              <label key={item} className="lk-radio-tile">
                <input
                  type="radio"
                  name="voidReasonPreset"
                  value={item}
                  checked={preset === item}
                  onChange={() => setPreset(item)}
                  className="h-4 w-4 shrink-0"
                />
                <span className="text-sm leading-snug">{item}</span>
              </label>
            ))}
          </fieldset>

          <div className="mt-3">
            <label htmlFor="void-custom-reason" className="mb-1 block text-xs font-semibold">
              Detail tambahan {preset.startsWith("Lainnya") ? "(wajib min. 5 karakter)" : "(opsional)"}
            </label>
            <textarea
              id="void-custom-reason"
              rows={2}
              maxLength={250}
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Contoh: Pelanggan salah sebut nominal transfer"
              className="lk-input min-h-[72px]"
            />
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              autoFocus
              disabled={voidBusy}
              onClick={closeVoidModal}
              className="lk-btn-secondary w-full sm:w-auto"
            >
              Batal
            </button>
            <button type="submit" disabled={voidBusy} className="lk-btn-danger w-full sm:w-auto">
              {voidBusy ? "Mengirim pengajuan…" : "Ajukan Pembatalan"}
            </button>
          </div>
        </form>
      </dialog>

      <WhatsAppReceiptDialog
        tx={waReceiptTx}
        title="Kirim bukti transaksi ke WhatsApp"
        closeLabel="Tutup"
        onClose={() => setWaReceiptTx(null)}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function KasirRiwayatPage() {
  return (
    <KasirShell>
      {() => (
        <Suspense
          fallback={
            <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          }
        >
          <KasirRiwayatInner />
        </Suspense>
      )}
    </KasirShell>
  );
}
