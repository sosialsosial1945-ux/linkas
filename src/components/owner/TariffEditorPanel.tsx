"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { AlertCircle, Calculator, Edit3, Plus, Power } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah } from "@/lib/utils";
import type {
  CalcMode,
  OutletDto,
  ProductDto,
  ProfitQuoteDto,
  ProfitRuleDto,
} from "@/types/api";

interface TariffEditorPanelProps {
  outlets: OutletDto[];
  products: ProductDto[];
  onNotify: (tone: "success" | "error" | "info", message: string) => void;
}

const MODE_OPTIONS: { value: CalcMode; label: string; desc: string }[] = [
  {
    value: "FLAT_TIER",
    label: "Admin Bulat",
    desc: "Biaya tetap per rentang nominal.",
  },
  {
    value: "PERCENTAGE",
    label: "Persentase (%)",
    desc: "Persentase nominal + min & pembulatan.",
  },
  {
    value: "SELL_MINUS_COST",
    label: "Harga Jual − Modal",
    desc: "Margin untuk pulsa, token, atau voucher.",
  },
];

function parseDigits(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Math.min(500_000_000, Number.parseInt(digits, 10)) : 0;
}

function formatInputDigits(n: number): string {
  return n ? n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function modeBadgeText(mode: CalcMode): string {
  if (mode === "PERCENTAGE") return "Persentase";
  if (mode === "SELL_MINUS_COST") return "Jual − Modal";
  return "Admin Bulat";
}

function formatRuleFormula(rule: ProfitRuleDto): string {
  if (rule.calcMode === "PERCENTAGE") {
    const pct = (rule.rateBps / 100).toFixed(2).replace(/\.00$/, "").replace(".", ",");
    const cap = rule.maxProfit ? ` · maks ${formatRupiah(rule.maxProfit)}` : "";
    return `${pct}% · min ${formatRupiah(rule.minProfit)}${cap} · bulat ${formatRupiah(rule.roundingUnit)}`;
  }
  if (rule.calcMode === "SELL_MINUS_COST") {
    return `Margin default ${formatRupiah(rule.profitAmount)}`;
  }
  return `Admin ${formatRupiah(rule.profitAmount)}`;
}

/**
 * Editor Tarif 3 Mode (BR-01) + Simulasi Live Quote untuk SCR-10.
 * - Mendukung tarif global (`outletId = null`) dan override per gerai.
 * - Persentase dikonversi ke integer basis point (`rateBps`, 1% = 100 bps) tanpa float uang.
 */
export function TariffEditorPanel({ outlets, products, onNotify }: TariffEditorPanelProps) {
  const tableCaptionId = useId();
  const editDialogTitleId = useId();
  const editDialogRef = useRef<HTMLDialogElement>(null);

  const [rules, setRules] = useState<ProfitRuleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterProductId, setFilterProductId] = useState<string>("");
  const [filterOutletId, setFilterOutletId] = useState<string>("");
  const [showInactive, setShowInactive] = useState(false);

  // Form Tambah Aturan Tarif
  const [formProductId, setFormProductId] = useState<string>("");
  const [formOutletId, setFormOutletId] = useState<string>(""); // "" = Global
  const [calcMode, setCalcMode] = useState<CalcMode>("FLAT_TIER");
  const [minAmount, setMinAmount] = useState<number>(10_000);
  const [maxAmount, setMaxAmount] = useState<number>(1_000_000);
  const [profitAmount, setProfitAmount] = useState<number>(5_000);
  const [ratePercentText, setRatePercentText] = useState<string>("0.5");
  const [minProfit, setMinProfit] = useState<number>(3_000);
  const [maxProfit, setMaxProfit] = useState<number>(0);
  const [roundingUnit, setRoundingUnit] = useState<1 | 500 | 1000>(1000);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal Edit Aturan Tarif
  const [editTarget, setEditTarget] = useState<ProfitRuleDto | null>(null);
  const [editMode, setEditMode] = useState<CalcMode>("FLAT_TIER");
  const [editMin, setEditMin] = useState<number>(0);
  const [editMax, setEditMax] = useState<number>(0);
  const [editProfit, setEditProfit] = useState<number>(0);
  const [editRateText, setEditRateText] = useState<string>("0.5");
  const [editMinProfit, setEditMinProfit] = useState<number>(0);
  const [editMaxProfit, setEditMaxProfit] = useState<number>(0);
  const [editRounding, setEditRounding] = useState<1 | 500 | 1000>(1000);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Live Simulasi Tarif (GET /api/v1/profit-rules/quote)
  const [simProductId, setSimProductId] = useState<string>("");
  const [simOutletId, setSimOutletId] = useState<string>("");
  const [simAmount, setSimAmount] = useState<number>(500_000);
  const [simQuote, setSimQuote] = useState<ProfitQuoteDto | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const outletMap = useMemo(() => new Map(outlets.map((o) => [o.id, o])), [outlets]);

  useEffect(() => {
    const firstActive = products.find((p) => p.isActive);
    if (firstActive) {
      setFormProductId((curr) => curr || firstActive.id);
      setSimProductId((curr) => curr || firstActive.id);
    }
  }, [products]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterProductId) params.set("productId", filterProductId);
      if (filterOutletId) params.set("outletId", filterOutletId);
      if (showInactive) params.set("includeInactive", "true");
      const list = await apiFetch<ProfitRuleDto[]>(
        `/api/v1/profit-rules?${params.toString()}`
      );
      setRules(list);
    } catch (err) {
      onNotify(
        "error",
        err instanceof LinkKasApiError ? err.message : "Gagal memuat daftar tarif."
      );
    } finally {
      setLoading(false);
    }
  }, [filterOutletId, filterProductId, onNotify, showInactive]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  // Live simulator quote fetch (debounced)
  useEffect(() => {
    if (!simProductId || simAmount < 1_000) {
      setSimQuote(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSimLoading(true);
      try {
        const params = new URLSearchParams({
          productId: simProductId,
          amount: String(simAmount),
        });
        if (simOutletId) params.set("outletId", simOutletId);
        const q = await apiFetch<ProfitQuoteDto>(
          `/api/v1/profit-rules/quote?${params.toString()}`
        );
        setSimQuote(q);
      } catch {
        setSimQuote(null);
      } finally {
        setSimLoading(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [simAmount, simOutletId, simProductId, rules]);

  useEffect(() => {
    const d = editDialogRef.current;
    if (!d) return;
    if (editTarget && !d.open) d.showModal();
    else if (!editTarget && d.open) d.close();
  }, [editTarget]);

  const parsePercentToBps = (raw: string): number => {
    const normalized = raw.replace(",", ".").trim();
    const val = Number.parseFloat(normalized);
    if (!Number.isFinite(val)) return 0;
    return Math.round(val * 100);
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formProductId) {
      setFormError("Pilih produk terlebih dahulu.");
      return;
    }
    if (minAmount < 1 || maxAmount < minAmount) {
      setFormError("Nominal maksimal harus lebih besar atau sama dengan nominal minimal.");
      return;
    }

    const rateBps = calcMode === "PERCENTAGE" ? parsePercentToBps(ratePercentText) : 0;
    if (calcMode === "PERCENTAGE" && (rateBps < 1 || rateBps > 2500)) {
      setFormError("Persentase tarif harus antara 0,01% sampai 25%.");
      return;
    }

    setFormBusy(true);
    try {
      await apiFetch("/api/v1/profit-rules", {
        method: "POST",
        body: {
          outletId: formOutletId || null,
          productId: formProductId,
          calcMode,
          minAmount,
          maxAmount,
          profitAmount: calcMode === "PERCENTAGE" ? 0 : profitAmount,
          rateBps,
          minProfit: calcMode === "PERCENTAGE" ? minProfit : 0,
          maxProfit: calcMode === "PERCENTAGE" && maxProfit > 0 ? maxProfit : null,
          roundingUnit: calcMode === "PERCENTAGE" ? roundingUnit : 1000,
        },
      });
      onNotify(
        "success",
        "Aturan tarif baru disimpan dan berlaku otomatis untuk transaksi berikutnya."
      );
      await loadRules();
    } catch (err) {
      setFormError(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal menyimpan aturan tarif. Periksa apakah rentang tumpang tindih."
      );
    } finally {
      setFormBusy(false);
    }
  };

  const openEdit = (rule: ProfitRuleDto) => {
    setEditTarget(rule);
    setEditMode(rule.calcMode);
    setEditMin(rule.minAmount);
    setEditMax(rule.maxAmount);
    setEditProfit(rule.profitAmount);
    setEditRateText((rule.rateBps / 100).toString());
    setEditMinProfit(rule.minProfit);
    setEditMaxProfit(rule.maxProfit ?? 0);
    setEditRounding(
      rule.roundingUnit === 1 || rule.roundingUnit === 500 ? rule.roundingUnit : 1000
    );
    setEditError(null);
  };

  const handleUpdateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);
    const rateBps = editMode === "PERCENTAGE" ? parsePercentToBps(editRateText) : 0;
    if (editMode === "PERCENTAGE" && (rateBps < 1 || rateBps > 2500)) {
      setEditError("Persentase tarif harus antara 0,01% sampai 25%.");
      return;
    }

    setEditBusy(true);
    try {
      const payload: Record<string, unknown> = {
        calcMode: editMode,
        minAmount: editMin,
        maxAmount: editMax,
        profitAmount: editMode === "PERCENTAGE" ? 0 : editProfit,
        rateBps,
        minProfit: editMode === "PERCENTAGE" ? editMinProfit : 0,
        roundingUnit: editMode === "PERCENTAGE" ? editRounding : 1000,
      };
      if (editMode === "PERCENTAGE" && editMaxProfit > 0) {
        payload.maxProfit = editMaxProfit;
      }

      await apiFetch(`/api/v1/profit-rules/${editTarget.id}`, {
        method: "PATCH",
        body: payload,
      });
      if (editDialogRef.current) editDialogRef.current.returnValue = "";
      setEditTarget(null);
      onNotify("success", "Aturan tarif diperbarui. Perubahan hanya berlaku untuk transaksi baru.");
      await loadRules();
    } catch (err) {
      setEditError(
        err instanceof LinkKasApiError ? err.message : "Gagal memperbarui aturan tarif."
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleToggleRule = async (rule: ProfitRuleDto) => {
    try {
      await apiFetch(`/api/v1/profit-rules/${rule.id}`, {
        method: "PATCH",
        body: { isActive: !rule.isActive },
      });
      onNotify(
        "success",
        rule.isActive ? "Aturan tarif dinonaktifkan." : "Aturan tarif diaktifkan kembali."
      );
      await loadRules();
    } catch (err) {
      onNotify(
        "error",
        err instanceof LinkKasApiError ? err.message : "Gagal mengubah status aturan tarif."
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Live Simulasi Tarif (BR-01) */}
      <section
        className="rounded-3xl border p-5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            <h2 className="text-base font-bold">Simulasi tarif</h2>
          </div>
          <div
            className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border"
            style={{ backgroundColor: "var(--bg-mascot-frame)", borderColor: "var(--border-subtle)" }}
          >
            <Image
              src="/illustrations/atur-tarif.webp"
              alt=""
              width={44}
              height={44}
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label htmlFor="sim-prod" className="mb-1 block text-xs font-semibold">
              Produk
            </label>
            <select
              id="sim-prod"
              value={simProductId}
              onChange={(e) => setSimProductId(e.target.value)}
              className="lk-input min-h-[42px] py-2 text-xs"
            >
              {products
                .filter((p) => p.isActive)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="sim-outlet" className="mb-1 block text-xs font-semibold">
              Gerai uji
            </label>
            <select
              id="sim-outlet"
              value={simOutletId}
              onChange={(e) => setSimOutletId(e.target.value)}
              className="lk-input min-h-[42px] py-2 text-xs"
            >
              <option value="">Tarif Global (Semua Gerai)</option>
              {outlets
                .filter((o) => o.isActive)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="sim-amount" className="mb-1 block text-xs font-semibold">
              Nominal pokok (Rp)
            </label>
            <input
              id="sim-amount"
              type="text"
              inputMode="numeric"
              value={formatInputDigits(simAmount)}
              onChange={(e) => setSimAmount(parseDigits(e.target.value))}
              className="lk-input tabular-rupiah min-h-[42px] py-2 text-xs"
            />
          </div>
          <div
            className="flex flex-col justify-center rounded-2xl border px-3.5 py-2.5"
            style={{
              backgroundColor: "var(--accent-primary-soft)",
              borderColor: "color-mix(in srgb, var(--accent-primary) 25%, transparent)",
            }}
          >
            <span className="text-[11px] font-semibold" style={{ color: "var(--accent-primary)" }}>
              Hasil simulasi {simLoading ? "…" : simQuote?.calcMode ? `(${modeBadgeText(simQuote.calcMode)})` : ""}
            </span>
            {simQuote ? (
              <div className="mt-0.5">
                <p className="tabular-rupiah text-base font-bold" style={{ color: "var(--accent-primary)" }}>
                  Admin {formatRupiah(simQuote.profitAmount)}
                </p>
                <p className="tabular-rupiah text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  Total {formatRupiah(simQuote.totalAmount)} · Laba bersih{" "}
                  {formatRupiah(simQuote.netProfit)}
                </p>
              </div>
            ) : (
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                Belum ada tarif cocok
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Form Tambah Aturan Tarif */}
        <section
          className="rounded-3xl border p-5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <h2 className="text-base font-bold">Tambah tarif</h2>

          {formError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--status-danger-soft)",
                color: "var(--status-danger)",
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleCreateRule} className="mt-4 space-y-3">
            <div>
              <label htmlFor="trf-prod" className="mb-1 block text-xs font-semibold">
                Produk
              </label>
              <select
                id="trf-prod"
                value={formProductId}
                onChange={(e) => setFormProductId(e.target.value)}
                className="lk-input min-h-[42px] py-2 text-sm"
              >
                {products
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor="trf-outlet" className="mb-1 block text-xs font-semibold">
                Berlaku untuk
              </label>
              <select
                id="trf-outlet"
                value={formOutletId}
                onChange={(e) => setFormOutletId(e.target.value)}
                className="lk-input min-h-[42px] py-2 text-sm"
              >
                <option value="">Global (Semua Gerai)</option>
                {outlets
                  .filter((o) => o.isActive)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      Khusus {o.code} · {o.name}
                    </option>
                  ))}
              </select>
            </div>

            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-xs font-semibold">Mode perhitungan (BR-01)</legend>
              {MODE_OPTIONS.map((m) => (
                <label key={m.value} className="lk-radio-tile py-2">
                  <input
                    type="radio"
                    name="tariffCalcMode"
                    value={m.value}
                    checked={calcMode === m.value}
                    onChange={() => setCalcMode(m.value)}
                    className="h-4 w-4 shrink-0"
                  />
                  <span>
                    <span className="block text-xs font-bold">{m.label}</span>
                    <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {m.desc}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="trf-min" className="mb-1 block text-xs font-semibold">
                  Nominal minimal
                </label>
                <input
                  id="trf-min"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(minAmount)}
                  onChange={(e) => setMinAmount(parseDigits(e.target.value))}
                  className="lk-input tabular-rupiah min-h-[42px] py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="trf-max" className="mb-1 block text-xs font-semibold">
                  Nominal maksimal
                </label>
                <input
                  id="trf-max"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(maxAmount)}
                  onChange={(e) => setMaxAmount(parseDigits(e.target.value))}
                  className="lk-input tabular-rupiah min-h-[42px] py-2 text-sm"
                />
              </div>
            </div>

            {calcMode === "PERCENTAGE" ? (
              <div className="space-y-2.5 rounded-2xl border p-3" style={{ borderColor: "var(--border-subtle)" }}>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="trf-pct" className="mb-1 block text-xs font-semibold">
                      Persentase (%)
                    </label>
                    <input
                      id="trf-pct"
                      type="text"
                      inputMode="decimal"
                      value={ratePercentText}
                      onChange={(e) => setRatePercentText(e.target.value)}
                      placeholder="Contoh: 0.5"
                      className="lk-input tabular-rupiah min-h-[40px] py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="trf-round" className="mb-1 block text-xs font-semibold">
                      Pembulatan
                    </label>
                    <select
                      id="trf-round"
                      value={roundingUnit}
                      onChange={(e) => setRoundingUnit(Number(e.target.value) as 1 | 500 | 1000)}
                      className="lk-input min-h-[40px] py-1.5 text-xs"
                    >
                      <option value={1000}>Rp1.000</option>
                      <option value={500}>Rp500</option>
                      <option value={1}>Rp1 (tanpa bulat)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="trf-minp" className="mb-1 block text-xs font-semibold">
                      Admin minimal
                    </label>
                    <input
                      id="trf-minp"
                      type="text"
                      inputMode="numeric"
                      value={formatInputDigits(minProfit)}
                      onChange={(e) => setMinProfit(parseDigits(e.target.value))}
                      className="lk-input tabular-rupiah min-h-[40px] py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="trf-maxp" className="mb-1 block text-xs font-semibold">
                      Admin maks (opsional)
                    </label>
                    <input
                      id="trf-maxp"
                      type="text"
                      inputMode="numeric"
                      value={formatInputDigits(maxProfit)}
                      onChange={(e) => setMaxProfit(parseDigits(e.target.value))}
                      placeholder="Kosong = tanpa batas"
                      className="lk-input tabular-rupiah min-h-[40px] py-1.5 text-sm"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="trf-profit" className="mb-1 block text-xs font-semibold">
                  {calcMode === "SELL_MINUS_COST"
                    ? "Margin bawaan (Rp)"
                    : "Biaya admin / keuntungan (Rp)"}
                </label>
                <input
                  id="trf-profit"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatInputDigits(profitAmount)}
                  onChange={(e) => setProfitAmount(parseDigits(e.target.value))}
                  className="lk-input tabular-rupiah min-h-[42px] py-2 text-sm"
                />
              </div>
            )}

            <button type="submit" disabled={formBusy} className="lk-btn-primary w-full">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{formBusy ? "Menyimpan…" : "Simpan Aturan Tarif"}</span>
            </button>
          </form>
        </section>

        {/* Tabel Daftar Aturan Tarif */}
        <section className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter produk tarif"
              value={filterProductId}
              onChange={(e) => setFilterProductId(e.target.value)}
              className="lk-input min-h-[42px] w-auto py-2 text-xs"
            >
              <option value="">Semua produk</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter gerai tarif"
              value={filterOutletId}
              onChange={(e) => setFilterOutletId(e.target.value)}
              className="lk-input min-h-[42px] w-auto py-2 text-xs"
            >
              <option value="">Semua (Global &amp; Override)</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  Override {o.code} · {o.name}
                </option>
              ))}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
                className="h-4 w-4"
              />
              <span>Tampilkan nonaktif</span>
            </label>
          </div>

          <h2 id={tableCaptionId} className="text-sm font-bold">
            Daftar aturan tarif ({rules.length} aturan)
          </h2>

          {loading ? (
            <div className="h-44 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          ) : rules.length === 0 ? (
            <div
              className="rounded-3xl border p-8 text-center text-xs"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              Belum ada aturan tarif pada filter ini.
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="lk-table-wrapper"
            >
              <table className="lk-table lk-table-stackable">
                <thead>
                  <tr>
                    <th scope="col">Produk &amp; Cakupan</th>
                    <th scope="col">Rentang Nominal</th>
                    <th scope="col">Mode &amp; Rumus</th>
                    <th scope="col">Status</th>
                    <th scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => {
                    const prod = productMap.get(r.productId);
                    const out = r.outletId ? outletMap.get(r.outletId) : null;
                    return (
                      <tr key={r.id}>
                        <th scope="row">
                          <span className="block text-xs font-bold">
                            {prod?.name ?? "Produk"}
                          </span>
                          <span className="block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                            {out ? `Override ${out.code} · ${out.name}` : "Global (Semua Gerai)"}
                          </span>
                        </th>
                        <td data-label="Rentang Nominal" className="tabular-rupiah text-xs">
                          {formatRupiah(r.minAmount)} – {formatRupiah(r.maxAmount)}
                        </td>
                        <td data-label="Mode & Rumus" className="text-xs">
                          <span
                            className="mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            {modeBadgeText(r.calcMode)}
                          </span>
                          <span className="tabular-rupiah font-semibold">
                            {formatRuleFormula(r)}
                          </span>
                        </td>
                        <td data-label="Status">
                          <StatusBadge
                            tone={r.isActive ? "success" : "danger"}
                            label={r.isActive ? "Aktif" : "Nonaktif"}
                          />
                        </td>
                        <td data-label="Aksi">
                          <div className="flex items-center justify-end gap-1.5 sm:justify-start">
                            <button
                              type="button"
                              onClick={() => openEdit(r)}
                              aria-label="Ubah aturan tarif"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"
                              style={{
                                backgroundColor: "var(--bg-elevated)",
                                borderColor: "var(--border-subtle)",
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleRule(r)}
                              aria-label={r.isActive ? "Nonaktifkan tarif" : "Aktifkan tarif"}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                              style={{
                                backgroundColor: "var(--bg-surface)",
                                borderColor: "var(--border-strong)",
                                color: r.isActive ? "var(--status-danger)" : "var(--status-success)",
                              }}
                            >
                              <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Modal Edit Aturan Tarif */}
      <dialog
        ref={editDialogRef}
        className="lk-dialog"
        aria-labelledby={editDialogTitleId}
        onClose={() => {
          if (editDialogRef.current) editDialogRef.current.returnValue = "";
          setEditTarget(null);
        }}
      >
        {editTarget && (
          <form onSubmit={handleUpdateRule} className="p-6">
            <h1 id={editDialogTitleId} className="text-lg font-bold">
              Ubah aturan tarif
            </h1>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              {productMap.get(editTarget.productId)?.name} · Perubahan hanya memengaruhi transaksi
              baru dan tidak mengubah riwayat lama.
            </p>
            {editError && (
              <p
                role="alert"
                className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                }}
              >
                {editError}
              </p>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="ed-mode" className="mb-1 block text-xs font-semibold">
                  Mode perhitungan
                </label>
                <select
                  id="ed-mode"
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as CalcMode)}
                  className="lk-input"
                >
                  {MODE_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ed-min" className="mb-1 block text-xs font-semibold">
                    Nominal minimal
                  </label>
                  <input
                    id="ed-min"
                    type="text"
                    inputMode="numeric"
                    value={formatInputDigits(editMin)}
                    onChange={(e) => setEditMin(parseDigits(e.target.value))}
                    className="lk-input tabular-rupiah"
                  />
                </div>
                <div>
                  <label htmlFor="ed-max" className="mb-1 block text-xs font-semibold">
                    Nominal maksimal
                  </label>
                  <input
                    id="ed-max"
                    type="text"
                    inputMode="numeric"
                    value={formatInputDigits(editMax)}
                    onChange={(e) => setEditMax(parseDigits(e.target.value))}
                    className="lk-input tabular-rupiah"
                  />
                </div>
              </div>

              {editMode === "PERCENTAGE" ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="ed-rate" className="mb-1 block text-xs font-semibold">
                      Persentase (%)
                    </label>
                    <input
                      id="ed-rate"
                      type="text"
                      inputMode="decimal"
                      value={editRateText}
                      onChange={(e) => setEditRateText(e.target.value)}
                      className="lk-input tabular-rupiah"
                    />
                  </div>
                  <div>
                    <label htmlFor="ed-round" className="mb-1 block text-xs font-semibold">
                      Pembulatan
                    </label>
                    <select
                      id="ed-round"
                      value={editRounding}
                      onChange={(e) => setEditRounding(Number(e.target.value) as 1 | 500 | 1000)}
                      className="lk-input"
                    >
                      <option value={1000}>Rp1.000</option>
                      <option value={500}>Rp500</option>
                      <option value={1}>Rp1</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ed-minp" className="mb-1 block text-xs font-semibold">
                      Admin minimal
                    </label>
                    <input
                      id="ed-minp"
                      type="text"
                      inputMode="numeric"
                      value={formatInputDigits(editMinProfit)}
                      onChange={(e) => setEditMinProfit(parseDigits(e.target.value))}
                      className="lk-input tabular-rupiah"
                    />
                  </div>
                  <div>
                    <label htmlFor="ed-maxp" className="mb-1 block text-xs font-semibold">
                      Admin maks
                    </label>
                    <input
                      id="ed-maxp"
                      type="text"
                      inputMode="numeric"
                      value={formatInputDigits(editMaxProfit)}
                      onChange={(e) => setEditMaxProfit(parseDigits(e.target.value))}
                      className="lk-input tabular-rupiah"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="ed-profit" className="mb-1 block text-xs font-semibold">
                    Keuntungan / admin (Rp)
                  </label>
                  <input
                    id="ed-profit"
                    type="text"
                    inputMode="numeric"
                    value={formatInputDigits(editProfit)}
                    onChange={(e) => setEditProfit(parseDigits(e.target.value))}
                    className="lk-input tabular-rupiah"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditTarget(null)}
                className="lk-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button type="submit" disabled={editBusy} className="lk-btn-primary w-full sm:w-auto">
                {editBusy ? "Menyimpan…" : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
