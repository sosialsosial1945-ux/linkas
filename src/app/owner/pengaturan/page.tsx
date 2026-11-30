"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Calculator, KeyRound, Pencil, Plus, SlidersHorizontal, Store, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LetterDrop } from "@/components/linkas/TextFx";
import { formatLastLogin, formatRp, parseAmountInput, providerLabelFor, providersFor } from "@/lib/linkas/format";
import type { DashboardReportResponse, OutletDto, ProfitQuoteDto, ProfitRuleDto, UserListItemDto } from "@/types/api";

const inputClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white";

function ruleSchemeLabel(rule: ProfitRuleDto): string {
  switch (rule.calcMode) {
    case "FLAT_TIER":
      return `Tarif ${formatRp(rule.profitAmount)}`;
    case "PERCENTAGE":
      return `${(rule.rateBps / 100).toLocaleString("id-ID")}% · min ${formatRp(rule.minProfit)}${rule.maxProfit ? ` · maks ${formatRp(rule.maxProfit)}` : ""}`;
    case "SELL_MINUS_COST":
      return `Harga jual − modal (margin ${formatRp(rule.profitAmount)})`;
    case "TIER_STEP":
      return `Dasar ${formatRp(rule.profitAmount)} + ${formatRp(rule.tierFee)}/${formatRp(rule.tierStep)}`;
    default:
      return rule.calcMode;
  }
}

function randomPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * SCR-10 Pengaturan — port prototype RapiUI. Editor tarif memakai tabel rentang
 * nominal -> tarif yang ditentukan Owner (keputusan 29 Nov 2026), tanpa biaya bank.
 */
