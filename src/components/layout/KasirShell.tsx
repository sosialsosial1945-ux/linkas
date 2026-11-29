"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { HandCoins, History, Home, LogOut, Plus, Receipt, ShieldAlert } from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import type { AuthUser, ProductDto } from "@/types/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { KasirContext } from "@/components/layout/KasirContext";

interface KasirShellProps {
  children: React.ReactNode;
}

export function KasirShell({ children }: KasirShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Muat auth + produk SEKALI secara paralel di level layout (0 re-fetch saat pindah tab!)
  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ user: AuthUser }>("/api/v1/auth/me"),
      apiFetch<ProductDto[]>("/api/v1/products").catch(() => [] as ProductDto[]),
    ])
      .then(([meRes, prodList]) => {
        if (!active) return;
        setUser(meRes.user);
        setProducts(prodList);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof LinkKasApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  };

  const ctxValue = useMemo(
    () => (user ? { user, products } : null),
    [products, user]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-lg px-4 py-6">
        <div
          className="h-16 animate-pulse rounded-2xl"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        />
        <div
          className="mt-4 h-36 animate-pulse rounded-3xl"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        />
      </div>
    );
  }

  if (!user || !ctxValue) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
        <ShieldAlert className="h-10 w-10" style={{ color: "var(--status-warning)" }} />
        <h1 className="mt-3 text-xl font-bold">Sesi belum aktif</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Silakan masuk menggunakan kode pengguna dan PIN Anda.
        </p>
        <Link href="/login" className="lk-btn-primary mt-5">
          Ke Halaman Masuk
        </Link>
      </main>
    );
  }

  const isHome = pathname === "/kasir";
  const isRiwayat = pathname.startsWith("/kasir/riwayat");
  const isTransaksiBaru = pathname.startsWith("/kasir/transaksi-baru");
  const isPengeluaranPage = pathname.startsWith("/kasir/pengeluaran");
  const isPiutangTab = isPengeluaranPage && searchParams.get("tab") === "piutang";
  const isBiayaTab = isPengeluaranPage && !isPiutangTab;

  return (
    <KasirContext.Provider value={ctxValue}>
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col pb-24">
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-2.5 border-b px-4 py-2.5 backdrop-blur-sm"
          style={{
            backgroundColor: "color-mix(in srgb, var(--bg-canvas) 92%, transparent)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold leading-tight">
                {user.outletName ?? "Portal Kasir"}
              </p>
              <p className="mt-0.5 truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                <span className="tabular-rupiah font-semibold">{user.userCode}</span> · {user.name}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              aria-label="Keluar dari LinKas"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-4">{children}</main>

        {/* Bottom Nav 5 Slot dengan Tombol Utama `+` (Catat Transaksi) di Tengah */}
        <nav
          aria-label="Navigasi portal pegawai"
          className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg border-t px-1.5 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <ul className="grid grid-cols-5 items-end gap-0.5">
            <li>
              <Link
                href="/kasir"
                aria-current={isHome ? "page" : undefined}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: isHome ? "var(--accent-primary-soft)" : "transparent",
                  color: isHome ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>Beranda</span>
              </Link>
            </li>
            <li>
              <Link
                href="/kasir/riwayat"
                aria-current={isRiwayat ? "page" : undefined}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: isRiwayat ? "var(--accent-primary-soft)" : "transparent",
                  color: isRiwayat ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                <History className="h-4 w-4" aria-hidden="true" />
                <span>Riwayat</span>
              </Link>
            </li>

            {/* Tombol Utama Tengah: Catat Transaksi Baru */}
            <li className="flex flex-col items-center">
              <Link
                href="/kasir/transaksi-baru"
                aria-label="Catat transaksi baru"
                aria-current={isTransaksiBaru ? "page" : undefined}
                className="-mt-6 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg transition-transform active:scale-95"
                style={{
                  background: isTransaksiBaru
                    ? "linear-gradient(135deg, #D96B1F 0%, #F2994A 100%)"
                    : "linear-gradient(135deg, #164476 0%, #1D5693 60%, #158FAD 100%)",
                  boxShadow: "0 8px 20px color-mix(in srgb, var(--accent-primary) 38%, transparent)",
                  border: "3px solid var(--bg-surface)",
                }}
              >
                <Plus className="h-6 w-6 stroke-[2.6]" aria-hidden="true" />
              </Link>
              <span
                className="mt-0.5 text-[10px] font-bold"
                style={{
                  color: isTransaksiBaru ? "var(--accent-warm)" : "var(--accent-primary)",
                }}
              >
                Catat
              </span>
            </li>

            <li>
              <Link
                href="/kasir/pengeluaran"
                aria-current={isBiayaTab ? "page" : undefined}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: isBiayaTab ? "var(--accent-primary-soft)" : "transparent",
                  color: isBiayaTab ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>Biaya</span>
              </Link>
            </li>
            <li>
              <Link
                href="/kasir/pengeluaran?tab=piutang"
                aria-current={isPiutangTab ? "page" : undefined}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: isPiutangTab ? "var(--accent-primary-soft)" : "transparent",
                  color: isPiutangTab ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                <HandCoins className="h-4 w-4" aria-hidden="true" />
                <span>Piutang</span>
              </Link>
            </li>
          </ul>
        </nav>

        <ConfirmDialog
          open={logoutOpen}
          title="Keluar dari LinKas?"
          description="Sesi Anda di perangkat ini akan diakhiri."
          confirmLabel="Keluar"
          mascotSrc="/illustrations/logout.webp"
          destructive
          busy={loggingOut}
          onConfirm={handleLogout}
          onCancel={() => setLogoutOpen(false)}
        />
      </div>
    </KasirContext.Provider>
  );
}
