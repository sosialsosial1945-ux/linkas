"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Clock, MessageCircle, Receipt, X, XCircle } from "lucide-react";
import type { TransactionDto } from "@/types/api";
import {
  CHANNEL_LABEL,
  PAYMENT_METHOD_LABEL,
  TX_STATUS_LABEL,
  formatRp,
  formatTxTitle,
  timeLabelWib,
  type TxStatusLabel,
} from "@/lib/linkas/format";
import { LinkasBrandLogo } from "./LinkasBrand";

/** Model tampilan struk (bentuk yang dipakai prototype), dibangun dari `TransactionDto`. */
export interface ReceiptTx {
  id: string;
  trxNo: string;
  outletName: string;
  staffCode: string;
  staffName: string;
  productName: string;
  provider: string;
  principal: number;
  adminFee: number;
  bankFee: number;
  netProfit: number;
  methodLabel: string;
  channelLabel: string;
  status: TxStatusLabel;
  timeLabel: string;
  dateIso: string;
  cancelReason?: string;
  ownerDecisionNote?: string;
}

export interface VoidNoteMap {
  [transactionId: string]: { reason: string; ownerNote: string | null };
}

export function toReceiptTx(tx: TransactionDto, notes?: VoidNoteMap): ReceiptTx {
  const note = notes?.[tx.id];
  return {
    id: tx.id,
    trxNo: tx.txNumber,
    outletName: tx.outletName,
    staffCode: tx.userCode,
    staffName: tx.userName,
    productName: tx.productName,
    provider: tx.provider ?? "",
    principal: tx.principalAmount,
    adminFee: tx.profitAmount,
    bankFee: tx.costAmount,
    netProfit: tx.netProfit,
    methodLabel: PAYMENT_METHOD_LABEL[tx.paymentMethod] ?? tx.paymentMethod,
    channelLabel: CHANNEL_LABEL[tx.channel] ?? tx.channel,
    status: TX_STATUS_LABEL[tx.status] ?? "Aktif",
    timeLabel: timeLabelWib(tx.createdAt),
    dateIso: tx.businessDate,
    cancelReason: note?.reason,
    ownerDecisionNote: note?.ownerNote ?? undefined,
  };
}

