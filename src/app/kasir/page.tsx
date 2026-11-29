"use client";

import { useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CreditCard,
  FileText,
  Repeat,
  Send,
  Smartphone,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useKasirContext } from "@/components/layout/KasirContext";
import { LinkasIllustration } from "@/components/linkas/LinkasBrand";
import {
  PAYMENT_METHOD_LABEL,
  CHANNEL_LABEL,
  formatRp,
  formatTxTitle,
  productShortName,
  providersFor,
  timeLabelWib,
} from "@/lib/linkas/format";

function productIcon(code: string) {
  switch (code) {
    case "TARIK_TUNAI":
      return ArrowUpRight;
    case "TRANSFER_BANK":
      return Send;
    case "SETOR_TUNAI":
      return ArrowDownLeft;
    case "TOPUP_EWALLET":
      return Wallet;
    case "BAYAR_TAGIHAN":
      return FileText;
    default:
      return Smartphone;
  }
}

/** SCR-02 Beranda kasir — port tab "kasir" prototype RapiUI. */
export default function KasirHomePage() {
  const { products, summary, transactions, openTxSheet, openReceipt } = useKasirContext();
  const router = useRouter();
  const searchParams = useSearchParams();

  // `/kasir?catat=1` (dari route lama /kasir/transaksi-baru) langsung membuka sheet.
  useEffect(() => {
    if (searchParams.get("catat") === "1" && products.length > 0) {
      openTxSheet();
      router.replace("/kasir");
    }
  }, [openTxSheet, products.length, router, searchParams]);

  const ledger = summary?.ledger ?? null;
  const todayNetProfit = ledger?.grossProfit ?? 0;
  const activeCount = ledger?.postedCount ?? 0;
  // Keputusan 29 Nov 2026: tanpa saldo berjalan; yang tampil arus hari ini (`BR-18`).
  const physicalCashToday = ledger?.physicalCashNetDelta ?? 0;
  const nonCashToday = ledger
    ? ledger.nonCashTransfer + ledger.nonCashQris + ledger.nonCashDebitEdc
    : 0;

  const lastTemplate = summary?.lastPostedTxTemplate ?? null;
  const lastProduct = useMemo(
    () => (lastTemplate ? products.find((p) => p.id === lastTemplate.productId) ?? null : null),
    [lastTemplate, products]
  );

  return (
    <>
      {/* Kartu ringkasan gradien BRI */}
      <section className="linkas-hero-bri-card space-y-3.5 rounded-2xl border border-[#3898F0]/30 p-4 text-white shadow-[0_16px_34px_-12px_rgba(0,82,156,0.52)]">
        <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-3">
          <div>
            <p className="text-[11px] font-medium text-sky-100/85">Laba bersih hari ini</p>
            <p className="mt-0.5 font-display text-2xl font-bold text-white tabular-nums">
              {formatRp(todayNetProfit)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-sky-100/80">Transaksi aktif</p>
            <p className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">{activeCount} trx</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/15 bg-white/14 p-3 backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[11px] text-sky-100/90">
              <Banknote className="h-3.5 w-3.5 text-emerald-300" />
              <span>Kas fisik hari ini</span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
              {physicalCashToday > 0 ? "+" : ""}
              {formatRp(physicalCashToday)}
            </p>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/14 p-3 backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[11px] text-sky-100/90">
              <CreditCard className="h-3.5 w-3.5 text-sky-200" />
              <span>Non-tunai hari ini</span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">{formatRp(nonCashToday)}</p>
          </div>
        </div>
      </section>

      {/* Ulangi transaksi terakhir */}
      {lastTemplate && lastProduct && (
        <button
          type="button"
          onClick={() =>
            openTxSheet({
              productId: lastProduct.id,
              principal: lastTemplate.principalAmount,
              paymentMethod: lastTemplate.paymentMethod,
              provider: lastTemplate.provider,
            })
          }
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#0066C0]/20 bg-[#EBF4FC] px-4 py-3 text-left transition-colors hover:border-[#0066C0] dark:border-[#2B8CE6]/25 dark:bg-[#0D2545]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Repeat className="h-4 w-4 shrink-0 text-[#00529C] dark:text-[#60B2FF]" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#14253B] dark:text-white">
                Ulangi · {formatTxTitle(lastTemplate.productName, lastTemplate.provider)}
              </p>
              <p className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
                {formatRp(lastTemplate.principalAmount)} ({PAYMENT_METHOD_LABEL[lastTemplate.paymentMethod]})
              </p>
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-[#00529C] dark:text-[#60B2FF]">Catat</span>
        </button>
      )}

      {/* Grid layanan */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Pilih layanan</h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Bank & e-wallet spesifik</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {products.map((prod) => {
            const Icon = productIcon(prod.code);
            const isOutflow = prod.cashFlowDirection === "OUTFLOW";
            const providers = providersFor(prod);
            return (
              <button
                key={prod.id}
                type="button"
                onClick={() => openTxSheet({ productId: prod.id })}
                className="flex min-h-[108px] cursor-pointer flex-col justify-between rounded-2xl border border-[#00529C]/10 bg-white p-4 text-left transition-colors hover:border-[#0066C0] dark:border-white/10 dark:bg-[#111C2E] dark:hover:border-[#3898F0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      isOutflow
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
                        : "bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-slate-400">
                    {CHANNEL_LABEL[prod.defaultChannel]}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="font-display text-sm font-bold leading-tight text-[#14253B] dark:text-white">
                    {productShortName(prod)}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {providers.length > 0 ? `${providers.slice(0, 3).join(", ")}, dll.` : prod.category}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3 catatan terbaru */}
      <section className="space-y-2.5 pt-1">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-sm font-bold text-[#14253B] dark:text-white">Catatan terbaru</h2>
          <Link
            href="/kasir/riwayat"
            className="cursor-pointer text-xs font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]"
          >
            Lihat semua
          </Link>
        </div>

        {transactions.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#00529C]/10 bg-white p-6 text-center dark:border-white/10 dark:bg-[#111C2E]">
            <LinkasIllustration name="belum-ada-transaksi" alt="Belum ada transaksi" size="md" />
            <div>
              <p className="font-display text-sm font-bold text-[#14253B] dark:text-white">Belum ada transaksi</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Ketuk tombol + di tengah bawah untuk langsung mencatat.
              </p>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200/70 rounded-2xl border border-white/90 bg-white/85 px-2 shadow-[0_8px_22px_-12px_rgba(0,82,156,0.14)] backdrop-blur-md dark:divide-white/8 dark:border-white/10 dark:bg-[#0F1C31]/80">
            {transactions.slice(0, 3).map((tx) => (
              <li key={tx.id}>
                <button
                  type="button"
                  onClick={() => openReceipt(tx)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-3.5 text-left transition-colors hover:bg-[#EBF4FC]/60 dark:hover:bg-white/[0.05]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#14253B] dark:text-white">
                      {formatTxTitle(tx.productName, tx.provider)}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{tx.txNumber}</span> · {PAYMENT_METHOD_LABEL[tx.paymentMethod]} ·{" "}
                      {timeLabelWib(tx.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-bold text-[#14253B] tabular-nums dark:text-white">
                      {formatRp(tx.totalAmount)}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                      Pokok {formatRp(tx.principalAmount)} ·{" "}
                      <span className="font-semibold text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span>
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