export default function OwnerPengaturanPage() {
  const { outlets, products, refreshOutlets, notify } = useOwnerContext();
  const activeProducts = useMemo(() => products.filter((p) => p.isActive), [products]);
  const [subTab, setSubTab] = useState<"tarif" | "gerai" | "pegawai">("tarif");
  const [rules, setRules] = useState<ProfitRuleDto[]>([]);
  const [users, setUsers] = useState<UserListItemDto[]>([]);
  const [todayReport, setTodayReport] = useState<DashboardReportResponse | null>(null);
  const [busy, setBusy] = useState(false);

  // Simulasi tarif (angka dari server)
  const [simProductId, setSimProductId] = useState<string>("");
  const [simProvider, setSimProvider] = useState<string>("");
  const [simOutletId, setSimOutletId] = useState<string>("ALL");
  const [simPrincipal, setSimPrincipal] = useState("1000000");
  const [simResult, setSimResult] = useState<ProfitQuoteDto | null>(null);

  // Modal tambah tarif
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleProdId, setRuleProdId] = useState<string>("");
  const [ruleScope, setRuleScope] = useState<string>("GLOBAL");
  const [ruleMin, setRuleMin] = useState("1000");
  const [ruleMax, setRuleMax] = useState("500000");
  const [ruleTarif, setRuleTarif] = useState("5000");
  /** Aturan yang sedang diubah; null = mode tambah. Produk & cakupan tidak bisa diubah (API PATCH). */
  const [editingRule, setEditingRule] = useState<ProfitRuleDto | null>(null);
  const openAddRule = () => {
    setEditingRule(null);
    setRuleMin("1000");
    setRuleMax("500000");
    setRuleTarif("5000");
    setRuleModalOpen(true);
  };
  const openEditRule = (rule: ProfitRuleDto) => {
    setEditingRule(rule);
    setRuleProdId(rule.productId);
    setRuleScope(rule.outletId ?? "GLOBAL");
    setRuleMin(String(rule.minAmount));
    setRuleMax(String(rule.maxAmount));
    setRuleTarif(String(rule.profitAmount));
    setRuleModalOpen(true);
  };

  // Form gerai & pegawai
  const [outletName, setOutletName] = useState("");
  const [outletAddress, setOutletAddress] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffOutletId, setStaffOutletId] = useState<string>("");

  const simProduct = activeProducts.find((p) => p.id === simProductId) ?? activeProducts[0];

  useEffect(() => {
    if (!simProductId && activeProducts[0]) {
      setSimProductId(activeProducts[0].id);
      setSimProvider(providersFor(activeProducts[0])[0] ?? "");
      setRuleProdId(activeProducts[0].id);
    }
    if (!staffOutletId && outlets[0]) setStaffOutletId(outlets[0].id);
  }, [activeProducts, outlets, simProductId, staffOutletId]);

  const loadRules = useCallback(async () => {
    const list = await apiFetch<ProfitRuleDto[]>("/api/v1/profit-rules?includeInactive=true").catch(() => [] as ProfitRuleDto[]);
    setRules(list);
  }, []);
  const loadUsers = useCallback(async () => {
    const list = await apiFetch<UserListItemDto[]>("/api/v1/users").catch(() => [] as UserListItemDto[]);
    setUsers(list);
  }, []);

  useEffect(() => {
    void loadRules();
    void loadUsers();
    apiFetch<DashboardReportResponse>("/api/v1/reports/dashboard").then(setTodayReport).catch(() => {});
  }, [loadRules, loadUsers]);

  const parsedSimPrincipal = parseAmountInput(simPrincipal);
  useEffect(() => {
    if (!simProduct || parsedSimPrincipal < 1_000) {
      setSimResult(null);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      const params = new URLSearchParams({ productId: simProduct.id, amount: String(parsedSimPrincipal) });
      if (simProvider) params.set("provider", simProvider);
      if (simOutletId !== "ALL") params.set("outletId", simOutletId);
      apiFetch<ProfitQuoteDto>(`/api/v1/profit-rules/quote?${params.toString()}`, { signal: ctrl.signal })
        .then(setSimResult)
        .catch(() => {});
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [parsedSimPrincipal, simOutletId, simProduct, simProvider]);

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

  const toggleRule = (rule: ProfitRuleDto) =>
    run("Ubah status tarif", async () => {
      await apiFetch(`/api/v1/profit-rules/${rule.id}`, { method: "PATCH", body: { isActive: !rule.isActive } });
      notify("Status aturan tarif diperbarui.", "info");
      await loadRules();
    });

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const min = parseAmountInput(ruleMin);
    const max = parseAmountInput(ruleMax);
    const tarif = parseAmountInput(ruleTarif);
    if (min < 1_000 || max < min || tarif < 0) {
      notify("Periksa rentang nominal (minimal Rp1.000, maksimal ≥ minimal) dan tarifnya.", "error");
      return;
    }
    const prod = products.find((p) => p.id === ruleProdId);
    if (editingRule) {
      const target = editingRule;
      void run("Ubah tarif", async () => {
        await apiFetch(`/api/v1/profit-rules/${target.id}`, {
          method: "PATCH",
          body: { calcMode: "FLAT_TIER", minAmount: min, maxAmount: max, profitAmount: tarif },
        });
        notify(`Aturan tarif ${prod?.name ?? ""} diperbarui.`);
        setRuleModalOpen(false);
        setEditingRule(null);
        await loadRules();
      });
      return;
    }
    void run("Tambah tarif", async () => {
      await apiFetch("/api/v1/profit-rules", {
        method: "POST",
        body: { outletId: ruleScope === "GLOBAL" ? undefined : ruleScope, productId: ruleProdId, calcMode: "FLAT_TIER", minAmount: min, maxAmount: max, profitAmount: tarif, roundingUnit: 1 },
      });
      notify(`Aturan tarif ${prod?.name ?? ""} ditambahkan.`);
      setRuleModalOpen(false);
      await loadRules();
    });
  };

  const handleCreateOutlet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outletName.trim() || !outletAddress.trim()) {
      notify("Lengkapi nama gerai dan alamat lokasi.", "error");
      return;
    }
    void run("Tambah gerai", async () => {
      const created = await apiFetch<OutletDto>("/api/v1/outlets", { method: "POST", body: { code: `G${outlets.length + 1}`, name: outletName.trim(), address: outletAddress.trim() } });
      notify(`${created.name} (${created.code}) berhasil ditambahkan.`);
      setOutletName("");
      setOutletAddress("");
      refreshOutlets();
      window.dispatchEvent(new Event("linkas:master-updated"));
    });
  };

  const handleCreateStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim()) {
      notify("Masukkan nama lengkap pegawai.", "error");
      return;
    }
    const outlet = outlets.find((o) => o.id === staffOutletId) ?? outlets[0];
    const existing = users.filter((u) => u.role === "STAFF" && u.outletId === outlet?.id).length;
    const code = `PEG-${outlet?.code ?? "G1"}-${String(existing + 1).padStart(2, "0")}`;
    const pin = randomPin();
    void run("Tambah akun kasir", async () => {
      await apiFetch("/api/v1/users", { method: "POST", body: { userCode: code, name: staffName.trim(), role: "STAFF", outletId: staffOutletId, secret: pin } });
      notify(`Akun ${staffName.trim()} dibuat · ID ${code} · PIN awal ${pin}`, "info");
      setStaffName("");
      await loadUsers();
    });
  };

  const toggleStaffActive = (st: UserListItemDto) =>
    run("Ubah status pegawai", async () => {
      if (st.isActive) await apiFetch(`/api/v1/users/${st.id}/deactivate`, { method: "POST" });
      else await apiFetch(`/api/v1/users/${st.id}`, { method: "PATCH", body: { isActive: true } });
      notify(`Pegawai ${st.name} (${st.userCode}) berhasil ${st.isActive ? "dinonaktifkan" : "diaktifkan"}.`);
      await loadUsers();
    });

  const resetStaffPin = (st: UserListItemDto) =>
    run("Reset PIN", async () => {
      const pin = randomPin();
      await apiFetch(`/api/v1/users/${st.id}`, { method: "PATCH", body: { resetSecret: pin, unlockAccount: true } });
      notify(`PIN baru untuk ${st.name} (${st.userCode}): ${pin}`, "info");
      await loadUsers();
    });

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? "—";
  const scopeLabel = (rule: ProfitRuleDto) => (rule.outletId ? `Override · ${outlets.find((o) => o.id === rule.outletId)?.name ?? "Gerai"}` : "Global (Semua Gerai)");
  const sortedRules = useMemo(
    () => [...rules].sort((a, b) => productName(a.productId).localeCompare(productName(b.productId)) || (a.outletId ? 1 : 0) - (b.outletId ? 1 : 0) || a.minAmount - b.minAmount),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rules, products, outlets]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"><LetterDrop text="Pengaturan Sistem" /></h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Atur tarif per rentang nominal, daftar gerai aktif, dan akun PIN kasir.</p>
        </div>
        <div className="inline-flex self-start rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
          {[
            { id: "tarif" as const, label: "Tarif & Simulasi", Icon: SlidersHorizontal },
            { id: "gerai" as const, label: `Gerai (${outlets.length})`, Icon: Store },
            { id: "pegawai" as const, label: "Akun Pegawai", Icon: Users },
          ].map(({ id, label, Icon }) => (
            <button key={id} type="button" onClick={() => setSubTab(id)} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${subTab === id ? "bg-white text-slate-900 shadow-2xs dark:bg-[#111827] dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {subTab === "tarif" && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] xl:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"><Calculator className="h-4 w-4" /></span>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Simulasi Tarif & Pratinjau</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Angka dihitung server dari tabel tarif yang aktif</p>
                </div>
              </div>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">Langsung</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Produk Layanan</label>
                <select value={simProduct?.id ?? ""} onChange={(e) => { const next = activeProducts.find((p) => p.id === e.target.value); setSimProductId(e.target.value); setSimProvider(next ? providersFor(next)[0] ?? "" : ""); }} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white">
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">{simProduct ? providerLabelFor(simProduct) : "Provider"}</label>
                <select value={simProvider} onChange={(e) => setSimProvider(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white">
                  {(simProduct ? providersFor(simProduct) : []).map((prov) => (
                    <option key={prov} value={prov}>{prov}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Cakupan Gerai</label>
              <select value={simOutletId} onChange={(e) => setSimOutletId(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white">
                <option value="ALL">Tarif global</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nominal Transaksi (Rp)</label>
              <input type="text" inputMode="numeric" value={simPrincipal} onChange={(e) => setSimPrincipal(e.target.value.replace(/\D/g, ""))} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-800/70 dark:text-white" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[250_000, 500_000, 1_000_000, 2_500_000].map((v) => (
                  <button key={v} type="button" onClick={() => setSimPrincipal(String(v))} className="cursor-pointer rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-700 transition-colors hover:bg-[#EBF4FC] hover:text-[#00529C] dark:bg-slate-800 dark:text-slate-200">
                    {v >= 1_000_000 ? `${v / 1_000_000}jt` : `${v / 1_000}rb`}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold tracking-wider text-slate-400 uppercase">Pratinjau Struk Kasir</span>
                <span className="font-mono font-semibold text-[#00529C] dark:text-[#60B2FF]">{simResult?.matchedRuleId ? "Tarif ditemukan" : "Tarif belum diatur"}</span>
              </div>
              <div className="space-y-2 rounded-xl border border-slate-200/70 bg-white p-3.5 text-xs dark:border-slate-700/80 dark:bg-[#111827]">
                <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Layanan</span><span className="font-semibold text-slate-900 dark:text-white">{simProduct?.name ?? "—"}{simProvider ? ` · ${simProvider}` : ""}</span></div>
                <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Nominal Pokok</span><span className="font-mono text-slate-900 tabular-nums dark:text-white">{formatRp(parsedSimPrincipal)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Tarif Dibayar Pelanggan</span><span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">{formatRp(simResult?.profitAmount ?? 0)}</span></div>
                {simResult && simResult.costAmount > 0 && (
                  <div className="flex justify-between"><span className="text-slate-500 dark:text-slate-400">Potongan Biaya Bank</span><span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">-{formatRp(simResult.costAmount)}</span></div>
                )}
                <div className="flex justify-between border-t border-slate-100 pt-2 font-bold text-[#15803D] dark:border-slate-800 dark:text-emerald-400"><span>Total Dibayar Pelanggan</span><span className="font-mono tabular-nums">{formatRp(simResult?.totalAmount ?? parsedSimPrincipal)}</span></div>
                <div className="flex justify-between font-semibold text-[#15803D] dark:text-emerald-400"><span>Keuntungan Bersih Gerai</span><span className="font-mono tabular-nums">+{formatRp(simResult?.netProfit ?? 0)}</span></div>
              </div>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] xl:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tabel Tarif Global & Override</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Pelanggan membayar pokok + tarif rentang ini. Tarif tampil otomatis saat kasir menginput transaksi.</p>
              </div>
              <button type="button" onClick={openAddRule} className="inline-flex h-9 cursor-pointer items-center gap-1.5 self-start rounded-xl bg-[#00529C] px-3.5 text-xs font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0]">
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Tarif</span>
              </button>
            </div>
            {/* HP: kartu aturan tarif */}
            <ul className="-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80">
              {sortedRules.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">Belum ada aturan tarif.</li>}
              {sortedRules.map((rule) => (
                <li key={rule.id} className={`space-y-1 px-5 py-3 ${!rule.isActive ? "opacity-55" : ""}`}>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{productName(rule.productId)}</p>
                    <p className="shrink-0 text-sm font-semibold whitespace-nowrap text-slate-900 tabular-nums dark:text-white">{ruleSchemeLabel(rule)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate font-mono text-sm text-slate-500 tabular-nums dark:text-slate-400">{formatRp(rule.minAmount)} – {formatRp(rule.maxAmount)}</p>
                    <button type="button" disabled={busy} onClick={() => openEditRule(rule)} className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-[#00529C] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF]">
                      <Pencil className="h-4 w-4" />
                      <span>Ubah</span>
                    </button>
                    <button type="button" disabled={busy} onClick={() => toggleRule(rule)} className={`inline-flex h-11 shrink-0 cursor-pointer items-center rounded-lg border px-3 text-sm font-semibold disabled:opacity-60 ${rule.isActive ? "border-emerald-200 bg-emerald-50 text-[#15803D] dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-400" : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"}`}>
                      {rule.isActive ? "Aktif" : "Nonaktif"}
                    </button>
                  </div>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">{scopeLabel(rule)}</p>
                </li>
              ))}
            </ul>
            <div className="-mx-5 overflow-x-auto px-5 max-md:hidden">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th className="py-3 pr-4">Produk & Cakupan</th>
                    <th className="px-4 py-3">Rentang Nominal</th>
                    <th className="px-4 py-3">Tarif</th>
                    <th className="py-3 pl-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {sortedRules.length === 0 && (
                    <tr><td colSpan={4} className="py-8 text-center text-slate-500 dark:text-slate-400">Belum ada aturan tarif.</td></tr>
                  )}
                  {sortedRules.map((rule) => (
                    <tr key={rule.id} className={!rule.isActive ? "opacity-55" : ""}>
                      <td className="py-3.5 pr-4 align-top">
                        <p className="font-semibold text-slate-900 dark:text-white">{productName(rule.productId)}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{scopeLabel(rule)}</p>
                      </td>
                      <td className="px-4 py-3.5 align-top font-mono text-slate-600 tabular-nums dark:text-slate-300">{formatRp(rule.minAmount)} – {formatRp(rule.maxAmount)}</td>
                      <td className="px-4 py-3.5 align-top text-slate-700 dark:text-slate-200">{ruleSchemeLabel(rule)}</td>
                      <td className="py-3.5 pl-4 text-right align-top whitespace-nowrap">
                        <button type="button" disabled={busy} onClick={() => openEditRule(rule)} className="mr-1.5 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#00529C] hover:bg-[#EBF4FC] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF] dark:hover:bg-white/10">
                          <Pencil className="h-3 w-3" />
                          <span>Ubah</span>
                        </button>
                        <button type="button" disabled={busy} onClick={() => toggleRule(rule)} className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60 ${rule.isActive ? "border-emerald-200 bg-emerald-50 text-[#15803D] dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-400" : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"}`}>
                          {rule.isActive ? "Aktif" : "Nonaktif"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === "gerai" && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:col-span-8">
            {outlets.map((o) => {
              const stat = todayReport?.byOutlet.find((r) => r.outletId === o.id);
              return (
                <article key={o.id} className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-bold text-[#00529C] dark:text-[#60B2FF]">{o.code} · {o.timezone}</span>
                      <h3 className="mt-0.5 font-display text-base font-bold text-slate-900 dark:text-white">{o.name}</h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{o.address ?? "—"}</p>
                    </div>
                    <span className={`text-[11px] font-semibold ${o.isActive ? "text-[#15803D] dark:text-emerald-400" : "text-slate-400"}`}>{o.isActive ? "Aktif" : "Nonaktif"}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/80"><p className="text-[10px] text-slate-500 dark:text-slate-400">Transaksi hari ini</p><p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{stat?.txCount ?? 0} trx</p></div>
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/80"><p className="text-[10px] text-slate-500 dark:text-slate-400">Keuntungan hari ini</p><p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">{formatRp(stat?.netProfit ?? 0)}</p></div>
                  </div>
                </article>
              );
            })}
          </div>
          <form onSubmit={handleCreateOutlet} className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-4 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tambah Gerai Baru</h2>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nama Gerai</label><input type="text" value={outletName} maxLength={100} onChange={(e) => setOutletName(e.target.value)} placeholder={`Mis. Gerai ${outlets.length + 1} · Pasar Induk`} className={inputClass} /></div>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Alamat Lokasi</label><input type="text" value={outletAddress} onChange={(e) => setOutletAddress(e.target.value)} placeholder="Mis. Jl. Raya Pasar Induk Blok A-12" className={inputClass} /></div>
            <button type="submit" disabled={busy} className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"><Plus className="h-4 w-4" /><span>Simpan Gerai</span></button>
          </form>
        </div>
      )}

      {subTab === "pegawai" && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-8 dark:border-slate-800 dark:bg-[#111827]">
            {/* HP: kartu akun pegawai */}
            <ul className="-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80">
              {users.map((st) => (
                <li key={st.id} className={`space-y-1 px-5 py-3 ${!st.isActive ? "opacity-55" : ""}`}>
                  <div className="flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{st.name}</p>
                    <p className="shrink-0 font-mono text-sm whitespace-nowrap text-slate-500 dark:text-slate-400">{st.userCode}</p>
                  </div>
                  <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                    {st.outletName ?? "Semua Gerai"} · {formatLastLogin(st.lastLoginAt)}
                  </p>
                  {st.role === "STAFF" ? (
                    <div className="flex gap-2 pt-1">
                      <button type="button" disabled={busy} onClick={() => resetStaffPin(st)} className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-sm font-semibold text-[#00529C] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF]"><KeyRound className="h-4 w-4" /><span>Reset PIN</span></button>
                      <button type="button" role="switch" aria-checked={st.isActive} disabled={busy} onClick={() => toggleStaffActive(st)} className={`inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border text-sm font-semibold disabled:opacity-60 ${st.isActive ? "border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300" : "border-emerald-200 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300"}`}>{st.isActive ? "Nonaktifkan" : "Aktifkan"}</button>
                    </div>
                  ) : (
                    <span className="inline-block text-sm font-semibold text-[#15803D] dark:text-emerald-400">Owner · Akun Utama</span>
                  )}
                </li>
              ))}
            </ul>
            <div className="-mx-5 overflow-x-auto px-5 max-md:hidden">
              <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th className="py-3 pr-4">ID & Nama</th>
                    <th className="px-4 py-3">Penempatan Gerai</th>
                    <th className="px-4 py-3">Masuk Terakhir</th>
                    <th className="py-3 pl-4 text-right">Keamanan PIN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {users.map((st) => (
                    <tr key={st.id} className={!st.isActive ? "opacity-55" : ""}>
                      <td className="py-3.5 pr-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{st.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">{st.userCode} · {st.role === "OWNER" ? "Owner" : "Pegawai"}</p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{st.outletName ?? "Semua Gerai"}</td>
                      <td className="px-4 py-3.5 text-slate-500 dark:text-slate-400">{formatLastLogin(st.lastLoginAt)}</td>
                      <td className="py-3.5 pl-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {st.role === "STAFF" ? (
                            <>
                              <button type="button" disabled={busy} onClick={() => resetStaffPin(st)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-[#00529C] hover:bg-[#EBF4FC] disabled:opacity-60 dark:border-slate-700 dark:text-[#60B2FF] dark:hover:bg-white/10"><KeyRound className="h-3 w-3" /><span>Reset PIN</span></button>
                              <button type="button" role="switch" aria-checked={st.isActive} disabled={busy} onClick={() => toggleStaffActive(st)} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${st.isActive ? "border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300" : "border-emerald-200 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300"}`}>{st.isActive ? "Nonaktifkan" : "Aktifkan"}</button>
                            </>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#15803D] dark:text-emerald-400">Akun Utama</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <form onSubmit={handleCreateStaff} className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 xl:col-span-4 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Tambah Akun Kasir</h2>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Sistem otomatis menerbitkan kode akun & PIN awal 6 digit untuk kasir baru.</p>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nama Lengkap Pegawai</label><input type="text" value={staffName} maxLength={100} onChange={(e) => setStaffName(e.target.value)} placeholder="Mis. Andi Saputra" className={inputClass} /></div>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Penempatan Gerai</label><select value={staffOutletId} onChange={(e) => setStaffOutletId(e.target.value)} className={inputClass}>{outlets.filter((o) => o.isActive).map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}</select></div>
            <button type="submit" disabled={busy} className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"><Plus className="h-4 w-4" /><span>Buat Akun Pegawai</span></button>
          </form>
        </div>
      )}

      {ruleModalOpen && (
        <div role="dialog" aria-modal="true" onClick={() => { setRuleModalOpen(false); setEditingRule(null); }} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs max-md:items-end max-md:p-0">
          <form onSubmit={handleCreateRule} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] space-y-4 rounded-2xl max-md:max-h-[90dvh] max-md:max-w-none max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-b-none max-md:rounded-t-3xl max-md:pb-[calc(24px+env(safe-area-inset-bottom))] border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{editingRule ? "Ubah Aturan Tarif" : "Tambah Aturan Tarif"}</h2>
              <button type="button" onClick={() => setRuleModalOpen(false)} aria-label="Tutup modal tarif" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl max-md:h-11 max-md:w-11 text-slate-500"><X className="h-4 w-4" /></button>
            </div>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Produk</label><select value={ruleProdId} disabled={!!editingRule} onChange={(e) => setRuleProdId(e.target.value)} className={`${inputClass} disabled:opacity-70`}>{(editingRule ? products : activeProducts).map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}</select></div>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Cakupan Gerai</label><select value={ruleScope} disabled={!!editingRule} onChange={(e) => setRuleScope(e.target.value)} className={`${inputClass} disabled:opacity-70`}><option value="GLOBAL">Global (Semua Gerai)</option>{outlets.map((o) => (<option key={o.id} value={o.id}>Override · {o.name}</option>))}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Min. Nominal</label><input type="text" inputMode="numeric" value={ruleMin} onChange={(e) => setRuleMin(e.target.value.replace(/\D/g, ""))} className={`${inputClass} font-mono`} /></div>
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Maks. Nominal</label><input type="text" inputMode="numeric" value={ruleMax} onChange={(e) => setRuleMax(e.target.value.replace(/\D/g, ""))} className={`${inputClass} font-mono`} /></div>
            </div>
            <div><label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Tarif Dibayar Pelanggan (Rp)</label><input type="text" inputMode="numeric" value={ruleTarif} onChange={(e) => setRuleTarif(e.target.value.replace(/\D/g, ""))} className={`${inputClass} font-mono`} /><p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{editingRule ? "Produk dan cakupan tidak bisa diubah. Untuk cakupan lain, tambah aturan baru. " : ""}Rentang untuk produk & cakupan yang sama tidak boleh tumpang tindih.</p></div>
            <button type="submit" disabled={busy} className="h-11 w-full max-md:sticky max-md:bottom-0 max-md:z-10 cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]">{busy ? "Menyimpan…" : editingRule ? "Simpan Perubahan" : "Simpan Aturan Tarif"}</button>
          </form>
        </div>
      )}
    </div>
  );
}