export function buildWhatsAppReceiptUrl(tx: ReceiptTx, rawPhone?: string): string {
  const totalCustomerPay = tx.principal + tx.adminFee;
  const text = [
    `*STRUK TRANSAKSI LINKAS*`,
    `${tx.outletName}`,
    `------------------------------`,
    `No. Struk : ${tx.trxNo}`,
    `Waktu     : ${tx.dateIso} · ${tx.timeLabel}`,
    `Kasir     : ${tx.staffName} (${tx.staffCode})`,
    `Layanan   : ${formatTxTitle(tx.productName, tx.provider)}`,
    `Metode    : ${tx.methodLabel} (${tx.channelLabel})`,
    `------------------------------`,
    `Nominal Pokok : ${formatRp(tx.principal)}`,
    `Biaya Admin   : ${formatRp(tx.adminFee)}`,
    `*TOTAL BAYAR  : ${formatRp(totalCustomerPay)}*`,
    `Status        : ${tx.status.toUpperCase()}`,
    `------------------------------`,
    `Terima kasih telah bertransaksi.`,
  ].join("\n");

  const digits = (rawPhone ?? "").replace(/\D/g, "");
  let intlPhone = "";
  if (digits.startsWith("0")) {
    intlPhone = `62${digits.slice(1)}`;
  } else if (digits.startsWith("62")) {
    intlPhone = digits;
  } else if (digits.length >= 9) {
    intlPhone = `62${digits}`;
  }

  const encoded = encodeURIComponent(text);
  return intlPhone
    ? `https://wa.me/${intlPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

interface LinkasReceiptModalProps {
  tx: ReceiptTx;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function LinkasReceiptModal({ tx, onClose, onNotify }: LinkasReceiptModalProps) {
  const [waPhone, setWaPhone] = useState("");
  const totalCustomerPay = tx.principal + tx.adminFee;

  const waHref = useMemo(() => buildWhatsAppReceiptUrl(tx, waPhone), [tx, waPhone]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Struk transaksi ${tx.trxNo}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] overflow-hidden rounded-[24px] border border-white/80 bg-white shadow-[0_24px_60px_-15px_rgba(0,40,95,0.45)] dark:border-white/12 dark:bg-[#0F1B2E]"
      >
        <div className="linkas-hero-bri-card relative px-5 pt-5 pb-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15 backdrop-blur-md">
                <Receipt className="h-4 w-4 text-white" />
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-sky-100/90">
                  Struk Digital LinKas
                </p>
                <p className="font-mono text-sm font-bold tracking-tight text-white">{tx.trxNo}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup struk transaksi"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-white/12 text-white transition-colors hover:bg-white/22"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] text-sky-100/80">Total Transaksi</p>
              <p className="font-display text-2xl font-bold tracking-tight text-white tabular-nums">
                {formatRp(totalCustomerPay)}
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                tx.status === "Aktif"
                  ? "border border-emerald-300/30 bg-emerald-400/20 text-emerald-200"
                  : tx.status === "Menunggu"
                    ? "border border-amber-300/35 bg-amber-400/20 text-amber-100"
                    : "border border-rose-300/35 bg-rose-400/20 text-rose-100"
              }`}
            >
              {tx.status === "Aktif" ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : tx.status === "Menunggu" ? (
                <Clock className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              <span>
                {tx.status === "Aktif" ? "Berhasil" : tx.status === "Menunggu" ? "Menunggu" : "Dibatalkan"}
              </span>
            </span>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-200 pb-3.5 dark:border-slate-700/80">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                {formatTxTitle(tx.productName, tx.provider)}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{tx.outletName}</p>
            </div>
            <LinkasBrandLogo variant="icon" size="sm" />
          </div>

          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Waktu (WIB)</dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {tx.dateIso} · {tx.timeLabel}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Penjaga / Kasir</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">
                {tx.staffName} <span className="font-mono text-slate-400">({tx.staffCode})</span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Bank / E-Wallet</dt>
              <dd className="font-semibold text-[#00529C] dark:text-[#60B2FF]">{tx.provider || "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Metode & Kanal</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">
                {tx.methodLabel} · {tx.channelLabel}
              </dd>
            </div>
          </dl>

          <div className="space-y-2.5 rounded-2xl border border-slate-200/70 bg-slate-50 p-4 text-xs dark:border-slate-700/70 dark:bg-slate-800/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Nominal Pokok</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                {formatRp(tx.principal)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Biaya Admin Pelanggan</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                {formatRp(tx.adminFee)}
              </span>
            </div>
            {tx.bankFee > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Potongan Biaya Bank</span>
                <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">-{formatRp(tx.bankFee)}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-dashed border-slate-200 pt-2.5 dark:border-slate-700">
              <span className="font-semibold text-[#15803D] dark:text-emerald-400">Keuntungan Bersih Gerai</span>
              <span className="font-mono font-bold text-[#15803D] tabular-nums dark:text-emerald-400">
                +{formatRp(tx.netProfit)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white">Total (Pokok + Admin)</span>
              <span className="font-mono text-sm font-bold text-[#00529C] tabular-nums dark:text-[#60B2FF]">
                {formatRp(totalCustomerPay)}
              </span>
            </div>
          </div>

          {(tx.cancelReason || tx.ownerDecisionNote) && (
            <div className="space-y-1 rounded-xl border border-amber-200/80 bg-amber-50/80 p-3 text-[11px] dark:border-amber-500/25 dark:bg-amber-950/30">
              {tx.cancelReason && (
                <p className="text-amber-900 dark:text-amber-200">
                  <strong>Alasan Batal:</strong> {tx.cancelReason}
                </p>
              )}
              {tx.ownerDecisionNote && (
                <p className="text-amber-800 dark:text-amber-300">
                  <strong>Catatan Owner:</strong> {tx.ownerDecisionNote}
                </p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="receipt-wa-phone"
              className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
            >
              Nomor WhatsApp Pelanggan (opsional)
            </label>
            <input
              id="receipt-wa-phone"
              type="tel"
              inputMode="tel"
              value={waPhone}
              onChange={(e) => setWaPhone(e.target.value)}
              placeholder="Mis. 081234567890 (kosongkan untuk pilih kontak di WA)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onNotify?.(
                  waPhone.trim()
                    ? `Membuka WhatsApp untuk mengirim struk ${tx.trxNo} ke ${waPhone.trim()}.`
                    : `Membuka WhatsApp untuk mengirim struk ${tx.trxNo}.`
                )
              }
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] text-xs font-semibold text-white shadow-[0_8px_18px_-6px_rgba(22,163,74,0.45)] transition-all hover:from-[#15803D] hover:to-[#166534]"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Kirim via WA</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="linkas-bri-gradient h-10 cursor-pointer rounded-xl text-xs font-semibold text-white shadow-[0_8px_18px_-6px_rgba(0,82,156,0.45)]"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
