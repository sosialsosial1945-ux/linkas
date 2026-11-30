"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePastTop, type HeaderPin } from "@/components/linkas/ScrollEffects";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  Copy,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Store,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { useColorScheme } from "@/lib/linkas/theme";
import { todayBusinessDate, type DateRangeKey } from "@/lib/linkas/owner-range";
import type { AuthUser, ListVoidRequestsResponse, OutletDto, ProductDto, TransactionDto } from "@/types/api";
import { LinkasBrandLogo } from "@/components/linkas/LinkasBrand";
import { LinkasReceiptModal, toReceiptTx, type VoidNoteMap } from "@/components/linkas/LinkasReceiptModal";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { OwnerContext, type OwnerContextValue } from "@/components/layout/OwnerContext";

const NAV_ITEMS = [
  { href: "/owner/dashboard", label: "Ringkasan", Icon: LayoutDashboard },
  { href: "/owner/transaksi", label: "Transaksi", Icon: Receipt },
  { href: "/owner/gerai-penjaga", label: "Gerai & Penjaga", Icon: Store },
  { href: "/owner/pengeluaran", label: "Pengeluaran & Piutang", Icon: Wallet },
  { href: "/owner/pembatalan", label: "Transaksi Dibatalkan", Icon: ShieldCheck },
  { href: "/owner/pengaturan", label: "Pengaturan", Icon: Settings },
] as const;

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const second = parts[1]?.[0] ?? "";
  return (first + second).toUpperCase() || "OW";
}

/**
 * Cangkang portal Owner — port 1:1 `LinkasOwnerView` prototype RapiUI:
 * sidebar kaca 240px, drawer di HP, header pencarian cepat + lonceng + tema +
 * chip pengguna, kartu "Portal Kasir Mobile". Halaman menjadi route Next.
 */
