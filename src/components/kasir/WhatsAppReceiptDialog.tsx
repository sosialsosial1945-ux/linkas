"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { Check, Copy, MessageCircle, X } from "lucide-react";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import { buildReceiptText, buildWhatsAppShareUrl } from "@/lib/whatsapp-receipt";
import type { TransactionDto } from "@/types/api";

interface WhatsAppReceiptDialogProps {
  tx: TransactionDto | null;
  title?: string;
  closeLabel?: string;
  onClose: () => void;
}

/**
 * Dialog Struk Digital & Kirim ke WhatsApp Pelanggan (`SCR-03` & `SCR-04`).
 * Nomor WhatsApp pelanggan hanya digunakan sementara di browser untuk membuka `wa.me`
 * dan TIDAK PERNAH dikirim ke server atau disimpan ke database (patuh UU PDP).
 */
export function WhatsAppReceiptDialog({
  tx,
  title = "Bukti transaksi",
  closeLabel = "Tutup",
  onClose,
}: WhatsAppReceiptDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [phone, setPhone] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (tx && !dialog.open) {
      setPhone("");
      setCopied(false);
      dialog.showModal();
    } else if (!tx && dialog.open) {
      dialog.close();
    }
  }, [tx]);

  const handleClose = () => {
    if (dialogRef.current) dialogRef.current.returnValue = "";
    onClose();
  };

  const handleCopy = async () => {
    if (!tx) return;
    try {
      await navigator.clipboard.writeText(buildReceiptText(tx));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback jika izin clipboard tidak tersedia
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="lk-dialog"
      style={{ width: "min(460px, calc(100dvw - 24px))" }}
      aria-labelledby={titleId}
      onClose={handleClose}
    >
      {tx && (
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl border"
                style={{
                  backgroundColor: "var(--bg-mascot-frame)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <Image
                  src="/illustrations/transaksi-berhasil.webp"
                  alt=""
                  width={48}
                  height={48}
                  className="h-full w-full object-cover"
                />
              </div>
              <div>
                <h1 id={titleId} className="text-base font-bold leading-snug">
                  {title}
                </h1>
                <p className="tabular-rupiah text-xs" style={{ color: "var(--text-muted)" }}>
                  {tx.txNumber}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Tutup dialog struk"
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

          {/* Kartu Pratinjau Struk */}
          <div
            className="mt-4 space-y-2 rounded-2xl border p-4 text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="flex justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>Gerai</span>
              <span className="text-right font-semibold">{tx.outletName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>Waktu</span>
              <span className="tabular-rupiah text-right">
                {formatWibDate(tx.businessDate)} · {formatWibTime(tx.createdAt)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>Layanan</span>
              <span className="text-right font-semibold">{tx.productName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>Nominal</span>
              <span className="tabular-rupiah">{formatRupiah(tx.principalAmount)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>Admin</span>
              <span className="tabular-rupiah">{formatRupiah(tx.profitAmount)}</span>
            </div>
            {tx.referenceNo && (
              <div className="flex justify-between gap-2">
                <span style={{ color: "var(--text-muted)" }}>Referensi</span>
                <span className="tabular-rupiah font-medium">{tx.referenceNo}</span>
              </div>
            )}
            <div
              className="flex justify-between gap-2 border-t pt-2 text-sm font-bold"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <span>Total</span>
              <span className="tabular-rupiah" style={{ color: "var(--accent-primary)" }}>
                {formatRupiah(tx.totalAmount)}
              </span>
            </div>
          </div>

          {/* Input Nomor WA Pelanggan (ephemeral — tidak disimpan ke server) */}
          <div className="mt-4">
            <label htmlFor="wa-customer-phone" className="mb-1 block text-xs font-semibold">
              No. WhatsApp (opsional)
            </label>
            <input
              id="wa-customer-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="081234567890"
              className="lk-input tabular-rupiah min-h-[44px] py-2 text-sm"
            />
            <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
              Hanya di perangkat ini, tidak disimpan ke server.
            </p>
          </div>

          {/* Aksi Kirim WhatsApp & Salin Struk */}
          <div className="mt-4 space-y-2">
            <a
              href={buildWhatsAppShareUrl(tx, phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="lk-btn-primary w-full"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Kirim WhatsApp</span>
            </a>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="lk-btn-secondary min-h-[44px] text-xs"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Salin Struk</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="lk-btn-secondary min-h-[44px] text-xs"
              >
                {closeLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
