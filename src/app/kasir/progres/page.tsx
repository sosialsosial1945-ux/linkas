"use client";

import { useKasirContext } from "@/components/layout/KasirContext";
import { KasirInsightPanel } from "@/components/kasir/KasirInsightPanel";

/** Halaman Progres & Strategi Kasir (dipisah dari beranda agar pencatatan transaksi tidak terganggu). */
export default function KasirProgresPage() {
  const { outlet, transactions, openReceipt } = useKasirContext();
  return (
    <>
      <div>
        <h1 className="font-display text-lg font-bold text-[#14253B] dark:text-white">Progres & Strategi</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Perkembangan gerai Anda dan saran persiapan dari data transaksi.</p>
      </div>
      <KasirInsightPanel outletId={outlet.id} transactions={transactions} onOpenTx={(tx) => openReceipt(tx)} />
    </>
  );
}
