"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Clock3,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
} from "lucide-react";
import { useKasirContext } from "@/components/layout/KasirContext";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { mascotForProduct } from "@/lib/mascots";
import { formatRupiah, formatWibDate } from "@/lib/utils";
import type { KasirTodaySummaryResponse } from "@/types/api";

export default function KasirHomePage() {
  const { user, products } = useKasirContext();
  const [summary, setSummary] = useState<KasirTodaySummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showAllProducts, setShowAllProducts] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const outletParam = user.outletId ? `?outletId=${user.outletId}` : "";
      const sumRes = await apiFetch<KasirTodaySummaryResponse>(
        `/api/v1/kasir/today-summary${outletParam}`
      );
      setSummary(sumRes);
    } catch (err) {
      setError(
        err instanceof LinkKasApiError
          ? err.message
          : "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
      );
    } finally {
      setLoading(false);
    }
  }, [user.outletId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const favoriteProducts = useMemo(
    () => products.filter((p) => p.isFavorite).slice(0, 8),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          ))}
        </div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div
        className="rounded-3xl border p-6 text-center"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div
          className="mx-auto mb-3 h-20 w-20 overflow-hidden rounded-2xl border"
          style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
        >
          <Image
            src="/illustrations/tanpa-internet.webp"
            alt="Ilustrasi gangguan koneksi LinKas"
            width={80}
            height={80}
            className="h-full w-full object-cover"
          />
        </div>
        <h1 className="text-lg font-bold">Gagal memuat ringkasan gerai</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          {error ?? "Muat ulang halaman atau coba lagi nanti, ya."}
        </p>
        <button type="button" onClick={loadData} className="lk-btn-primary mt-4">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Muat Ulang</span>
        </button>
      </div>
    );
  }

  const { ledger } = summary;
  const totalNonCash = ledger.nonCashTransfer + ledger.nonCashQris + ledger.nonCashDebitEdc;
  const repeatTpl = summary.lastPostedTxTemplate;

  return (
    <div className="space-y-4">
      {/* Banner Hold Cash CP-004 saat ada transaksi PENDING_VOID */}
      {ledger.pendingVoidCount > 0 && (
        <Link
          href="/kasir/riwayat?status=PENDING_VOID"
          className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs transition-opacity hover:opacity-95"
          style={{
            backgroundColor: "var(--status-warning-soft)",
            borderColor: "color-mix(in srgb, var(--status-warning) 35%, transparent)",
            color: "var(--status-warning)",
          }}
        >
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-snug font-semibold">
            {ledger.pendingVoidCount} transaksi ({formatRupiah(ledger.pendingVoidHeldAmount)}) ditahan — menunggu Owner.
          </p>
        </Link>
      )}

      {/* Kartu Ringkasan Hari Ini (BR-18: Uang Fisik Laci vs Non-Tunai) */}
      <section
        className="rounded-3xl border p-5 shadow-sm"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl border"
              style={{
                backgroundColor: "var(--bg-mascot-frame)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <Image
                src="/illustrations/catat-transaksi.webp"
                alt=""
                width={48}
                height={48}
                className="h-full w-full object-cover"
                priority
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                {formatWibDate(`${summary.businessDate}T12:00:00+07:00`)}
              </p>
              <h1 className="mt-0.5 truncate text-lg font-bold leading-snug">
                {summary.outletName}
              </h1>
            </div>
          </div>
          <button
            type="button"
            onClick={loadData}
            aria-label="Segarkan ringkasan"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              Kas fisik
            </p>
            <p className="tabular-rupiah mt-1 text-lg font-bold">
              {ledger.physicalCashNetDelta > 0 ? "+" : ""}
              {formatRupiah(ledger.physicalCashNetDelta)}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              <span className="inline-flex items-center gap-0.5">
                <ArrowDownLeft className="h-3 w-3" style={{ color: "var(--status-success)" }} aria-hidden="true" />
                {formatRupiah(ledger.physicalCashIn)}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <ArrowUpRight className="h-3 w-3" style={{ color: "var(--accent-warm)" }} aria-hidden="true" />
                {formatRupiah(ledger.physicalCashOut)}
              </span>
            </div>
          </div>

          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              Non-tunai
            </p>
            <p className="tabular-rupiah mt-1 text-lg font-bold">{formatRupiah(totalNonCash)}</p>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              {ledger.postedCount} trx · Laba {formatRupiah(ledger.grossProfit)}
            </p>
          </div>
        </div>

        {summary.openReceivableCount > 0 && (
          <Link
            href="/kasir/pengeluaran?tab=piutang"
            className="mt-3 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--accent-warm-soft)",
              borderColor: "color-mix(in srgb, var(--accent-warm) 30%, transparent)",
              color: "var(--accent-warm)",
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{summary.openReceivableCount} piutang aktif</span>
            </span>
            <span className="tabular-rupiah font-bold">
              {formatRupiah(summary.openReceivableRemaining)}
            </span>
          </Link>
        )}
      </section>

      {/* Tombol Cepat Ulangi Terakhir (US-003) */}
      {repeatTpl && (
        <Link
          href={`/kasir/transaksi-baru?productId=${repeatTpl.productId}&channel=${repeatTpl.channel}&paymentMethod=${repeatTpl.paymentMethod}`}
          className="flex min-h-[54px] items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors"
          style={{
            backgroundColor: "var(--accent-primary-soft)",
            borderColor: "color-mix(in srgb, var(--accent-primary) 30%, transparent)",
            color: "var(--accent-primary)",
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <Repeat2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight">Ulangi Terakhir</p>
              <p className="truncate text-xs opacity-90">
                {repeatTpl.productName} · {repeatTpl.channel.replace("_", " ")} ·{" "}
                {repeatTpl.paymentMethod.replace("_", " ")}
              </p>
            </div>
          </div>
          <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
        </Link>
      )}

      {/* Grid Produk Favorit (2 Kolom Mobile, Touch Target >= 72px) */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Transaksi cepat</h2>
          <button
            type="button"
            onClick={() => setShowAllProducts((v) => !v)}
            className="text-xs font-semibold underline-offset-2 hover:underline"
            style={{ color: "var(--accent-primary)" }}
          >
            {showAllProducts ? "Favorit" : `Semua (${products.length})`}
          </button>
        </div>

        {showAllProducts && (
          <div className="relative mb-3">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk…"
              aria-label="Cari produk"
              className="lk-input lk-input-search"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          {(showAllProducts ? filteredProducts : favoriteProducts).map((product) => (
            <Link
              key={product.id}
              href={`/kasir/transaksi-baru?productId=${product.id}`}
              className="flex min-h-[76px] items-center gap-2.5 rounded-2xl border p-3 transition-colors hover:border-[var(--accent-primary)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div
                className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border"
                style={{
                  backgroundColor: "var(--bg-mascot-frame)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <Image
                  src={mascotForProduct(product)}
                  alt=""
                  width={44}
                  height={44}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-xs font-bold leading-snug">
                  {product.name}
                </span>
                <p
                  className="mt-0.5 text-[11px] font-medium"
                  style={{
                    color:
                      product.cashFlowDirection === "OUTFLOW"
                        ? "var(--accent-warm)"
                        : "var(--accent-cyan)",
                  }}
                >
                  {product.cashFlowDirection === "OUTFLOW" ? "Kas keluar" : "Kas masuk"}
                </p>
              </div>
            </Link>
          ))}
        </div>

        {ledger.postedCount === 0 && (
          <div
            className="mt-4 flex items-center gap-3.5 rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div
              className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border"
              style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
            >
              <Image
                src="/illustrations/belum-ada-transaksi.webp"
                alt="Belum ada transaksi hari ini"
                width={56}
                height={56}
                className="h-full w-full object-cover"
              />
            </div>
            <div>
              <p className="text-sm font-semibold">Belum ada transaksi</p>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Pilih produk di atas untuk mulai mencatat.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
