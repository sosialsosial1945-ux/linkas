"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, downloadCsvExport, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import type {
  ListVoidRequestsResponse,
  VoidRequestDetailDto,
} from "@/types/api";

type TabKey = "pending" | "archive";

interface DecidedFeedbackItem {
  id: string;
  txNumber: string;
  productName: string;
  outletName: string;
  totalAmount: number;
  decision: "APPROVE" | "REJECT";
}

function wibYmdOffset(daysBack: number): string {
  const nowWib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  nowWib.setDate(nowWib.getDate() - daysBack);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${nowWib.getFullYear()}-${pad(nowWib.getMonth() + 1)}-${pad(nowWib.getDate())}`;
}

function OwnerPembatalanInner() {
  const { outlets } = useOwnerContext();
  const searchParams = useSearchParams();
  const initialTab: TabKey = searchParams.get("tab") === "archive" ? "archive" : "pending";

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [outletId, setOutletId] = useState("");
  const [startDate, setStartDate] = useState(() => wibYmdOffset(29));
  const [endDate, setEndDate] = useState(() => wibYmdOffset(0));
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [result, setResult] = useState<ListVoidRequestsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Instant Before/After feedback (§4.9 #6) agar Owner langsung melihat hasil keputusan
  const [recentDecisions, setRecentDecisions] = useState<DecidedFeedbackItem[]>([]);

  // Modal keputusan Approve / Reject (native <dialog>)
  const [decisionModal, setDecisionModal] = useState<{
    item: VoidRequestDetailDto;
    decision: "APPROVE" | "REJECT";
  } | null>(null);
  const [ownerNote, setOwnerNote] = useState("");
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const modalTitleId = useId();
  const archiveTableId = useId();
  const tabPendingId = useId();
  const tabArchiveId = useId();
  const panelPendingId = useId();
  const panelArchiveId = useId();

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status: tab === "pending" ? "PENDING" : "APPROVED",
        page: String(page),
        pageSize: String(pageSize),
      });
      if (outletId) params.set("outletId", outletId);
      if (tab === "archive") {
        if (startDate) params.set("startDate", startDate);
        if (endDate) params.set("endDate", endDate);
      }
      const res = await apiFetch<ListVoidRequestsResponse>(
        `/api/v1/void-requests?${params.toString()}`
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
  }, [endDate, outletId, page, startDate, tab]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (decisionModal && !dialog.open) dialog.showModal();
    else if (!decisionModal && dialog.open) dialog.close();
  }, [decisionModal]);

  const openDecisionModal = (item: VoidRequestDetailDto, decision: "APPROVE" | "REJECT") => {
    setDecisionModal({ item, decision });
    setOwnerNote("");
    setDecisionError(null);
  };

  const closeDecisionModal = () => {
    if (dialogRef.current) dialogRef.current.returnValue = "";
    setDecisionModal(null);
    setDecisionError(null);
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal) return;

    const { item, decision } = decisionModal;
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      await apiFetch(`/api/v1/void-requests/${item.id}/decision`, {
        method: "POST",
        body: {
          decision,
          ownerNote: ownerNote.trim() || undefined,
        },
      });
      closeDecisionModal();
      setRecentDecisions((prev) => [
        {
          id: item.id,
          txNumber: item.txNumber,
          productName: item.productName,
          outletName: item.outletName,
          totalAmount: item.totalAmount,
          decision,
        },
        ...prev.slice(0, 4),
      ]);
      setToast({
        id: Date.now(),
        tone: "success",
        message:
          decision === "APPROVE"
            ? "Pembatalan disetujui. Transaksi kini berstatus Dibatalkan secara permanen."
            : "Pengajuan batal ditolak. Transaksi kembali aktif di laporan.",
      });
      window.dispatchEvent(new CustomEvent("linkas:voids-updated"));
      await loadList();
    } catch (err) {
      setDecisionError(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal memproses keputusan pembatalan. Coba lagi nanti, ya."
      );
    } finally {
      setDecisionBusy(false);
    }
  };

  const handleExportArchive = async () => {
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
        type: "voided",
        startDate,
        endDate,
      });
      if (outletId) params.set("outletId", outletId);
      const filename = await downloadCsvExport(
        `/api/v1/exports/report?${params.toString()}`,
        `linkas-arsip-batal-${startDate}-${endDate}.csv`
      );
      setToast({
        id: Date.now(),
        tone: "success",
        message: `Arsip pembatalan berhasil diunduh (${filename}).`,
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        tone: "error",
        message:
          err instanceof LinkKasApiError
            ? err.message
            : "Gagal mengunduh arsip pembatalan. Coba lagi nanti, ya.",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const next: TabKey = tab === "pending" ? "archive" : "pending";
      setTab(next);
      setPage(1);
    }
  };

  const totalPages = result ? Math.max(1, Math.ceil(result.meta.total / result.meta.pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold leading-tight">Pembatalan</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadList}
            aria-label="Muat ulang pembatalan"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {tab === "archive" && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportArchive}
              className="lk-btn-primary min-h-[40px] px-3.5 text-xs"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{exporting ? "Menyiapkan…" : "Unduh CSV"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Row Accessible Tabs (modern-web-guidance: tabs — underline + never wrap) */}
      <div role="tablist" aria-label="Kategori pembatalan" className="lk-tablist">
        <button
          id={tabPendingId}
          role="tab"
          type="button"
          aria-selected={tab === "pending"}
          aria-controls={panelPendingId}
          tabIndex={tab === "pending" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => {
            setTab("pending");
            setPage(1);
          }}
          className="lk-tab inline-flex items-center gap-2"
        >
          <span>Menunggu</span>
          {result && (
            <span
              className="tabular-rupiah rounded-full px-2 py-0.5 text-[11px] font-bold"
              style={{
                backgroundColor:
                  result.counts.pendingCount > 0 ? "var(--accent-warm)" : "var(--bg-subtle)",
                color: result.counts.pendingCount > 0 ? "#ffffff" : "var(--text-secondary)",
              }}
            >
              {result.counts.pendingCount}
            </span>
          )}
        </button>
        <button
          id={tabArchiveId}
          role="tab"
          type="button"
          aria-selected={tab === "archive"}
          aria-controls={panelArchiveId}
          tabIndex={tab === "archive" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => {
            setTab("archive");
            setPage(1);
          }}
          className="lk-tab inline-flex items-center gap-2"
        >
          <span>Arsip Batal</span>
          {result && (
            <span
              className="tabular-rupiah rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-secondary)" }}
            >
              {result.counts.voidedCount}
            </span>
          )}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px]">
          <label htmlFor="void-outlet" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
            Filter gerai
          </label>
          <select
            id="void-outlet"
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

        {tab === "archive" && (
          <>
            <div>
              <label htmlFor="void-start" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                Dari tanggal
              </label>
              <input
                id="void-start"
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
              <label htmlFor="void-end" className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                Sampai tanggal
              </label>
              <input
                id="void-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                className="lk-input min-h-[42px] py-2 text-xs"
              />
            </div>
          </>
        )}
      </div>

      {/* Instant Before/After Feedback Strip (§4.9 #6) */}
      {recentDecisions.length > 0 && tab === "pending" && (
        <section
          aria-label="Keputusan terbaru"
          className="rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <p className="text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
            Baru saja Anda proses
          </p>
          <ul className="mt-2 space-y-2">
            {recentDecisions.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <span>
                  <strong className="tabular-rupiah">{item.txNumber}</strong> · {item.productName} (
                  {item.outletName}) ·{" "}
                  <span className="tabular-rupiah font-semibold">
                    {formatRupiah(item.totalAmount)}
                  </span>
                </span>
                {item.decision === "APPROVE" ? (
                  <StatusBadge tone="danger" label="Dibatalkan Permanen" />
                ) : (
                  <StatusBadge tone="success" label="Kembali Aktif" />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Panel Tab 1: Menunggu Persetujuan */}
      {tab === "pending" && (
        <div id={panelPendingId} role="tabpanel" aria-labelledby={tabPendingId} className="space-y-3">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border p-4 text-sm"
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
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-40 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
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
                  src="/illustrations/target-tercapai.webp"
                  alt=""
                  width={80}
                  height={80}
                  className="h-full w-full object-cover"
                />
              </div>
              <h2 className="text-base font-bold">Semua pengajuan sudah ditinjau</h2>
              <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                Tidak ada transaksi yang menunggu persetujuan.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {result.data.map((item) => (
                <li
                  key={item.id}
                  className="rounded-3xl border p-5"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-bold leading-snug">{item.productName}</p>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                        <span className="tabular-rupiah font-semibold">{item.txNumber}</span> ·{" "}
                        {item.outletName} · {formatWibDate(item.businessDate)}{" "}
                        {formatWibTime(item.createdAt)}
                      </p>
                    </div>
                    <StatusBadge tone="warning" label="Menunggu" />
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div
                      className="rounded-2xl p-3"
                      style={{ backgroundColor: "var(--bg-elevated)" }}
                    >
                      <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                        Nilai ditahan
                      </p>
                      <p className="tabular-rupiah mt-1 text-base font-bold">
                        {formatRupiah(item.totalAmount)}
                      </p>
                      <p className="tabular-rupiah text-[11px]" style={{ color: "var(--text-secondary)" }}>
                        Laba {formatRupiah(item.netProfit)}
                      </p>
                    </div>

                    <div
                      className="rounded-2xl p-3"
                      style={{ backgroundColor: "var(--bg-elevated)" }}
                    >
                      <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                        Diajukan
                      </p>
                      <div className="mt-1 flex items-start gap-2">
                        <span
                          className="tabular-rupiah shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold"
                          style={{
                            backgroundColor: "var(--accent-primary-soft)",
                            color: "var(--accent-primary)",
                          }}
                        >
                          {item.requestedByCode}
                        </span>
                        <span className="line-clamp-2 text-xs font-semibold leading-snug">
                          {item.requestedByName}
                        </span>
                      </div>
                    </div>

                    <div
                      className="rounded-2xl p-3"
                      style={{ backgroundColor: "var(--bg-elevated)" }}
                    >
                      <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                        Alasan
                      </p>
                      <p className="mt-1 text-xs leading-relaxed">{item.reason}</p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                    <button
                      type="button"
                      onClick={() => openDecisionModal(item, "REJECT")}
                      className="lk-btn-secondary w-full sm:w-auto"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Tolak</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDecisionModal(item, "APPROVE")}
                      className="lk-btn-danger w-full sm:w-auto"
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Setujui Batal</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Panel Tab 2: Arsip Permanen Dibatalkan (BR-07 & BR-09) */}
      {tab === "archive" && (
        <div id={panelArchiveId} role="tabpanel" aria-labelledby={tabArchiveId} className="space-y-3">
          <div
            className="flex items-center gap-3 rounded-2xl border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <div
              className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border"
              style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
            >
              <Image
                src="/illustrations/transaksi-dibatalkan.webp"
                alt=""
                width={40}
                height={40}
                className="h-full w-full object-cover"
              />
            </div>
            <p>Arsip permanen — tidak dapat dihapus atau dikembalikan ke aktif.</p>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-2xl border p-4 text-sm"
              style={{
                backgroundColor: "var(--status-danger-soft)",
                color: "var(--status-danger)",
              }}
            >
              {error}
            </div>
          ) : loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
              ))}
            </div>
          ) : !result || result.data.length === 0 ? (
            <div
              className="rounded-3xl border p-8 text-center"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">Belum ada arsip pembatalan</h2>
              <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                Tidak ada transaksi berstatus dibatalkan pada rentang tanggal yang Anda pilih.
              </p>
            </div>
          ) : (
            <>
              <h2 id={archiveTableId} className="visually-hidden">
                Tabel arsip permanen transaksi dibatalkan
              </h2>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={archiveTableId}
                className="lk-table-wrapper"
              >
                <table className="lk-table lk-table-stackable">
                  <thead>
                    <tr>
                      <th scope="col">No. Transaksi</th>
                      <th scope="col">Gerai & Produk</th>
                      <th scope="col">Nominal Batal</th>
                      <th scope="col">Diajukan Oleh</th>
                      <th scope="col">Alasan</th>
                      <th scope="col">Keputusan Owner</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">
                          <span className="tabular-rupiah block text-xs font-bold">
                            {row.txNumber}
                          </span>
                          <span className="block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                            {formatWibDate(row.businessDate)}
                          </span>
                        </th>
                        <td data-label="Gerai & Produk">
                          <span className="block text-xs font-semibold">{row.productName}</span>
                          <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {row.outletName}
                          </span>
                        </td>
                        <td data-label="Nominal Batal" className="tabular-rupiah text-xs font-bold">
                          {formatRupiah(row.totalAmount)}
                        </td>
                        <td data-label="Diajukan Oleh">
                          <span className="tabular-rupiah mr-1.5 inline-block whitespace-nowrap rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold">
                            {row.requestedByCode}
                          </span>
                          <span className="text-xs">{row.requestedByName}</span>
                        </td>
                        <td data-label="Alasan" className="max-w-[220px] text-xs">
                          {row.reason}
                        </td>
                        <td data-label="Keputusan Owner" className="text-xs">
                          <span className="block font-semibold">
                            {row.reviewedByName ?? "Owner"}
                          </span>
                          {row.ownerNote && (
                            <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                              {row.ownerNote}
                            </span>
                          )}
                        </td>
                        <td data-label="Status">
                          <StatusBadge tone="danger" label="Dibatalkan" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Pagination */}
      {result && totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 text-xs">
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
      )}

      {/* Native <dialog> Konfirmasi Keputusan Owner (tanpa kata "Yakin") */}
      <dialog
        ref={dialogRef}
        className="lk-dialog"
        aria-labelledby={modalTitleId}
        onClose={closeDecisionModal}
      >
        {decisionModal && (
          <form onSubmit={handleConfirmDecision} className="p-6">
            <h1 id={modalTitleId} className="text-lg font-bold leading-snug">
              {decisionModal.decision === "APPROVE"
                ? "Setujui pembatalan permanen?"
                : "Tolak pengajuan pembatalan?"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {decisionModal.decision === "APPROVE" ? (
                <>
                  Transaksi{" "}
                  <strong className="tabular-rupiah">{decisionModal.item.txNumber}</strong> sebesar{" "}
                  <strong className="tabular-rupiah">
                    {formatRupiah(decisionModal.item.totalAmount)}
                  </strong>{" "}
                  akan berstatus Dibatalkan secara permanen dan tidak bisa dikembalikan ke aktif.
                </>
              ) : (
                <>
                  Transaksi{" "}
                  <strong className="tabular-rupiah">{decisionModal.item.txNumber}</strong> sebesar{" "}
                  <strong className="tabular-rupiah">
                    {formatRupiah(decisionModal.item.totalAmount)}
                  </strong>{" "}
                  akan kembali berstatus Aktif dan masuk lagi ke perhitungan kas serta keuntungan.
                </>
              )}
            </p>

            {decisionError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {decisionError}
              </p>
            )}

            <div className="mt-4">
              <label htmlFor="owner-decision-note" className="mb-1 block text-xs font-semibold">
                Catatan Owner (opsional)
              </label>
              <input
                id="owner-decision-note"
                type="text"
                maxLength={300}
                value={ownerNote}
                onChange={(e) => setOwnerNote(e.target.value)}
                placeholder={
                  decisionModal.decision === "APPROVE"
                    ? "Contoh: Sudah dicek pada mutasi EDC"
                    : "Contoh: Dana sudah masuk normal di rekening"
                }
                className="lk-input"
              />
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus={decisionModal.decision === "APPROVE"}
                disabled={decisionBusy}
                onClick={closeDecisionModal}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={decisionBusy}
                className={`${
                  decisionModal.decision === "APPROVE" ? "lk-btn-danger" : "lk-btn-primary"
                } w-full sm:w-auto`}
              >
                {decisionBusy
                  ? "Memproses…"
                  : decisionModal.decision === "APPROVE"
                    ? "Setujui Batal"
                    : "Tolak & Aktifkan"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function OwnerPembatalanPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
      }
    >
      <OwnerPembatalanInner />
    </Suspense>
  );
}
