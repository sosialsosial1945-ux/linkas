"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, MapPin, Plus, Search, Store, UserCheck, UserPlus, Users, UserX, X } from "lucide-react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LetterDrop } from "@/components/linkas/TextFx";
import { formatLastLogin, formatRp, initialsOf } from "@/lib/linkas/format";
import type { DashboardReportResponse, OutletDto, UserListItemDto } from "@/types/api";

const inputClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white";

function randomPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Gerai & Penjaga — port 1:1 prototype RapiUI, terhubung ke /outlets & /users (BR-15, BR-16). */
export default function OwnerGeraiPenjagaPage() {
  const { outlets, refreshOutlets, notify } = useOwnerContext();
  const [subTab, setSubTab] = useState<"penjaga" | "gerai">("penjaga");
  const [users, setUsers] = useState<UserListItemDto[]>([]);
  const [todayReport, setTodayReport] = useState<DashboardReportResponse | null>(null);

  const [staffSearch, setStaffSearch] = useState("");
  const [staffOutletFilter, setStaffOutletFilter] = useState<string>("ALL");
  const [staffStatusFilter, setStaffStatusFilter] = useState<"ALL" | "AKTIF" | "NONAKTIF">("ALL");

  const [outletModalOpen, setOutletModalOpen] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [outletName, setOutletName] = useState("");
  const [outletAddress, setOutletAddress] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffOutletId, setStaffOutletId] = useState<string>("");
  const [staffCode, setStaffCode] = useState("");
  const [staffPassword, setStaffPassword] = useState("123456");
  const [busy, setBusy] = useState(false);

  const loadUsers = useCallback(async () => {
    const list = await apiFetch<UserListItemDto[]>("/api/v1/users").catch(() => [] as UserListItemDto[]);
    setUsers(list);
  }, []);

  useEffect(() => {
    void loadUsers();
    apiFetch<DashboardReportResponse>("/api/v1/reports/dashboard")
      .then(setTodayReport)
      .catch(() => {});
  }, [loadUsers]);

  useEffect(() => {
    if (!staffOutletId && outlets[0]) setStaffOutletId(outlets[0].id);
  }, [outlets, staffOutletId]);

  const guards = useMemo(() => users.filter((u) => u.role === "STAFF"), [users]);
  const activeGuards = guards.filter((g) => g.isActive).length;
  const inactiveGuards = guards.length - activeGuards;
  const activeOutlets = outlets.filter((o) => o.isActive).length;

  const filteredGuards = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return guards.filter((st) => {
      if (staffOutletFilter !== "ALL" && st.outletId !== staffOutletFilter) return false;
      if (staffStatusFilter === "AKTIF" && !st.isActive) return false;
      if (staffStatusFilter === "NONAKTIF" && st.isActive) return false;
      if (q && !`${st.name} ${st.userCode} ${st.outletName ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [guards, staffOutletFilter, staffSearch, staffStatusFilter]);

  const nextOutletCode = `G${outlets.length + 1}`;
  const selectedOutletForNewStaff = outlets.find((o) => o.id === staffOutletId) ?? outlets[0];
  const autoCodeFor = (o: OutletDto | undefined) => {
    const existing = guards.filter((g) => g.outletId === o?.id).length;
    return `PEG-${o?.code ?? "G1"}-${String(existing + 1).padStart(2, "0")}`;
  };
  const autoPreviewCode = autoCodeFor(selectedOutletForNewStaff);

  const openAddStaffForOutlet = (outletId: string) => {
    setStaffOutletId(outletId);
    setStaffName("");
    setStaffCode("");
    setStaffPassword("123456");
    setStaffModalOpen(true);
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : `${label} gagal.`, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOutlet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outletName.trim() || !outletAddress.trim()) {
      notify("Lengkapi nama gerai dan alamat lokasi terlebih dahulu.", "error");
      return;
    }
    void run("Tambah gerai", async () => {
      const created = await apiFetch<OutletDto>("/api/v1/outlets", {
        method: "POST",
        body: { code: nextOutletCode, name: outletName.trim(), address: outletAddress.trim() },
      });
      notify(`${created.name} (${created.code}) berhasil ditambahkan.`);
      setOutletName("");
      setOutletAddress("");
      setOutletModalOpen(false);
      setSubTab("gerai");
      refreshOutlets();
      window.dispatchEvent(new Event("linkas:master-updated"));
    });
  };

  const toggleOutletActive = (o: OutletDto) =>
    run("Ubah status gerai", async () => {
      await apiFetch(`/api/v1/outlets/${o.id}`, { method: "PATCH", body: { isActive: !o.isActive } });
      notify(`${o.name} berhasil ${o.isActive ? "dinonaktifkan" : "diaktifkan"}.`);
      refreshOutlets();
    });

  const handleCreateStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim()) {
      notify("Masukkan nama lengkap penjaga.", "error");
      return;
    }
    if (!/^\d{6}$/.test(staffPassword.trim())) {
      notify("PIN awal penjaga harus 6 digit angka.", "error");
      return;
    }
    const code = staffCode.trim() ? staffCode.trim().toUpperCase() : autoPreviewCode;
    const outlet = selectedOutletForNewStaff;
    void run("Tambah penjaga", async () => {
      await apiFetch("/api/v1/users", {
        method: "POST",
        body: { userCode: code, name: staffName.trim(), role: "STAFF", outletId: staffOutletId, secret: staffPassword.trim() },
      });
      notify(`Penjaga ${staffName.trim()} (${code}) ditambahkan di ${outlet?.code ?? ""} · PIN awal: ${staffPassword.trim()}`);
      setStaffName("");
      setStaffCode("");
      setStaffPassword("123456");
      setStaffModalOpen(false);
      setSubTab("penjaga");
      await loadUsers();
    });
  };

  const toggleStaffActive = (st: UserListItemDto) =>
    run("Ubah status penjaga", async () => {
      if (st.isActive) {
        await apiFetch(`/api/v1/users/${st.id}/deactivate`, { method: "POST" });
      } else {
        await apiFetch(`/api/v1/users/${st.id}`, { method: "PATCH", body: { isActive: true } });
      }
      notify(`Penjaga ${st.name} (${st.userCode}) berhasil ${st.isActive ? "dinonaktifkan" : "diaktifkan"}.`);
      await loadUsers();
    });

  const resetStaffPin = (st: UserListItemDto) =>
    run("Reset PIN", async () => {
      const pin = randomPin();
      await apiFetch(`/api/v1/users/${st.id}`, { method: "PATCH", body: { resetSecret: pin, unlockAccount: true } });
      notify(`PIN baru untuk ${st.name} (${st.userCode}): ${pin}`, "info");
      await loadUsers();
    });

  const outletToday = (outletId: string) => todayReport?.byOutlet.find((r) => r.outletId === outletId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"><LetterDrop text="Gerai & Penjaga" /></h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tambah gerai baru, buat akun penjaga kasir, serta aktifkan atau nonaktifkan akses penjaga kapan saja.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start">
          <button
            type="button"
            onClick={() => setOutletModalOpen(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#00529C]/25 bg-white px-4 text-xs font-semibold text-[#00529C] transition-colors hover:bg-[#EBF4FC] dark:border-[#60B2FF]/30 dark:bg-[#111827] dark:text-[#60B2FF] dark:hover:bg-[#00529C]/20"
          >
            <Store className="h-4 w-4" />
            <span>Tambah Gerai</span>
          </button>
          <button
            type="button"
            onClick={() => openAddStaffForOutlet(outlets[0]?.id ?? "")}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#00529C] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#003E78] dark:bg-[#0066C0] dark:hover:bg-[#00529C]"
          >
            <UserPlus className="h-4 w-4" />
            <span>Tambah Penjaga</span>
          </button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Total Gerai", value: outlets.length, sub: `${activeOutlets} gerai beroperasi aktif`, subCls: "text-emerald-600 dark:text-emerald-400", Icon: Store, iconCls: "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]", valCls: "text-slate-900 dark:text-white" },
          { label: "Penjaga Aktif", value: activeGuards, sub: "Dapat login & catat transaksi kasir", subCls: "text-slate-500 dark:text-slate-400", Icon: UserCheck, iconCls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400", valCls: "text-[#15803D] dark:text-emerald-400" },
          { label: "Penjaga Nonaktif", value: inactiveGuards, sub: "Akses kasir dibekukan sementara", subCls: "text-slate-500 dark:text-slate-400", Icon: UserX, iconCls: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400", valCls: "text-slate-900 dark:text-white" },
        ].map((k, ki) => (
          <article key={k.label} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{k.label}</p>
              <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${k.valCls}`}>{k.value}</p>
              <p className={`mt-0.5 text-[11px] ${k.subCls}`}>{k.sub}</p>
            </div>
            <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${k.iconCls}`}>
              <k.Icon className="lk-rotate-in h-5 w-5" style={{ "--i": ki } as React.CSSProperties} />
            </span>
          </article>
        ))}
      </section>

      <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
        {[
          { id: "penjaga" as const, label: `Daftar Penjaga (${guards.length})`, Icon: Users },
          { id: "gerai" as const, label: `Daftar Gerai (${outlets.length})`, Icon: Store },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              subTab === t.id ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <t.Icon className="h-3.5 w-3.5" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {subTab === "penjaga" && (
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Cari nama penjaga atau ID pengguna…"
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter gerai penjaga"
                value={staffOutletFilter}
                onChange={(e) => setStaffOutletFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
              >
                <option value="ALL">Semua Gerai</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.name.replace(/^Gerai \d+ · /, "")}
                  </option>
                ))}
              </select>
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
                {[
                  { id: "ALL" as const, label: "Semua" },
                  { id: "AKTIF" as const, label: "Aktif" },
                  { id: "NONAKTIF" as const, label: "Nonaktif" },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStaffStatusFilter(item.id)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                      staffStatusFilter === item.id ? "bg-white text-[#00529C] shadow-2xs dark:bg-[#111827] dark:text-[#60B2FF]" : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* HP: kartu penjaga */}
          <ul className="-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80">
            {filteredGuards.length === 0 ? (
              <li className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">Tidak ada penjaga yang cocok dengan filter saat ini.</li>
            ) : (
              filteredGuards.map((st) => (
                <li key={st.id} className="space-y-1 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <p className={`min-w-0 flex-1 truncate text-[15px] font-semibold ${st.isActive ? "text-slate-900 dark:text-white" : "text-slate-500 line-through dark:text-slate-400"}`}>{st.name}</p>
                    <p className="shrink-0 font-mono text-sm whitespace-nowrap text-slate-500 dark:text-slate-400">{st.userCode}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                      {st.outletName ?? "—"} · {formatLastLogin(st.lastLoginAt)}
                    </p>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${st.isActive ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400"}`}>
                      {st.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button type="button" disabled={busy} onClick={() => resetStaffPin(st)} className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-sm font-semibold text-[#00529C] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF]">
                      <KeyRound className="h-4 w-4" />
                      <span>Reset PIN</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={st.isActive}
                      disabled={busy}
                      onClick={() => toggleStaffActive(st)}
                      className={`inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border text-sm font-semibold disabled:opacity-60 ${st.isActive ? "border-rose-200 bg-rose-50/60 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300" : "border-emerald-200 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300"}`}
                    >
                      {st.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
          <div className="-mx-5 overflow-x-auto px-5 max-md:hidden">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:border-slate-800">
                  <th className="py-3 pr-4">Penjaga & ID Pengguna</th>
                  <th className="px-4 py-3">Penempatan Gerai</th>
                  <th className="px-4 py-3">Masuk Terakhir</th>
                  <th className="px-4 py-3">Status Akses</th>
                  <th className="py-3 pl-4 text-right">Kontrol</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredGuards.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Tidak ada penjaga yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredGuards.map((st) => (
                    <tr key={st.id} className={st.isActive ? "transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/35" : "bg-slate-50/60 dark:bg-slate-900/40"}>
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                              st.isActive ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]" : "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                            }`}
                          >
                            {initialsOf(st.name)}
                          </span>
                          <div>
                            <p className={`font-semibold ${st.isActive ? "text-slate-900 dark:text-white" : "text-slate-500 line-through dark:text-slate-400"}`}>{st.name}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">{st.userCode}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700 dark:text-slate-200">{st.outletName ?? "—"}</td>
                      <td className="px-4 py-3.5 text-slate-500 dark:text-slate-400">{formatLastLogin(st.lastLoginAt)}</td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                            st.isActive ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400"
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${st.isActive ? "bg-emerald-500" : "bg-rose-500"}`} />
                          {st.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="py-3.5 pl-4 text-right">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => resetStaffPin(st)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-[#00529C] hover:bg-[#EBF4FC] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF] dark:hover:bg-white/10"
                          >
                            <KeyRound className="h-3 w-3" />
                            <span>Reset PIN</span>
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={st.isActive}
                            disabled={busy}
                            aria-label={st.isActive ? `Nonaktifkan penjaga ${st.name}` : `Aktifkan penjaga ${st.name}`}
                            onClick={() => toggleStaffActive(st)}
                            className={`inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                              st.isActive
                                ? "border-rose-200 bg-rose-50/60 text-rose-700 hover:bg-rose-100/80 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                                : "border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/80 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                            }`}
                          >
                            <span className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${st.isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"}`}>
                              <span className={`h-3 w-3 rounded-full bg-white shadow-2xs transition-transform ${st.isActive ? "translate-x-3.5" : "translate-x-0.5"}`} />
                            </span>
                            <span>{st.isActive ? "Nonaktifkan" : "Aktifkan"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === "gerai" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {outlets.map((o) => {
            const outletGuards = guards.filter((g) => g.outletId === o.id);
            const activeOutletGuards = outletGuards.filter((g) => g.isActive).length;
            const stat = outletToday(o.id);
            return (
              <article
                key={o.id}
                className={`flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 transition-colors dark:bg-[#111827] ${
                  o.isActive ? "border-slate-200/80 hover:border-[#00529C]/35 dark:border-slate-800" : "border-slate-200/60 opacity-75 dark:border-slate-800/60"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center rounded-md bg-[#EBF4FC] px-2 py-0.5 font-mono text-[11px] font-bold text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]">{o.code}</span>
                      <h2 className="mt-1.5 truncate font-display text-base font-bold text-slate-900 dark:text-white">
                        <Link href={`/owner/gerai/${o.id}`} className="hover:text-[#00529C] hover:underline dark:hover:text-[#60B2FF]">{o.name}</Link>
                      </h2>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{o.address ?? "—"}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={o.isActive}
                      disabled={busy}
                      onClick={() => toggleOutletActive(o)}
                      className={`shrink-0 cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                        o.isActive
                          ? "border-emerald-200 bg-emerald-50 text-[#15803D] dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-400"
                          : "border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {o.isActive ? "Aktif" : "Nonaktif"}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Transaksi hari ini</p>
                      <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{stat?.txCount ?? 0} trx</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Keuntungan hari ini</p>
                      <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(stat?.netProfit ?? 0)}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-500 dark:text-slate-400">
                        Penjaga ({activeOutletGuards}/{outletGuards.length} aktif)
                      </span>
                      <button type="button" onClick={() => openAddStaffForOutlet(o.id)} className="cursor-pointer font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]">
                        + Penjaga
                      </button>
                    </div>
                    {outletGuards.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">Belum ada penjaga ditugaskan.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {outletGuards.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            disabled={busy}
                            onClick={() => toggleStaffActive(g)}
                            title={g.isActive ? "Klik untuk nonaktifkan penjaga" : "Klik untuk aktifkan penjaga"}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                              g.isActive
                                ? "border-emerald-200 bg-emerald-50/70 text-slate-800 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-slate-100"
                                : "border-slate-200 bg-slate-100 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-800"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${g.isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
                            <span>{g.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          <button
            type="button"
            onClick={() => setOutletModalOpen(true)}
            className="flex min-h-[210px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-white/50 p-5 text-slate-500 transition-colors hover:border-[#00529C] hover:text-[#00529C] dark:border-slate-700 dark:bg-[#111827]/40 dark:text-slate-400 dark:hover:border-[#60B2FF] dark:hover:text-[#60B2FF]"
          >
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]">
              <Plus className="h-5 w-5" />
            </span>
            <span className="font-display text-sm font-bold">Tambah Gerai Baru</span>
            <span className="max-w-[200px] text-center text-[11px]">Buka cabang gerai BRILink baru</span>
          </button>
        </div>
      )}

      {outletModalOpen && (
        <div role="dialog" aria-modal="true" onClick={() => setOutletModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <form onSubmit={handleCreateOutlet} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tambah Gerai Baru</h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Kode gerai otomatis: <span className="font-mono font-bold text-[#00529C] dark:text-[#60B2FF]">{nextOutletCode}</span>
                </p>
              </div>
              <button type="button" onClick={() => setOutletModalOpen(false)} aria-label="Tutup modal gerai" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl max-md:h-11 max-md:w-11 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nama Gerai</label>
              <input type="text" value={outletName} maxLength={100} onChange={(e) => setOutletName(e.target.value)} placeholder={`Mis. Gerai ${outlets.length + 1} · Pasar Induk`} className={inputClass} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Alamat Lokasi</label>
              <input type="text" value={outletAddress} onChange={(e) => setOutletAddress(e.target.value)} placeholder="Mis. Jl. Raya Pasar Induk Blok A-12" className={inputClass} />
            </div>
            <button type="submit" disabled={busy} className="inline-flex h-11 w-full max-md:sticky max-md:bottom-0 max-md:z-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]">
              <Plus className="h-4 w-4" />
              <span>{busy ? "Menyimpan…" : "Simpan Gerai Baru"}</span>
            </button>
          </form>
        </div>
      )}

      {staffModalOpen && (
        <div role="dialog" aria-modal="true" onClick={() => setStaffModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <form onSubmit={handleCreateStaff} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tambah Penjaga Baru</h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Akun langsung aktif dan dapat dipakai masuk ke portal kasir.</p>
              </div>
              <button type="button" onClick={() => setStaffModalOpen(false)} aria-label="Tutup modal penjaga" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl max-md:h-11 max-md:w-11 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nama Lengkap Penjaga</label>
              <input type="text" value={staffName} maxLength={100} onChange={(e) => setStaffName(e.target.value)} placeholder="Mis. Andi Saputra" className={inputClass} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Penempatan Gerai</label>
              <select value={staffOutletId} onChange={(e) => setStaffOutletId(e.target.value)} className={inputClass}>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} {!o.isActive ? "(Nonaktif)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">ID Pengguna (Opsional)</label>
                <input type="text" value={staffCode} maxLength={20} onChange={(e) => setStaffCode(e.target.value.toUpperCase())} placeholder={autoPreviewCode} className={`${inputClass} font-mono uppercase placeholder:text-slate-400`} />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">PIN Awal (6 digit)</label>
                <input type="text" inputMode="numeric" value={staffPassword} maxLength={6} onChange={(e) => setStaffPassword(e.target.value.replace(/\D/g, ""))} placeholder="123456" className={`${inputClass} font-mono`} />
              </div>
            </div>
            <button type="submit" disabled={busy} className="inline-flex h-11 w-full max-md:sticky max-md:bottom-0 max-md:z-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]">
              <UserPlus className="h-4 w-4" />
              <span>{busy ? "Menyimpan…" : "Buat Akun Penjaga"}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
