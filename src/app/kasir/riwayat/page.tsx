"use client";

import { useMemo, useState } from "react";
import { useKasirContext } from "@/components/layout/KasirContext";
import { LinkasIllustration } from "@/components/linkas/LinkasBrand";
import { buildWhatsAppReceiptUrl, toReceiptTx } from "@/components/linkas/LinkasReceiptModal";
import {
  CHANNEL_LABEL,
  PAYMENT_METHOD_LABEL,
  TX_STATUS_BY_LABEL,
  TX_STATUS_LABEL,
  formatRp,
  formatTxTitle,
  timeLabelWib,
  type TxStatusLabel,
} from "@/lib/linkas/format";

type HistoryFilter = "Semua" | TxStatusLabel;
const FILTERS: HistoryFilter[] = ["Semua", "Aktif", "Menunggu", "Batal"];

/** SCR-04 Riwayat hari ini — port tab "riwayat" prototype RapiUI. */
export default function KasirRiwayatPage() {
  const { transactions, voidNotes, openReceipt, openCancel, notify } = useKasirContext();
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("Semua");

  const filtered = useMemo(
    () =>
      historyFilter === "Semua"
        ? transactions
        : transactions.filter((t) => t.status === TX_STATUS_BY_LABEL[historyFilter]),
    [historyFilter, transactions]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#EAE5DA] p-1 dark:bg-[#16243A]">
        {FILTERS.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setHistoryFilter(st)}
            className={`cursor-pointer rounded-lg py-2 text-xs font-medium transition-colors ${
              historyFilter === st
                ? "bg-white text-[#14253B] shadow-2xs dark:bg-[#111C2E] dark:text-white"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#00529C]/10 bg-white p-8 text-center dark:border-white/10 dark:bg-[#111C2E]">
          <LinkasIllustration name="belum-ada-transaksi" alt="Belum ada transaksi pada filter ini" size="lg" />
          <div>
            <p className="font-display text-sm font-bold text-[#14253B] dark:text-white">Belum ada transaksi</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Belum ada transaksi pada filter yang Anda pilih.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((tx) => {
            const statusLabel = TX_STATUS_LABEL[tx.status];
            const note = voidNotes[tx.id];
            return (
              <article
                key={tx.id}
                onClick={() => openReceipt(tx)}
                className="cursor-pointer space-y-3 rounded-2xl border border-white/90 bg-white/85 p-4 shadow-[0_8px_22px_-12px_rgba(0,82,156,0.14)] backdrop-blur-md transition-all hover:border-[#00529C]/35 dark:border-white/10 dark:bg-[#0F1C31]/80"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-sm font-bold text-[#14253B] dark:text-white">
                        {formatTxTitle(tx.productName, tx.provider)}
                      </p>
                      <span
                        className={`shrink-0 text-[11px] font-semibold ${
                          statusLabel === "Aktif"
                            ? "text-[#15803D] dark:text-emerald-400"
                            : statusLabel === "Menunggu"
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        · {statusLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{tx.txNumber}</span> · {PAYMENT_METHOD_LABEL[tx.paymentMethod]} ·{" "}
                      {CHANNEL_LABEL[tx.channel]} · {timeLabelWib(tx.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-bold text-[#00529C] tabular-nums dark:text-[#60B2FF]">
                      {formatRp(tx.totalAmount)}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                      Pokok {formatRp(tx.principalAmount)} ·{" "}
                      <span className="font-semibold text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span>
                    </p>
                  </div>
                </div>

                {note?.reason && (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    Alasan: {note.reason}
                  </p>
                )}

                {tx.status === "POSTED" && (
                  <div className="flex items-center gap-2 border-t border-[#00529C]/8 pt-1 dark:border-white/8">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openReceipt(tx);
                      }}
                      className="h-9 flex-1 cursor-pointer rounded-xl bg-[#EBF4FC] text-xs font-semibold text-[#00529C] transition-colors hover:bg-[#00529C] hover:text-white dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                    >
                      Lihat Struk
                    </button>
                    <a
                      href={buildWhatsAppReceiptUrl(toReceiptTx(tx, voidNotes))}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.stopPropagation();
                        notify(`Membuka WhatsApp untuk mengirim struk ${tx.txNumber}.`, "info");
                      }}
                      className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded-xl bg-[#16A34A] text-xs font-semibold text-white transition-colors hover:bg-[#15803D]"
                    >
                      Kirim WA
                    </a>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCancel(tx);
                      }}
                      className="h-9 flex-1 cursor-pointer rounded-xl border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-950/30"
                    >
                      Batal
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
