"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  ReceiptText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import type { AuthUser, ListVoidRequestsResponse, OutletDto, ProductDto } from "@/types/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { CommandPalette } from "@/components/owner/CommandPalette";
import { OwnerContext } from "@/components/layout/OwnerContext";

interface OwnerShellProps {
  children: React.ReactNode;
}

const OWNER_NAV = [
  { href: "/owner/dashboard", label: "Ringkasan", icon: LayoutDashboard },
  { href: "/owner/transaksi", label: "Transaksi", icon: FileSpreadsheet },
  { href: "/owner/pembatalan", label: "Pembatalan", icon: ShieldCheck },
  { href: "/owner/pengeluaran", label: "Pengeluaran", icon: ReceiptText },
  { href: "/owner/pengaturan", label: "Pengaturan", icon: Settings },
] as const;

export function OwnerShell({ children }: OwnerShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [outlets, setOutlets] = useState<OutletDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingVoids, setPendingVoids] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const refreshPendingVoids = useCallback(() => {
    apiFetch<ListVoidRequestsResponse>("/api/v1/void-requests?status=PENDING&pageSize=1")
      .then((vr) => setPendingVoids(vr.counts.pendingCount))
      .catch(() => {});
  }, []);

  const refreshOutlets = useCallback(() => {
    Promise.all([
      apiFetch<OutletDto[]>("/api/v1/outlets"),
      apiFetch<ProductDto[]>("/api/v1/products?includeInactive=true"),
    ])
      .then(([oList, pList]) => {
        setOutlets(oList);
        setProducts(pList);
      })
      .catch(() => {});
  }, []);

  // Muat auth + master data SEKALI secara paralel di level layout (0 re-fetch saat pindah tab!)
  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ user: AuthUser }>("/api/v1/auth/me"),
      apiFetch<OutletDto[]>("/api/v1/outlets").catch(() => [] as OutletDto[]),
      apiFetch<ProductDto[]>("/api/v1/products?includeInactive=true").catch(() => [] as ProductDto[]),
      apiFetch<ListVoidRequestsResponse>("/api/v1/void-requests?status=PENDING&pageSize=1").catch(
        () => null
      ),
    ])
      .then(([meRes, oList, pList, vr]) => {
        if (!active) return;
        setUser(meRes.user);
        setOutlets(oList);
        setProducts(pList);
        if (vr) setPendingVoids(vr.counts.pendingCount);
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

    window.addEventListener("linkas:voids-updated", refreshPendingVoids);
    window.addEventListener("linkas:master-updated", refreshOutlets);
    return () => {
      active = false;
      window.removeEventListener("linkas:voids-updated", refreshPendingVoids);
      window.removeEventListener("linkas:master-updated", refreshOutlets);
    };
  }, [refreshOutlets, refreshPendingVoids, router]);

  // Shortcut ⌘K / Ctrl+K untuk Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  };

  const ctxValue = useMemo(
    () =>
      user
        ? {
            user,
            outlets,
            products,
            pendingVoids,
            refreshOutlets,
            refreshPendingVoids,
          }
        : null,
    [outlets, pendingVoids, products, refreshOutlets, refreshPendingVoids, user]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div
          className="h-14 animate-pulse rounded-2xl"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        />
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-3xl"
              style={{ backgroundColor: "var(--bg-subtle)" }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (!user || !ctxValue) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
        <ShieldAlert className="h-10 w-10" style={{ color: "var(--status-warning)" }} />
        <h1 className="mt-3 text-xl font-bold">Sesi belum aktif</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Silakan masuk menggunakan akun Owner Anda.
        </p>
        <Link href="/login" className="lk-btn-primary mt-5">
          Ke Halaman Masuk
        </Link>
      </main>
    );
  }

  // State 403: STAFF tidak boleh mengakses Portal Owner (docs/04 §4.5)
  if (user.role !== "OWNER") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
        <ShieldAlert className="h-10 w-10" style={{ color: "var(--status-danger)" }} />
        <h1 className="mt-3 text-xl font-bold">Halaman khusus Owner</h1>
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          Akun pegawai hanya memiliki akses ke Portal Kasir gerai Anda.
        </p>
        <Link href="/kasir" className="lk-btn-primary mt-5">
          Kembali ke Portal Kasir
        </Link>
      </main>
    );
  }

  return (
    <OwnerContext.Provider value={ctxValue}>
      <div className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col lg:flex-row lg:gap-6 lg:px-6 lg:py-6">
        {/* Desktop Floating Sidebar */}
        <aside
          aria-label="Navigasi portal Owner"
          className="hidden lg:sticky lg:top-6 lg:flex lg:h-[calc(100dvh-48px)] lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:rounded-3xl lg:border lg:p-5"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2 pb-4">
              <div>
                <BrandLogo size="sm" />
                <p className="mt-1 text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  Portal Owner · {outlets.length || 6} Gerai
                </p>
              </div>
              <ThemeToggle />
            </div>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="mb-4 flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-xs font-medium"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cari menu / gerai…</span>
              </span>
              <kbd
                className="tabular-rupiah rounded border px-1.5 py-0.5 text-[10px]"
                style={{ borderColor: "var(--border-strong)" }}
              >
                ⌘K
              </kbd>
            </button>

            <ul className="space-y-1.5">
              {OWNER_NAV.map((item) => {
                const Icon = item.icon;
                const active = pathname.startsWith(item.href);
                const showBadge = item.href === "/owner/pembatalan" && pendingVoids > 0;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? "var(--accent-primary-soft)" : "transparent",
                        color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                      }}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      {showBadge && (
                        <span
                          className="tabular-rupiah rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: "var(--accent-warm)" }}
                        >
                          {pendingVoids}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <div
            className="mt-6 rounded-2xl border p-3.5"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <span
              className="tabular-rupiah inline-block rounded-md px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-primary-soft)",
                color: "var(--accent-primary)",
              }}
            >
              {user.userCode}
            </span>
            <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug">{user.name}</p>
            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </aside>

        {/* Mobile Top Bar */}
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur-sm lg:hidden"
          style={{
            backgroundColor: "color-mix(in srgb, var(--bg-canvas) 92%, transparent)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold leading-tight">{user.name}</p>
              <p className="tabular-rupiah text-[11px]" style={{ color: "var(--text-muted)" }}>
                {user.userCode}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Cari menu atau gerai"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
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

        <main className="min-w-0 flex-1 px-4 pt-4 pb-24 lg:px-0 lg:pt-0 lg:pb-6">
          {children}
        </main>

        {/* Mobile 5-Tab Bottom Navigation */}
        <nav
          aria-label="Navigasi bawah portal Owner"
          className="fixed inset-x-0 bottom-0 z-30 border-t px-1 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <ul className="grid grid-cols-5 gap-0.5">
            {OWNER_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              const showBadge = item.href === "/owner/pembatalan" && pendingVoids > 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className="relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold"
                    style={{
                      backgroundColor: active ? "var(--accent-primary-soft)" : "transparent",
                      color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                    }}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                    {showBadge && (
                      <span
                        className="tabular-rupiah absolute top-1 right-2 rounded-full px-1.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: "var(--accent-warm)" }}
                      >
                        {pendingVoids}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

        <ConfirmDialog
          open={logoutOpen}
          title="Keluar dari LinKas?"
          description="Sesi Owner Anda di perangkat ini akan diakhiri."
          confirmLabel="Keluar"
          mascotSrc="/illustrations/logout.webp"
          destructive
          busy={loggingOut}
          onConfirm={handleLogout}
          onCancel={() => setLogoutOpen(false)}
        />
      </div>
    </OwnerContext.Provider>
  );
}
