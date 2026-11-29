"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  LockOpen,
  Plus,
  Power,
  RefreshCw,
  Star,
  UserX,
} from "lucide-react";
import { OwnerShell } from "@/components/layout/OwnerShell";
import { TariffEditorPanel } from "@/components/owner/TariffEditorPanel";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import type {
  AuthUser,
  CashFlowDirection,
  ListAuditLogsResponse,
  OutletDto,
  ProductDto,
  UserListItemDto,
  UserRole,
} from "@/types/api";

type SettingsTab = "gerai" | "pegawai" | "produk" | "tarif" | "audit";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "gerai", label: "Gerai" },
  { id: "pegawai", label: "Pegawai & ID" },
  { id: "produk", label: "Produk" },
  { id: "tarif", label: "Tarif 3 Mode" },
  { id: "audit", label: "Audit Log" },
];

const PRODUCT_CATEGORIES = [
  { value: "PERBANKAN", label: "Perbankan" },
  { value: "EWALLET", label: "E-Wallet" },
  { value: "EMONEY", label: "E-Money / Tol" },
  { value: "TAGIHAN_PPOB", label: "Tagihan & PPOB" },
  { value: "ANGSURAN", label: "Angsuran" },
  { value: "PULSA_DATA", label: "Pulsa & Data" },
  { value: "VOUCHER_ACC", label: "Voucher & Aksesoris" },
  { value: "LAINNYA", label: "Lainnya" },
] as const;

const AUDIT_ENTITIES = [
  { value: "", label: "Semua entitas" },
  { value: "transactions", label: "Transaksi" },
  { value: "void_requests", label: "Persetujuan Batal" },
  { value: "expenses", label: "Pengeluaran" },
  { value: "receivables", label: "Uang Belum Kembali" },
  { value: "outlets", label: "Gerai" },
  { value: "users", label: "Akun Pengguna" },
  { value: "products", label: "Produk" },
  { value: "profit_rules", label: "Aturan Tarif" },
] as const;

function parseDigits(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Math.min(100_000_000, Number.parseInt(digits, 10)) : 0;
}

