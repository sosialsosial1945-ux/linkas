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
  Wallet,
} from "lucide-react";
import { KasirShell } from "@/components/layout/KasirShell";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate } from "@/lib/utils";
import type { AuthUser, KasirTodaySummaryResponse, ProductDto } from "@/types/api";

function KasirHomeContent({ user }: { user: AuthUser }) {
  const [summary, setSummary] = useState<KasirTodaySummaryResponse | null>(null);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showAllProducts, setShowAllProducts] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const outletParam = user.outletId ? `?outletId=${user.outletId}` : "";
      const [sumRes, prodRes] = await Promise.all([
        apiFetch<KasirTodaySummaryResponse>(`/api/v1/kasir/today-summary${outletParam}`),
        apiFetch<ProductDto[]>("/api/v1/products"),
      ]);
      setSummary(sumRes);
      setProducts(prodRes);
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
            src="/illustrations/tidak-ada-internet.webp"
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
          className="flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm transition-opacity hover:opacity-95"
          style={{
            backgroundColor: "var(--status-warning-soft)",
            borderColor: "color-mix(in srgb, var(--status-warning) 35%, transparent)",
            color: "var(--status-warning)",
          }}
        >
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-snug font-medium">
            {ledger.pendingVoidCount} transaksi ({formatRupiah(ledger.pendingVoidHeldAmount)}) sedang
            ditahan menunggu persetujuan Owner.
          </p>
        </Link>
      )}

      {/* Kartu Ringkasan Hari Ini (BR-18: Uang Fisik Laci vs Non-Tunai) */}
      <section
        className="rounded-3xl border p-5 shadow-sm"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              Ringkasan hari ini · {formatWibDate(`${summary.businessDate}T12:00:00+07:00`)}
            </p>
            <h1 className="mt-1 text-xl font-bold leading-snug">{summary.outletName}</h1>
          </div>
          <button
            type="button"
            onClick={loadData}
            aria-label="Segarkan ringkasan hari ini"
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
              Arus uang fisik laci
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
              Total non-tunai
            </p>
            <p className="tabular-rupiah mt-1 text-lg font-bold">{formatRupiah(totalNonCash)}</p>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              {ledger.postedCount} transaksi aktif · Laba {formatRupiah(ledger.grossProfit)}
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
              <span>
                {summary.openReceivableCount} catatan uang belum kembali
              </span>
            </span>
            <span className="tabular-rupiah font-bold">
              {formatRupiah(summary.openReceivableRemaining)}
            </span>
          </Link>
        )}
      </section>

      {/* Tombol Cepat "Sama Seperti Tadi" (US-003) */}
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
              <p className="text-sm font-bold leading-tight">Sama Seperti Tadi</p>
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
          <h2 className="text-base font-bold">Catat transaksi cepat</h2>
          <button
            type="button"
            onClick={() => setShowAllProducts((v) => !v)}
            className="text-xs font-semibold underline-offset-2 hover:underline"
            style={{ color: "var(--accent-primary)" }}
          >
            {showAllProducts ? "Lihat Favorit" : `Semua Produk (${products.length})`}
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
              placeholder="Cari produk BRILink, PPOB, atau pulsa…"
              aria-label="Cari produk"
              className="lk-input pl-10"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          {(showAllProducts ? filteredProducts : favoriteProducts).map((product) => (
            <Link
              key={product.id}
              href={`/kasir/transaksi-baru?productId=${product.id}`}
              className="flex min-h-[76px] flex-col justify-between rounded-2xl border p-3.5 transition-colors hover:border-[var(--accent-primary)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-start justify-between gap-1.5">
                <span className="text-sm font-bold leading-snug">{product.name}</span>
                <Wallet
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{
                    color:
                      product.cashFlowDirection === "OUTFLOW"
                        ? "var(--accent-warm)"
                        : "var(--accent-primary)",
                  }}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                {product.cashFlowDirection === "OUTFLOW" ? "Tunai keluar laci" : "Masuk kas / non-tunai"}
              </p>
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
              <p className="text-sm font-semibold">Belum ada transaksi hari ini</p>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                Ketuk salah satu produk favorit di atas untuk mencatat transaksi pertama Anda.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function KasirHomePage() {
  return <KasirShell>{(user) => <KasirHomeContent user={user} />}</KasirShell>;
}
