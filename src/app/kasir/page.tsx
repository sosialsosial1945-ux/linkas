"use client";

import { useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Banknote,
  CreditCard,
  Repeat,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useKasirContext } from "@/components/layout/KasirContext";
import { KasirInsightPanel } from "@/components/kasir/KasirInsightPanel";
import { LinkasIllustration } from "@/components/linkas/LinkasBrand";
import { mascotForProduct } from "@/lib/mascots";
import { SlotRoll, SplitFlap } from "@/components/linkas/TextFx";
import { ParallaxDecor, useHeaderPinSentinel, usePastTop } from "@/components/linkas/ScrollEffects";
import {
  PAYMENT_METHOD_LABEL,
  CHANNEL_LABEL,
  formatRp,
  formatTxTitle,
  productShortName,
  providersFor,
  timeLabelWib,
} from "@/lib/linkas/format";


/** SCR-02 Beranda kasir — port tab "kasir" prototype RapiUI. */
export default function KasirHomePage() {
  const { outlet, products, summary, transactions, openTxSheet, openReceipt, setHeaderPin } = useKasirContext();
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
  // Keputusan 29 Nov 2026: tanpa saldo berjalan; kartu menampilkan rincian perputaran
  // hari ini per metode bayar (`BR-08`): Tunai vs Non tunai (transfer, QRIS, debit EDC).
  const cashToday = ledger?.turnoverCash ?? 0;
  const nonCashToday = ledger
    ? ledger.turnoverTransfer + ledger.turnoverQris + ledger.turnoverDebitEdc
    : 0;

  const lastTemplate = summary?.lastPostedTxTemplate ?? null;
  const lastProduct = useMemo(
    () => (lastTemplate ? products.find((p) => p.id === lastTemplate.productId) ?? null : null),
    [lastTemplate, products]
  );

  // Header sticky jadi solid + menampilkan keuntungan setelah kartu saldo terlewati.
  const heroSentinelRef = useHeaderPinSentinel(setHeaderPin, "Keuntungan", formatRp(todayNetProfit), 64);
  const [recentStickyRef, recentStuck] = usePastTop(64);

  return (
    <>
      {/* Kartu ringkasan gradien BRI */}
      <section className="linkas-hero-bri-card lk-shine relative isolate space-y-3.5 overflow-hidden rounded-2xl border border-[#3898F0]/30 p-4 text-white shadow-[0_16px_34px_-12px_rgba(0,82,156,0.52)]">
        <ParallaxDecor />
        <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-3">
          <div>
            <p className="text-[11px] font-medium text-sky-100/85">Keuntungan bersih hari ini</p>
            <p className="mt-0.5 font-display text-2xl font-bold text-white tabular-nums">
              <SlotRoll value={formatRp(todayNetProfit)} />
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-sky-100/80">Transaksi aktif</p>
            <p className="mt-0.5 font-mono text-base font-bold text-white tabular-nums"><SplitFlap value={String(activeCount)} /> trx</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/15 bg-white/14 p-3 backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[11px] text-sky-100/90">
              <Banknote className="h-3.5 w-3.5 text-emerald-300" />
              <span>Tunai</span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">{formatRp(cashToday)}</p>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/14 p-3 backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[11px] text-sky-100/90">
              <CreditCard className="h-3.5 w-3.5 text-sky-200" />
              <span>Non tunai</span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">{formatRp(nonCashToday)}</p>
          </div>
        </div>
      </section>
      <div ref={heroSentinelRef} aria-hidden="true" className="my-0! h-0" />

      {/* Perlu perhatian (1 baris, hanya bila ada); Progres & Strategi ada di /kasir/progres */}
      <KasirInsightPanel mode="attention" outletId={outlet.id} transactions={transactions} onOpenTx={(tx) => openReceipt(tx)} />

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
          {products.map((prod, pi) => {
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
                  <Image
                    src={mascotForProduct(prod)}
                    alt={`Ilustrasi ${prod.name}`}
                    width={40}
                    height={40}
                    style={{ "--i": pi } as React.CSSProperties}
                    className={`lk-rotate-in h-10 w-10 shrink-0 rounded-xl border object-cover ${
                      isOutflow ? "border-amber-200 dark:border-amber-500/30" : "border-[#00529C]/12 dark:border-white/12"
                    }`}
                  />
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

      {/* 3 catatan terbaru — judul menempel tepat di bawah header saat list digulir */}
      <div ref={recentStickyRef} aria-hidden="true" className="my-0! h-0" />
      <section className="space-y-2.5 pt-1">
        <div
          className={`sticky top-[calc(60px+env(safe-area-inset-top))] z-20 -mx-4 flex items-baseline justify-between px-4 py-2 transition-[background-color,box-shadow] duration-200 ease-out motion-reduce:transition-none sm:top-0 ${
            recentStuck
              ? "bg-[#eaf2fd]/95 shadow-[0_1px_0_rgba(15,23,42,0.06)] backdrop-blur-md dark:bg-[#081222]/95"
              : "bg-transparent"
          }`}
        >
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
                Klik tombol + di tengah bawah untuk langsung mencatat.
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
