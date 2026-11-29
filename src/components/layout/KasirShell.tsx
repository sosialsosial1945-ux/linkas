"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { History, Home, LogOut, Receipt, ShieldAlert } from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import type { AuthUser } from "@/types/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

interface KasirShellProps {
  children: (user: AuthUser) => React.ReactNode;
}

const KASIR_NAV = [
  { href: "/kasir", label: "Beranda", icon: Home },
  { href: "/kasir/riwayat", label: "Riwayat", icon: History },
  { href: "/kasir/pengeluaran", label: "Pengeluaran", icon: Receipt },
] as const;

export function KasirShell({ children }: KasirShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ user: AuthUser }>("/api/v1/auth/me")
      .then((res) => {
        if (!active) return;
        setUser(res.user);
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

  if (!user) {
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

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col pb-24">
      <header
        className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur-sm"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-canvas) 90%, transparent)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="tabular-rupiah shrink-0 rounded-lg px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-primary-soft)",
                color: "var(--accent-primary)",
              }}
            >
              {user.userCode}
            </span>
            <p className="truncate text-sm font-semibold">{user.outletName ?? "Portal Kasir"}</p>
          </div>
          <p className="mt-0.5 truncate text-xs" style={{ color: "var(--text-secondary)" }}>
            {user.name}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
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

      <main className="flex-1 px-4 py-4">{children(user)}</main>

      <nav
        aria-label="Navigasi portal pegawai"
        className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg border-t px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <ul className="grid grid-cols-3 gap-1">
          {KASIR_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/kasir"
                ? pathname === "/kasir" || pathname.startsWith("/kasir/transaksi")
                : pathname.startsWith(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? "var(--accent-primary-soft)" : "transparent",
                    color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                  }}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <ConfirmDialog
        open={logoutOpen}
        title="Keluar dari LinKas?"
        description="Sesi Anda di perangkat ini akan diakhiri. Anda perlu memasukkan kode pengguna dan PIN saat masuk lagi."
        confirmLabel="Keluar"
        destructive
        busy={loggingOut}
        onConfirm={handleLogout}
        onCancel={() => setLogoutOpen(false)}
      />
    </div>
  );
}