function formatInputDigits(n: number): string {
  return n ? n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function PengaturanContent({ currentUser }: { currentUser: AuthUser }) {
  const [tab, setTab] = useState<SettingsTab>("gerai");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  const resetTitleId = useId();
  const resetDialogRef = useRef<HTMLDialogElement>(null);

  const [outlets, setOutlets] = useState<OutletDto[]>([]);
  const [users, setUsers] = useState<UserListItemDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<ListAuditLogsResponse | null>(null);
  const [auditEntity, setAuditEntity] = useState("");
  const [auditPage, setAuditPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Form Gerai baru
  const [oCode, setOCode] = useState("");
  const [oName, setOName] = useState("");
  const [oAddress, setOAddress] = useState("");
  const [oBusy, setOBusy] = useState(false);
  const [oError, setOError] = useState<string | null>(null);

  // Form Pegawai baru
  const [uCode, setUCode] = useState("");
  const [uName, setUName] = useState("");
  const [uRole, setURole] = useState<UserRole>("STAFF");
  const [uOutletId, setUOutletId] = useState("");
  const [uSecret, setUSecret] = useState("");
  const [uBusy, setUBusy] = useState(false);
  const [uError, setUError] = useState<string | null>(null);

  // Offboarding ConfirmDialog (CP-022) & Reset PIN Dialog
  const [deactivateTarget, setDeactivateTarget] = useState<UserListItemDto | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserListItemDto | null>(null);
  const [newSecret, setNewSecret] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Form Produk baru
  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pCat, setPCat] = useState("PERBANKAN");
  const [pDir, setPDir] = useState<CashFlowDirection>("INFLOW");
  const [pCost, setPCost] = useState(0);
  const [pFav, setPFav] = useState(false);
  const [pBusy, setPBusy] = useState(false);
  const [pError, setPError] = useState<string | null>(null);

  const notify = useCallback((tone: "success" | "error" | "info", message: string) => {
    setToast({ id: Date.now(), tone, message });
  }, []);

  const loadMaster = useCallback(async () => {
    setLoading(true);
    try {
      const [oList, uList, pList] = await Promise.all([
        apiFetch<OutletDto[]>("/api/v1/outlets"),
        apiFetch<UserListItemDto[]>("/api/v1/users"),
        apiFetch<ProductDto[]>("/api/v1/products?includeInactive=true"),
      ]);
      setOutlets(oList);
      setUsers(uList);
      setProducts(pList);
      const firstActive = oList.find((o) => o.isActive);
      if (firstActive) setUOutletId((curr) => curr || firstActive.id);
    } catch (err) {
      notify(
        "error",
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal memuat data master. Muat ulang halaman, ya."
      );
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const loadAudit = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        page: String(auditPage),
        pageSize: "25",
      });
      if (auditEntity) params.set("entityType", auditEntity);
      const res = await apiFetch<ListAuditLogsResponse>(
        `/api/v1/audit-logs?${params.toString()}`
      );
      setAuditLogs(res);
    } catch (err) {
      notify(
        "error",
        err instanceof LinkKasApiError ? err.message : "Gagal memuat audit log."
      );
    }
  }, [auditEntity, auditPage, notify]);

  useEffect(() => {
    void loadMaster();
  }, [loadMaster]);

  useEffect(() => {
    if (tab === "audit") {
      void loadAudit();
    }
  }, [loadAudit, tab]);

  useEffect(() => {
    const d = resetDialogRef.current;
    if (!d) return;
    if (resetTarget && !d.open) d.showModal();
    else if (!resetTarget && d.open) d.close();
  }, [resetTarget]);

  const selectTab = (next: SettingsTab, idx?: number) => {
    setTab(next);
    if (typeof idx === "number") {
      tabRefs.current[idx]?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
      tabRefs.current[idx]?.focus();
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (currentIdx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = TABS[nextIdx];
      if (targetTab) {
        selectTab(targetTab.id, nextIdx);
      }
    }
  };

  // --- Handlers: Gerai ---
  const handleCreateOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    setOError(null);
    setOBusy(true);
    try {
      await apiFetch("/api/v1/outlets", {
        method: "POST",
        body: {
          code: oCode.trim().toUpperCase(),
          name: oName.trim(),
          address: oAddress.trim() || undefined,
          timezone: "Asia/Jakarta",
        },
      });
      setOCode("");
      setOName("");
      setOAddress("");
      notify("success", "Gerai baru berhasil ditambahkan.");
      await loadMaster();
    } catch (err) {
      setOError(err instanceof LinkKasApiError ? err.message : "Gagal menambahkan gerai.");
    } finally {
      setOBusy(false);
    }
  };

  const handleToggleOutlet = async (o: OutletDto) => {
    try {
      await apiFetch(`/api/v1/outlets/${o.id}`, {
        method: "PATCH",
        body: { isActive: !o.isActive },
      });
      notify("success", o.isActive ? `Gerai ${o.code} dinonaktifkan.` : `Gerai ${o.code} diaktifkan kembali.`);
      await loadMaster();
    } catch (err) {
      notify("error", err instanceof LinkKasApiError ? err.message : "Gagal mengubah status gerai.");
    }
  };

  // --- Handlers: Pegawai & ID ---
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUError(null);
    setUBusy(true);
    try {
      await apiFetch("/api/v1/users", {
        method: "POST",
        body: {
          userCode: uCode.trim().toUpperCase(),
          name: uName.trim(),
          role: uRole,
          outletId: uRole === "STAFF" ? uOutletId || null : null,
          secret: uSecret.trim(),
        },
      });
      setUCode("");
      setUName("");
      setUSecret("");
      notify("success", "Akun pengguna berhasil dibuat.");
      await loadMaster();
    } catch (err) {
      setUError(err instanceof LinkKasApiError ? err.message : "Gagal membuat akun pengguna.");
    } finally {
      setUBusy(false);
    }
  };

  const handleDeactivateUser = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      const res = await apiFetch<{ revokedSessions: number }>(
        `/api/v1/users/${deactivateTarget.id}/deactivate`,
        { method: "POST" }
      );
      notify(
        "success",
        `Akun ${deactivateTarget.userCode} dinonaktifkan (${res.revokedSessions} sesi dicabut).`
      );
      setDeactivateTarget(null);
      await loadMaster();
    } catch (err) {
      notify("error", err instanceof LinkKasApiError ? err.message : "Gagal menonaktifkan akun.");
    } finally {
      setDeactivating(false);
    }
  };

  const handleReactivateOrUnlock = async (u: UserListItemDto, mode: "unlock" | "activate") => {
    try {
      await apiFetch(`/api/v1/users/${u.id}`, {
        method: "PATCH",
        body: mode === "unlock" ? { unlockAccount: true } : { isActive: true },
      });
      notify(
        "success",
        mode === "unlock"
          ? `Kunci masuk akun ${u.userCode} berhasil dibuka.`
          : `Akun ${u.userCode} diaktifkan kembali.`
      );
      await loadMaster();
    } catch (err) {
      notify("error", err instanceof LinkKasApiError ? err.message : "Gagal memperbarui akun.");
    }
  };

  const handleResetSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetBusy(true);
    setResetError(null);
    try {
      await apiFetch(`/api/v1/users/${resetTarget.id}`, {
        method: "PATCH",
        body: { resetSecret: newSecret.trim() },
      });
      if (resetDialogRef.current) resetDialogRef.current.returnValue = "";
      notify(
        "success",
        `PIN / sandi akun ${resetTarget.userCode} diperbarui dan sesi lama otomatis keluar.`
      );
      setResetTarget(null);
      setNewSecret("");
      await loadMaster();
    } catch (err) {
      setResetError(err instanceof LinkKasApiError ? err.message : "Gagal mereset PIN / sandi.");
    } finally {
      setResetBusy(false);
    }
  };

  // --- Handlers: Produk ---
  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setPError(null);
    setPBusy(true);
    try {
      await apiFetch("/api/v1/products", {
        method: "POST",
        body: {
          code: pCode.trim().toUpperCase(),
          name: pName.trim(),
          category: pCat,
          cashFlowDirection: pDir,
          defaultCostAmount: pCost,
          isFavorite: pFav,
        },
      });
      setPCode("");
      setPName("");
      setPCost(0);
      setPFav(false);
      notify("success", "Produk layanan baru berhasil ditambahkan.");
      await loadMaster();
    } catch (err) {
      setPError(err instanceof LinkKasApiError ? err.message : "Gagal menambahkan produk.");
    } finally {
      setPBusy(false);
    }
  };

  const handleToggleProduct = async (
    p: ProductDto,
    field: "isActive" | "isFavorite"
  ) => {
    try {
      await apiFetch(`/api/v1/products/${p.id}`, {
        method: "PATCH",
        body: { [field]: !p[field] },
      });
      notify("success", `Produk ${p.name} berhasil diperbarui.`);
      await loadMaster();
    } catch (err) {
      notify("error", err instanceof LinkKasApiError ? err.message : "Gagal memperbarui produk.");
    }
  };

  const auditTotalPages = auditLogs
    ? Math.max(1, Math.ceil(auditLogs.meta.total / auditLogs.meta.pageSize))
    : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            Pengaturan master tanpa perlu ubah kode
          </p>
          <h1 className="mt-0.5 text-2xl font-bold leading-tight">
            Pengaturan gerai, pegawai, tarif &amp; audit
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadMaster();
            if (tab === "audit") void loadAudit();
          }}
          aria-label="Muat ulang pengaturan"
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Single-Row Horizontally Scrollable 5-Tab Bar (modern-web-guidance: tabs) */}
      <div role="tablist" aria-label="Menu pengaturan master LinKas" className="lk-tablist">
        {TABS.map((t, idx) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`${baseId}-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`${baseId}-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
            onClick={() => selectTab(t.id)}
            className="lk-tab"
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: GERAI */}
      {tab === "gerai" && (
        <div
          id={`${baseId}-panel-gerai`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-gerai`}
          className="grid grid-cols-1 gap-5 lg:grid-cols-3"
        >
          <section
            className="rounded-3xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h2 className="text-base font-bold">Tambah gerai baru</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Siap untuk pengembangan hingga 20+ gerai BRILink.
            </p>
            {oError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{oError}</span>
              </div>
            )}
            <form onSubmit={handleCreateOutlet} className="mt-4 space-y-3">
              <div>
                <label htmlFor="o-code" className="mb-1 block text-xs font-semibold">
                  Kode gerai
                </label>
                <input
                  id="o-code"
                  type="text"
                  required
                  maxLength={16}
                  value={oCode}
                  onChange={(e) => setOCode(e.target.value)}
                  placeholder="Contoh: G7"
                  className="lk-input tabular-rupiah uppercase"
                />
              </div>
              <div>
                <label htmlFor="o-name" className="mb-1 block text-xs font-semibold">
                  Nama gerai
                </label>
                <input
                  id="o-name"
                  type="text"
                  required
                  maxLength={100}
                  value={oName}
                  onChange={(e) => setOName(e.target.value)}
                  placeholder="Contoh: Gerai Pasar Baru"
                  className="lk-input"
                />
              </div>
              <div>
                <label htmlFor="o-addr" className="mb-1 block text-xs font-semibold">
                  Alamat singkat (opsional)
                </label>
                <input
                  id="o-addr"
                  type="text"
                  maxLength={200}
                  value={oAddress}
                  onChange={(e) => setOAddress(e.target.value)}
                  placeholder="Contoh: Jl. Merdeka No. 14"
                  className="lk-input"
                />
              </div>
              <button type="submit" disabled={oBusy} className="lk-btn-primary w-full">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{oBusy ? "Menyimpan…" : "Tambah Gerai"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-3 lg:col-span-2">
            <h2 id={`${baseId}-cap-gerai`} className="text-sm font-bold">
              Daftar seluruh gerai ({outlets.length})
            </h2>
            {loading ? (
              <div className="h-40 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`${baseId}-cap-gerai`}
                className="lk-table-wrapper"
              >
                <table className="lk-table lk-table-stackable">
                  <thead>
                    <tr>
                      <th scope="col">Kode &amp; Nama</th>
                      <th scope="col">Alamat</th>
                      <th scope="col">Zona Waktu</th>
                      <th scope="col">Status</th>
                      <th scope="col">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outlets.map((o) => (
                      <tr key={o.id}>
                        <th scope="row">
                          <span className="tabular-rupiah mr-2 rounded bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-xs font-bold text-[var(--accent-primary)]">
                            {o.code}
                          </span>
                          <span>{o.name}</span>
                        </th>
                        <td data-label="Alamat" className="text-xs" style={{ color: "var(--text-secondary)" }}>
                          {o.address ?? "—"}
                        </td>
                        <td data-label="Zona Waktu" className="text-xs">
                          {o.timezone}
                        </td>
                        <td data-label="Status">
                          <StatusBadge
                            tone={o.isActive ? "success" : "danger"}
                            label={o.isActive ? "Aktif" : "Nonaktif"}
                          />
                        </td>
                        <td data-label="Aksi">
                          <button
                            type="button"
                            onClick={() => handleToggleOutlet(o)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              borderColor: "var(--border-strong)",
                              color: o.isActive ? "var(--status-danger)" : "var(--status-success)",
                            }}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{o.isActive ? "Nonaktifkan" : "Aktifkan"}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: PEGAWAI & ID */}
      {tab === "pegawai" && (
        <div
          id={`${baseId}-panel-pegawai`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-pegawai`}
          className="grid grid-cols-1 gap-5 lg:grid-cols-3"
        >
          <section
            className="rounded-3xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h2 className="text-base font-bold">Buat akun pegawai baru</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Pegawai masuk dengan Kode ID dan PIN 6 digit angka.
            </p>
            {uError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{uError}</span>
              </div>
            )}
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3">
              <div>
                <label htmlFor="u-code" className="mb-1 block text-xs font-semibold">
                  Kode pengguna (ID Masuk)
                </label>
                <input
                  id="u-code"
                  type="text"
                  required
                  maxLength={20}
                  value={uCode}
                  onChange={(e) => setUCode(e.target.value)}
                  placeholder="Contoh: PEG-G1-02"
                  className="lk-input tabular-rupiah uppercase"
                />
              </div>
              <div>
                <label htmlFor="u-name" className="mb-1 block text-xs font-semibold">
                  Nama lengkap
                </label>
                <input
                  id="u-name"
                  type="text"
                  required
                  maxLength={100}
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  placeholder="Contoh: Siti Rahmawati"
                  className="lk-input"
                />
              </div>
              <div>
                <label htmlFor="u-role" className="mb-1 block text-xs font-semibold">
                  Peran akun
                </label>
                <select
                  id="u-role"
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="lk-input"
                >
                  <option value="STAFF">Pegawai Gerai (Kasir)</option>
                  <option value="OWNER">Owner</option>
                </select>
              </div>
              {uRole === "STAFF" && (
                <div>
                  <label htmlFor="u-outlet" className="mb-1 block text-xs font-semibold">
                    Tugas gerai
                  </label>
                  <select
                    id="u-outlet"
                    value={uOutletId}
                    onChange={(e) => setUOutletId(e.target.value)}
                    className="lk-input"
                  >
                    {outlets
                      .filter((o) => o.isActive)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.code} · {o.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="u-secret" className="mb-1 block text-xs font-semibold">
                  {uRole === "STAFF" ? "PIN 6 digit angka" : "Kata sandi (8–64 karakter)"}
                </label>
                <input
                  id="u-secret"
                  type="password"
                  required
                  inputMode={uRole === "STAFF" ? "numeric" : "text"}
                  maxLength={uRole === "STAFF" ? 6 : 64}
                  value={uSecret}
                  onChange={(e) => setUSecret(e.target.value)}
                  placeholder={uRole === "STAFF" ? "6 digit angka" : "Minimal 8 karakter"}
                  className="lk-input tabular-rupiah"
                />
              </div>
              <button type="submit" disabled={uBusy} className="lk-btn-primary w-full">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{uBusy ? "Menyimpan…" : "Buat Akun"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-3 lg:col-span-2">
            <h2 id={`${baseId}-cap-users`} className="text-sm font-bold">
              Daftar akun pengguna ({users.length})
            </h2>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={`${baseId}-cap-users`}
              className="lk-table-wrapper"
            >
              <table className="lk-table lk-table-stackable">
                <thead>
                  <tr>
                    <th scope="col">ID &amp; Nama</th>
                    <th scope="col">Peran &amp; Gerai</th>
                    <th scope="col">Status</th>
                    <th scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil) > new Date());
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id}>
                        <th scope="row">
                          <span className="tabular-rupiah block text-xs font-bold text-[var(--accent-primary)]">
                            {u.userCode}
                          </span>
                          <span className="line-clamp-2 block max-w-[200px] text-xs font-semibold leading-snug">
                            {u.name}
                          </span>
                        </th>
                        <td data-label="Peran & Gerai" className="text-xs">
                          <span className="block font-semibold">
                            {u.role === "OWNER" ? "Owner" : "Pegawai"}
                          </span>
                          <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {u.outletName ?? "Semua Gerai"}
                          </span>
                        </td>
                        <td data-label="Status">
                          {!u.isActive ? (
                            <StatusBadge tone="danger" label="Nonaktif" />
                          ) : isLocked ? (
                            <StatusBadge tone="warning" label="Terkunci" />
                          ) : (
                            <StatusBadge tone="success" label="Aktif" />
                          )}
                        </td>
                        <td data-label="Aksi">
                          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:justify-start">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setNewSecret("");
                                setResetError(null);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                              style={{
                                backgroundColor: "var(--bg-elevated)",
                                borderColor: "var(--border-subtle)",
                              }}
                            >
                              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reset PIN</span>
                            </button>
                            {isLocked && (
                              <button
                                type="button"
                                onClick={() => handleReactivateOrUnlock(u, "unlock")}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                                style={{
                                  backgroundColor: "var(--status-warning-soft)",
                                  borderColor: "transparent",
                                  color: "var(--status-warning)",
                                }}
                              >
                                <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Buka Kunci</span>
                              </button>
                            )}
                            {!isSelf && u.isActive && (
                              <button
                                type="button"
                                onClick={() => setDeactivateTarget(u)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                                style={{
                                  backgroundColor: "var(--bg-surface)",
                                  borderColor: "var(--border-strong)",
                                  color: "var(--status-danger)",
                                }}
                              >
                                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Nonaktifkan</span>
                              </button>
                            )}
                            {!u.isActive && (
                              <button
                                type="button"
                                onClick={() => handleReactivateOrUnlock(u, "activate")}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                                style={{
                                  backgroundColor: "var(--status-success-soft)",
                                  borderColor: "transparent",
                                  color: "var(--status-success)",
                                }}
                              >
                                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Aktifkan</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: PRODUK */}
      {tab === "produk" && (
        <div
          id={`${baseId}-panel-produk`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-produk`}
          className="grid grid-cols-1 gap-5 lg:grid-cols-3"
        >
          <section
            className="rounded-3xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h2 className="text-base font-bold">Tambah produk layanan</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Atur arah arus uang fisik laci (masuk vs keluar) agar perhitungan kas harian akurat.
            </p>
            {pError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-soft)", color: "var(--status-danger)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{pError}</span>
              </div>
            )}
            <form onSubmit={handleCreateProduct} className="mt-4 space-y-3">
              <div>
                <label htmlFor="p-code" className="mb-1 block text-xs font-semibold">
                  Kode produk
                </label>
                <input
                  id="p-code"
                  type="text"
                  required
                  maxLength={30}
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value)}
                  placeholder="Contoh: PDAM_TIRTA"
                  className="lk-input tabular-rupiah uppercase"
                />
              </div>
              <div>
                <label htmlFor="p-name" className="mb-1 block text-xs font-semibold">
                  Nama produk
                </label>
                <input
                  id="p-name"
                  type="text"
                  required
                  maxLength={80}
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Contoh: Bayar PDAM Tirta"
                  className="lk-input"
                />
              </div>
              <div>
                <label htmlFor="p-cat" className="mb-1 block text-xs font-semibold">
                  Kategori
                </label>
                <select
                  id="p-cat"
                  value={pCat}
                  onChange={(e) => setPCat(e.target.value)}
                  className="lk-input"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="p-dir" className="mb-1 block text-xs font-semibold">
                  Arah uang fisik laci (BR-18)
                </label>
                <select
                  id="p-dir"
                  value={pDir}
                  onChange={(e) => setPDir(e.target.value as CashFlowDirection)}
                  className="lk-input"
                >
                  <option value="INFLOW">Masuk laci (Transfer, Setor, Top Up, PPOB)</option>
                  <option value="OUTFLOW">Keluar laci (Tarik Tunai)</option>
                </select>
              </div>
              <div>
                <label htmlFor="p-cost" className="mb-1 block text-xs font-semibold">
                  Biaya bank bawaan (Rp)
                </label>
                <input
                  id="p-cost"
                  type="text"
                  inputMode="numeric"
                  value={formatInputDigits(pCost)}
                  onChange={(e) => setPCost(parseDigits(e.target.value))}
                  placeholder="0 jika tanpa potongan bank"
                  className="lk-input tabular-rupiah"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={pFav}
                  onChange={(e) => setPFav(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>Tampilkan di 8 tombol cepat Beranda Pegawai</span>
              </label>
              <button type="submit" disabled={pBusy} className="lk-btn-primary w-full">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{pBusy ? "Menyimpan…" : "Tambah Produk"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-3 lg:col-span-2">
            <h2 id={`${baseId}-cap-prod`} className="text-sm font-bold">
              Katalog produk ({products.length})
            </h2>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={`${baseId}-cap-prod`}
              className="lk-table-wrapper"
            >
              <table className="lk-table lk-table-stackable">
                <thead>
                  <tr>
                    <th scope="col">Produk</th>
                    <th scope="col">Kategori &amp; Arus Kas</th>
                    <th scope="col">Biaya Bank</th>
                    <th scope="col">Status</th>
                    <th scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <span className="block text-xs font-bold">{p.name}</span>
                        <span className="tabular-rupiah block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                          {p.code}
                        </span>
                      </th>
                      <td data-label="Kategori & Arus Kas" className="text-xs">
                        <span className="block font-medium">{p.category.replace("_", " ")}</span>
                        <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {p.cashFlowDirection === "OUTFLOW" ? "Uang keluar laci" : "Uang masuk laci"}
                        </span>
                      </td>
                      <td data-label="Biaya Bank" className="tabular-rupiah text-xs">
                        {formatRupiah(p.defaultCostAmount)}
                      </td>
                      <td data-label="Status">
                        <StatusBadge
                          tone={p.isActive ? "success" : "danger"}
                          label={p.isActive ? "Aktif" : "Nonaktif"}
                        />
                      </td>
                      <td data-label="Aksi">
                        <div className="flex items-center justify-end gap-1.5 sm:justify-start">
                          <button
                            type="button"
                            onClick={() => handleToggleProduct(p, "isFavorite")}
                            aria-label={p.isFavorite ? "Hapus dari favorit" : "Jadikan favorit"}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                            style={{
                              backgroundColor: p.isFavorite ? "var(--accent-warm-soft)" : "var(--bg-surface)",
                              borderColor: "var(--border-subtle)",
                              color: p.isFavorite ? "var(--accent-warm)" : "var(--text-muted)",
                            }}
                          >
                            <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleProduct(p, "isActive")}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              borderColor: "var(--border-strong)",
                              color: p.isActive ? "var(--status-danger)" : "var(--status-success)",
                            }}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{p.isActive ? "Nonaktif" : "Aktifkan"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: TARIF 3 MODE */}
      {tab === "tarif" && (
        <div
          id={`${baseId}-panel-tarif`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-tarif`}
        >
          <TariffEditorPanel outlets={outlets} products={products} onNotify={notify} />
        </div>
      )}

      {/* TAB 5: AUDIT LOG */}
      {tab === "audit" && (
        <div
          id={`${baseId}-panel-audit`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-audit`}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`${baseId}-cap-audit`} className="text-sm font-bold">
              Jejak audit sistem ({auditLogs?.meta.total.toLocaleString("id-ID") ?? 0} catatan permanen)
            </h2>
            <select
              aria-label="Filter entitas audit log"
              value={auditEntity}
              onChange={(e) => {
                setAuditEntity(e.target.value);
                setAuditPage(1);
              }}
              className="lk-input min-h-[40px] w-auto py-1.5 text-xs"
            >
              {AUDIT_ENTITIES.map((ent) => (
                <option key={ent.value} value={ent.value}>
                  {ent.label}
                </option>
              ))}
            </select>
          </div>

          {!auditLogs || auditLogs.data.length === 0 ? (
            <div
              className="rounded-3xl border p-8 text-center text-xs"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              Belum ada jejak audit untuk kategori ini.
            </div>
          ) : (
            <>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`${baseId}-cap-audit`}
                className="lk-table-wrapper"
              >
                <table className="lk-table lk-table-stackable">
                  <thead>
                    <tr>
                      <th scope="col">Waktu (WIB)</th>
                      <th scope="col">Pelaku</th>
                      <th scope="col">Aksi</th>
                      <th scope="col">Entitas</th>
                      <th scope="col">Ringkasan Perubahan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.data.map((log) => (
                      <tr key={log.id}>
                        <th scope="row">
                          <span className="tabular-rupiah block text-xs font-semibold">
                            {formatWibDate(log.createdAt)}
                          </span>
                          <span className="tabular-rupiah block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                            {formatWibTime(log.createdAt)}
                          </span>
                        </th>
                        <td data-label="Pelaku" className="text-xs">
                          <span className="tabular-rupiah mr-1.5 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold">
                            {log.actorCode ?? "SYSTEM"}
                          </span>
                          <span>{log.actorName ?? "Sistem"}</span>
                        </td>
                        <td data-label="Aksi" className="tabular-rupiah text-xs font-bold">
                          {log.action}
                        </td>
                        <td data-label="Entitas" className="text-xs">
                          {log.entityType}
                        </td>
                        <td data-label="Ringkasan" className="max-w-[260px] truncate font-mono text-[11px]" style={{ color: "var(--text-secondary)" }}>
                          {log.newValue ? JSON.stringify(log.newValue) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span style={{ color: "var(--text-muted)" }}>
                  Halaman {auditLogs.meta.page} dari {auditTotalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="lk-btn-secondary min-h-[40px] px-3 text-xs"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Sebelumnya</span>
                  </button>
                  <button
                    type="button"
                    disabled={auditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                    className="lk-btn-secondary min-h-[40px] px-3 text-xs"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Dialog Nonaktifkan Pegawai — CP-022 & BR-16 (tanpa kata "Yakin") */}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title={`Nonaktifkan akun ${deactivateTarget?.userCode ?? ""}?`}
        description="Pegawai ini langsung keluar dari semua perangkat dan tidak bisa masuk lagi. Seluruh riwayat transaksi yang pernah dicatat tetap tersimpan."
        confirmLabel="Nonaktifkan Akun"
        destructive
        busy={deactivating}
        onConfirm={handleDeactivateUser}
        onCancel={() => setDeactivateTarget(null)}
      />

      {/* Dialog Reset PIN / Sandi */}
      <dialog
        ref={resetDialogRef}
        className="lk-dialog"
        aria-labelledby={resetTitleId}
        onClose={() => {
          if (resetDialogRef.current) resetDialogRef.current.returnValue = "";
          setResetTarget(null);
        }}
      >
        {resetTarget && (
          <form onSubmit={handleResetSecret} className="p-6">
            <h1 id={resetTitleId} className="text-lg font-bold">
              Reset {resetTarget.role === "STAFF" ? "PIN pegawai" : "kata sandi Owner"}
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              Akun <strong className="tabular-rupiah">{resetTarget.userCode}</strong> (
              {resetTarget.name}). Setelah disimpan, sesi perangkat lama otomatis keluar.
            </p>
            {resetError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {resetError}
              </p>
            )}
            <div className="mt-4">
              <label htmlFor="reset-secret-input" className="mb-1 block text-xs font-semibold">
                {resetTarget.role === "STAFF"
                  ? "PIN baru (6 digit angka)"
                  : "Kata sandi baru (8–64 karakter)"}
              </label>
              <input
                id="reset-secret-input"
                type="password"
                required
                inputMode={resetTarget.role === "STAFF" ? "numeric" : "text"}
                maxLength={resetTarget.role === "STAFF" ? 6 : 64}
                value={newSecret}
                onChange={(e) => setNewSecret(e.target.value)}
                className="lk-input tabular-rupiah"
              />
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetTarget(null)}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button type="submit" disabled={resetBusy} className="lk-btn-primary w-full sm:w-auto">
                {resetBusy ? "Menyimpan…" : "Simpan PIN Baru"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function OwnerPengaturanPage() {
  return <OwnerShell>{(user) => <PengaturanContent currentUser={user} />}</OwnerShell>;
}