export function OwnerShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { isDark, toggle: toggleTheme } = useColorScheme();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [outlets, setOutlets] = useState<OutletDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [pendingVoids, setPendingVoids] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayBusinessDate());
  const [dateRange, setDateRange] = useState<DateRangeKey>("hari");
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastId = useRef(0);
  const [receipt, setReceipt] = useState<{ tx: TransactionDto; notes?: VoidNoteMap } | null>(null);

  const notify = useCallback((message: string, tone: ToastNotice["tone"] = "success") => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone, message });
  }, []);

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

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ user: AuthUser }>("/api/v1/auth/me"),
      apiFetch<OutletDto[]>("/api/v1/outlets").catch(() => [] as OutletDto[]),
      apiFetch<ProductDto[]>("/api/v1/products?includeInactive=true").catch(() => [] as ProductDto[]),
      apiFetch<ListVoidRequestsResponse>("/api/v1/void-requests?status=PENDING&pageSize=1").catch(() => null),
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

  const handleLogout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  };

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;
    setMobileNavOpen(false);
    if (q.includes("batal")) router.push("/owner/pembatalan");
    else if (q.includes("gerai") || q.includes("penjaga") || q.includes("pegawai") || q.includes("kasir"))
      router.push("/owner/gerai-penjaga");
    else if (q.includes("tarif") || q.includes("pin") || q.includes("atur")) router.push("/owner/pengaturan");
    else if (q.includes("piutang") || q.includes("keluar") || q.includes("biaya")) router.push("/owner/pengeluaran");
    else router.push(`/owner/transaksi?q=${encodeURIComponent(quickSearch.trim())}`);
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/kasir`);
    } catch {
      // abaikan bila clipboard tidak tersedia
    }
    setCopiedLink(true);
    notify("Tautan portal kasir disalin.", "info");
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const openReceipt = useCallback((tx: TransactionDto, notes?: VoidNoteMap) => setReceipt({ tx, notes }), []);

  // Header sticky: transparan di posisi awal, tembus pandang saat mulai digulir,
  // solid + ringkasan setelah halaman melaporkan kartu saldo terlewati (IntersectionObserver).
  const [headerPin, setHeaderPin] = useState<HeaderPin | null>(null);
  const [topSentinelRef, scrolled] = usePastTop(0);
  const headerSolid = headerPin ? headerPin.solid : scrolled;

  const ctxValue = useMemo<OwnerContextValue | null>(
    () =>
      user
        ? {
            user,
            outlets,
            products,
            pendingVoids,
            refreshOutlets,
            refreshPendingVoids,
            selectedDate,
            setSelectedDate,
            dateRange,
            setDateRange,
            notify,
            openReceipt,
            setHeaderPin,
          }
        : null,
    [dateRange, notify, openReceipt, outlets, pendingVoids, products, refreshOutlets, refreshPendingVoids, selectedDate, user, setHeaderPin]
  );

  if (loading) {
    return (
      <div className="linkas-owner-bg flex min-h-screen">
        <aside className="hidden w-[240px] shrink-0 border-r border-slate-200/70 bg-white/80 lg:block dark:border-white/8 dark:bg-[#0B1528]/82" />
        <div className="flex-1 space-y-5 p-6">
          <div className="h-16 animate-pulse rounded-2xl bg-white/70 dark:bg-white/10" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-2xl bg-white/70 dark:bg-white/10" />
            ))}
          </div>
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

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <LinkasBrandLogo variant="banner" size="sm" priority />
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Tutup menu"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Menu Owner" className="space-y-1">
          {NAV_ITEMS.map(({ href, label, Icon }) => {
            const active = pathname.startsWith(href);
            const badge = href === "/owner/pembatalan" && pendingVoids > 0 ? pendingVoids : undefined;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileNavOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition-all ${
                  active
                    ? "bg-gradient-to-r from-[#00529C] to-[#0277BD] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(0,82,156,0.45)]"
                    : "font-medium text-slate-600 hover:bg-[#00529C]/[0.07] hover:text-[#00529C] dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-slate-400"}`} />
                  <span className="truncate">{label}</span>
                </span>
                {badge !== undefined && (
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
        <div className="space-y-2 rounded-xl border border-slate-200/70 bg-slate-50 p-3 dark:border-slate-700/60 dark:bg-slate-800/60">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Portal Kasir Mobile</p>
            <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">{outlets.length} Gerai</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => router.push("/kasir")}
              className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-[#00529C] transition-colors hover:border-[#00529C] dark:border-slate-700 dark:bg-[#111827] dark:text-[#60B2FF]"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Buka Kasir</span>
            </button>
            <button
              type="button"
              onClick={handleCopyPortalLink}
              title="Salin tautan portal"
              aria-label="Salin tautan portal"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#00529C] dark:border-slate-700 dark:bg-[#111827] dark:hover:text-[#60B2FF]"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <OwnerContext.Provider value={ctxValue}>
      <div className="linkas-owner-bg flex min-h-screen text-slate-900 dark:text-slate-100">
        <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 border-r border-slate-200/70 bg-white/80 backdrop-blur-xl lg:block dark:border-white/8 dark:bg-[#0B1528]/82">
          {sidebarContent}
        </aside>

        {mobileNavOpen && (
          <div onClick={() => setMobileNavOpen(false)} className="fixed inset-0 z-50 flex bg-slate-950/50 backdrop-blur-xs lg:hidden">
            <aside
              onClick={(e) => e.stopPropagation()}
              className="h-full w-72 max-w-[85vw] border-r border-slate-200 bg-white/95 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0B1528]/95"
            >
              {sidebarContent}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={topSentinelRef} aria-hidden="true" className="h-px -mb-px" />
          <header
            className={`sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b px-4 sm:px-6 lg:px-8 transition-[background-color,border-color,box-shadow] duration-200 ease-out motion-reduce:transition-none ${
              headerSolid
                ? "border-slate-200/80 bg-white shadow-[0_1px_10px_-2px_rgba(15,23,42,0.08)] dark:border-white/10 dark:bg-[#0B1528]"
                : scrolled
                  ? "border-transparent bg-white/70 backdrop-blur-xl dark:bg-[#0B1528]/70"
                  : "border-transparent bg-transparent"
            }`}
          >
            <div className="flex min-w-0 max-w-md flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Buka menu navigasi"
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 text-slate-700 lg:hidden dark:border-slate-700 dark:text-white"
              >
                <Menu className="h-4 w-4" />
              </button>

              <form onSubmit={handleQuickSearchSubmit} className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Cari transaksi, bank (BCA/BRI), GoPay, gerai…"
                  className="h-9 w-full rounded-xl border border-slate-200/80 bg-slate-50 pr-4 pl-10 text-xs text-slate-900 transition-colors placeholder:text-slate-400 focus:border-[#00529C] focus:bg-white sm:text-sm dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-white dark:focus:border-[#60B2FF] dark:focus:bg-slate-900"
                />
              </form>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {headerPin?.summaryValue && (
                <div
                  aria-hidden={!headerSolid}
                  className={`hidden min-w-[132px] text-right leading-tight transition-opacity duration-200 ease-out motion-reduce:transition-none md:block ${
                    headerSolid ? "opacity-100" : "opacity-0"
                  }`}
                >
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">{headerPin.summaryLabel}</p>
                  <p className="font-mono text-sm font-bold text-[#15803D] tabular-nums dark:text-emerald-400">{headerPin.summaryValue}</p>
                </div>
              )}
              <Link
                href="/owner/pembatalan"
                aria-label="Notifikasi transaksi dibatalkan"
                title="Transaksi dibatalkan menunggu"
                className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {pendingVoids > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#111827]" />
                )}
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[#00529C] transition-colors hover:bg-[#EBF4FC] dark:text-[#60B2FF] dark:hover:bg-slate-800"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="hidden items-center gap-2.5 border-l border-slate-200 pl-2 sm:flex dark:border-slate-800">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#EBF4FC] text-xs font-bold text-[#00529C] dark:bg-[#00529C]/30 dark:text-[#60B2FF]">
                  {initialsOf(user.name)}
                </span>
                <div className="leading-tight">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{user.name}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Owner · {user.userCode}</p>
                </div>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        </div>

        {receipt && (
          <LinkasReceiptModal
            tx={toReceiptTx(receipt.tx, receipt.notes)}
            onClose={() => setReceipt(null)}
            onNotify={(m) => notify(m, "info")}
          />
        )}
      </div>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </OwnerContext.Provider>
  );
}
