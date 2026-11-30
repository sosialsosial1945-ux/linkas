"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Building2, Download, Eye, RotateCcw, Store } from "lucide-react";
import { apiFetch, downloadCsvExport } from "@/lib/api/client";
import { useOwnerContext } from "@/components/layout/OwnerContext";
import { LetterDrop } from "@/components/linkas/TextFx";
import { LinkasCalendarPopover } from "@/components/linkas/LinkasOwnerCharts";
import { formatDateId, todayBusinessDate } from "@/lib/linkas/owner-range";
import { LinkasIllustration } from "@/components/linkas/LinkasBrand";
import { OutletLink, rowButtonProps } from "@/components/owner/OutletLink";
import { MobileFilterBar, MobileSheet, SheetChip, SheetGroup, sheetSelectClass, shiftIsoDate } from "@/components/owner/MobileSheet";
import type { VoidNoteMap } from "@/components/linkas/LinkasReceiptModal";
import {
  CHANNEL_LABEL,
  CHANNEL_OPTIONS,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHOD_OPTIONS,
  PROVIDER_OPTIONS,
  TX_STATUS_LABEL,
  formatRp,
  formatTxTitle,
  timeLabelWib,
} from "@/lib/linkas/format";
import type {
  DashboardReportResponse,
  ListTransactionsResponse,
  ListVoidRequestsResponse,
  PaymentMethod,
  TransactionDto,
  TxChannel,
  TxStatus,
} from "@/types/api";

const PAGE_SIZE = 100;

function TransaksiPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { outlets, products, selectedDate, setSelectedDate, notify, openReceipt } = useOwnerContext();

  const [txOutlet, setTxOutlet] = useState<string>(searchParams.get("outletId") ?? "ALL");
  const detailRef = useRef<HTMLDivElement>(null);
  /** Klik kartu gerai: fokus ke gerai itu lalu gulir ke detail transaksinya. */
  const focusOutlet = (id: string) => {
    setTxOutlet(id);
    window.requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const [txProduct, setTxProduct] = useState<string>(searchParams.get("productId") ?? "ALL");
  const [txProvider, setTxProvider] = useState<string>(searchParams.get("provider") ?? "ALL");
  const [txMethod, setTxMethod] = useState<"ALL" | PaymentMethod>("ALL");
  const [txChannel, setTxChannel] = useState<"ALL" | TxChannel>("ALL");
  const [txStatus, setTxStatus] = useState<"ALL" | TxStatus>("ALL");
  const [search, setSearch] = useState<string>(searchParams.get("q") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  const [rows, setRows] = useState<TransactionDto[]>([]);
  const [summary, setSummary] = useState<ListTransactionsResponse["summary"] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [voidNotes, setVoidNotes] = useState<VoidNoteMap>({});
  // Filter HP: draf di bottom sheet, diterapkan lewat tombol "Terapkan".
  const [filterOpen, setFilterOpen] = useState(false);
  const [draft, setDraft] = useState({ date: selectedDate, outlet: "ALL", product: "ALL", provider: "ALL", method: "ALL", channel: "ALL", status: "ALL" });

  // Sinkronkan parameter URL (dari kartu Ringkasan) ke filter.
  useEffect(() => {
    const o = searchParams.get("outletId");
    const p = searchParams.get("provider");
    const pr = searchParams.get("productId");
    const q = searchParams.get("q");
    if (o !== null) setTxOutlet(o || "ALL");
    if (p !== null) setTxProvider(p || "ALL");
    if (pr !== null) setTxProduct(pr || "ALL");
    if (q !== null) {
      setSearch(q);
      setDebouncedSearch(q);
    }
  }, [searchParams]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const listParams = useMemo(() => {
    const params = new URLSearchParams({ startDate: selectedDate, endDate: selectedDate, pageSize: String(PAGE_SIZE) });
    if (txOutlet !== "ALL") params.set("outletId", txOutlet);
    if (txProduct !== "ALL") params.set("productId", txProduct);
    if (txProvider !== "ALL") params.set("provider", txProvider);
    if (txMethod !== "ALL") params.set("paymentMethod", txMethod);
    if (txChannel !== "ALL") params.set("channel", txChannel);
    if (txStatus !== "ALL") params.set("status", txStatus);
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    return params;
  }, [debouncedSearch, selectedDate, txChannel, txMethod, txOutlet, txProduct, txProvider, txStatus]);

  const loadPage = useCallback(
    async (nextPage: number, append: boolean) => {
      setLoading(true);
      try {
        const params = new URLSearchParams(listParams);
        params.set("page", String(nextPage));
        const res = await apiFetch<ListTransactionsResponse>(`/api/v1/transactions?${params.toString()}`);
        setRows((prev) => (append ? [...prev, ...res.data] : res.data));
        setSummary(res.summary);
        setTotal(res.meta.total);
        setPage(nextPage);
      } catch (err) {
        notify(err instanceof Error ? err.message : "Daftar transaksi belum bisa dimuat.", "error");
      } finally {
        setLoading(false);
      }
    },
    [listParams, notify]
  );

  useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  // Kartu per gerai + ringkasan keseluruhan untuk tanggal terpilih; catatan alasan batal untuk struk.
  useEffect(() => {
    let active = true;
    apiFetch<DashboardReportResponse>(`/api/v1/reports/dashboard?startDate=${selectedDate}&endDate=${selectedDate}`)
      .then((rep) => {
        if (active) setReport(rep);
      })
      .catch(() => {});
    apiFetch<ListVoidRequestsResponse>(`/api/v1/void-requests?startDate=${selectedDate}&endDate=${selectedDate}&pageSize=100`)
      .then((res) => {
        if (!active) return;
        const notes: VoidNoteMap = {};
        for (const v of res.data) notes[v.transactionId] = { reason: v.reason, ownerNote: v.ownerNote };
        setVoidNotes(notes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedDate]);

  const outletCards = useMemo(
    () =>
      outlets
        .filter((o) => o.isActive)
        .map((o) => {
          const stat = report?.byOutlet.find((r) => r.outletId === o.id);
          return {
            outlet: o,
            activeCount: stat?.txCount ?? 0,
            omzet: stat?.totalTurnover ?? 0,
            profit: stat?.grossProfit ?? 0,
            pending: stat?.pendingVoidCount ?? 0,
          };
        }),
    [outlets, report]
  );
  const allStats = {
    activeCount: report?.kpi.activeTxCount ?? 0,
    omzet: report?.kpi.totalTurnover ?? 0,
    profit: report?.kpi.grossProfit ?? 0,
  };
  const selectedOutletObj = outlets.find((o) => o.id === txOutlet) ?? null;

  const providerOptions = useMemo(() => {
    const set = new Set<string>([...PROVIDER_OPTIONS.BANK, ...PROVIDER_OPTIONS.EWALLET, ...PROVIDER_OPTIONS.BILLER, ...PROVIDER_OPTIONS.OPERATOR]);
    for (const r of rows) if (r.provider) set.add(r.provider);
    if (txProvider !== "ALL") set.add(txProvider);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [rows, txProvider]);

  const resetFilters = () => {
    setTxOutlet("ALL");
    setTxProduct("ALL");
    setTxProvider("ALL");
    setTxMethod("ALL");
    setTxChannel("ALL");
    setTxStatus("ALL");
    setSearch("");
    setDebouncedSearch("");
    router.replace("/owner/transaksi");
  };

  const handleExportCsv = async () => {
    try {
      const outletParam = txOutlet !== "ALL" ? `&outletId=${txOutlet}` : "";
      const filename = await downloadCsvExport(
        `/api/v1/exports/report?type=transactions&startDate=${selectedDate}&endDate=${selectedDate}${outletParam}`,
        `linkas-transaksi-${selectedDate}.csv`
      );
      notify(`Ekspor CSV berhasil (${filename}).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Ekspor CSV gagal.", "error");
    }
  };

  const todayIso = todayBusinessDate();
  const selectClass =
    "h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            <LetterDrop text={selectedOutletObj ? `Transaksi · ${selectedOutletObj.name}` : "Transaksi Seluruh Gerai"} />
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pilih gerai terlebih dahulu untuk memantau transaksi per lokasi, atau pilih Semua Gerai untuk tampilan keseluruhan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <div className="max-md:hidden">
            <LinkasCalendarPopover selectedDate={selectedDate} onSelectDate={(iso) => setSelectedDate(iso)} />
          </div>
          {selectedOutletObj && (
            <Link
              href={`/owner/gerai/${selectedOutletObj.id}`}
              className="inline-flex h-9 items-center rounded-xl border border-[#00529C]/25 bg-white px-3.5 text-xs font-semibold text-[#00529C] hover:bg-[#EBF4FC] max-md:h-11 dark:border-[#60B2FF]/30 dark:bg-[#111827] dark:text-[#60B2FF]"
            >
              Detail gerai →
            </Link>
          )}
          {selectedOutletObj && (
            <button
              type="button"
              onClick={() => setTxOutlet("ALL")}
              className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#00529C] dark:border-slate-700 dark:bg-[#111827] dark:text-slate-200"
            >
              Lihat Keseluruhan
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#00529C] px-4 text-xs font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0] dark:hover:bg-[#1679D4]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Ekspor CSV</span>
          </button>
        </div>
      </div>

      <MobileFilterBar
        summary={`${selectedDate === todayIso ? "Hari ini" : selectedDate === shiftIsoDate(todayIso, -1) ? "Kemarin" : formatDateId(selectedDate)} · ${selectedOutletObj ? selectedOutletObj.name : "Semua gerai"}`}
        activeCount={[txProduct, txProvider, txMethod, txChannel, txStatus].filter((v) => v !== "ALL").length}
        onOpen={() => {
          setDraft({ date: selectedDate, outlet: txOutlet, product: txProduct, provider: txProvider, method: txMethod, channel: txChannel, status: txStatus });
          setFilterOpen(true);
        }}
      />

      {/* Pilih gerai */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2 max-md:flex-col max-md:items-start max-md:gap-1">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
            <Store className="h-4 w-4 text-[#00529C] dark:text-[#60B2FF]" />
            <span>Pilih Gerai ({outletCards.length} Gerai Aktif)</span>
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400"><span className="md:hidden">Ketuk gerai untuk melihat detail transaksinya, atau pilih Keseluruhan</span><span className="max-md:hidden">Klik gerai untuk melihat detail transaksinya, atau pilih Keseluruhan</span></span>
        </div>

        <div className="grid grid-cols-1 gap-3 max-md:-mx-4 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:scroll-px-4 max-md:overflow-x-auto max-md:px-4 max-md:pb-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {outletCards.map((item) => {
            const selected = txOutlet === item.outlet.id;
            return (
              <button
                key={item.outlet.id}
                type="button"
                onClick={() => focusOutlet(item.outlet.id)}
                className={`cursor-pointer space-y-2.5 rounded-2xl border p-4 text-left transition-all max-md:w-[210px] max-md:shrink-0 max-md:snap-start ${
                  selected
                    ? "border-[#00529C] bg-[#00529C] text-white shadow-sm dark:border-[#3898F0] dark:bg-[#004485]"
                    : "border-slate-200/80 bg-white hover:border-[#00529C]/60 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-[#3898F0]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${selected ? "bg-white/15 text-white" : "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"}`}>
                    {item.outlet.code}
                  </span>
                  <span className={`font-mono text-[11px] font-semibold ${selected ? "text-white/80" : "text-slate-400"}`}>{item.activeCount} trx aktif</span>
                </div>
                <div>
                  <p className={`truncate font-display text-sm font-bold ${selected ? "text-white" : "text-slate-900 dark:text-white"}`}>{item.outlet.name}</p>
                  <p className={`mt-0.5 truncate text-[11px] ${selected ? "text-white/75" : "text-slate-500 dark:text-slate-400"}`}>{item.outlet.address ?? ""}</p>
                </div>
                <div className={`flex items-center justify-between border-t pt-2 font-mono text-xs tabular-nums ${selected ? "border-white/15 text-white" : "border-slate-100 dark:border-slate-800"}`}>
                  <span className={selected ? "text-white/85" : "text-slate-600 dark:text-slate-300"}>{formatRp(item.omzet)}</span>
                  <span className={`font-bold ${selected ? "text-emerald-300" : "text-[#15803D] dark:text-emerald-400"}`}>+{formatRp(item.profit)}</span>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setTxOutlet("ALL")}
            className={`cursor-pointer space-y-2.5 rounded-2xl border p-4 text-left transition-all max-md:w-[210px] max-md:shrink-0 max-md:snap-start ${
              txOutlet === "ALL"
                ? "border-[#00529C] bg-[#00529C] text-white shadow-sm dark:border-[#3898F0] dark:bg-[#004485]"
                : "border-dashed border-slate-300 bg-slate-50 hover:border-[#00529C] dark:border-slate-700 dark:bg-slate-800/40"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${txOutlet === "ALL" ? "bg-white/15 text-white" : "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400"}`}>
                <Building2 className="h-3 w-3" />
                SEMUA
              </span>
              <span className={`font-mono text-[11px] font-semibold ${txOutlet === "ALL" ? "text-white/80" : "text-slate-400"}`}>{allStats.activeCount} trx aktif</span>
            </div>
            <div>
              <p className={`font-display text-sm font-bold ${txOutlet === "ALL" ? "text-white" : "text-slate-900 dark:text-white"}`}>Semua Gerai (Keseluruhan)</p>
              <p className={`mt-0.5 text-[11px] ${txOutlet === "ALL" ? "text-white/75" : "text-slate-500 dark:text-slate-400"}`}>Gabungan seluruh {outletCards.length} gerai</p>
            </div>
            <div className={`flex items-center justify-between border-t pt-2 font-mono text-xs tabular-nums ${txOutlet === "ALL" ? "border-white/15 text-white" : "border-slate-200 dark:border-slate-700"}`}>
              <span className={txOutlet === "ALL" ? "text-white/85" : "text-slate-600 dark:text-slate-300"}>{formatRp(allStats.omzet)}</span>
              <span className={`font-bold ${txOutlet === "ALL" ? "text-emerald-300" : "text-[#15803D] dark:text-emerald-400"}`}>+{formatRp(allStats.profit)}</span>
            </div>
          </button>
        </div>
      </section>

      {/* 4 metrik ringkas + detail transaksi gerai terpilih */}
      <div ref={detailRef} className="grid scroll-mt-24 grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { label: "Trx Aktif", value: String(summary?.count ?? 0), cls: "text-slate-900 dark:text-white" },
          { label: "Total Omzet", value: formatRp(summary?.totalPrincipal ?? 0), cls: "text-slate-900 dark:text-white" },
          { label: "Keuntungan Bersih", value: formatRp(summary?.totalProfit ?? 0), cls: "text-[#15803D] dark:text-emerald-400" },
          { label: "Ditahan (Batal)", value: formatRp(summary?.pendingVoidAmount ?? 0), cls: "text-amber-700 dark:text-amber-400" },
        ].map((m) => (
          <div key={m.label} className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${m.cls}`}>{m.value}</p>
          </div>
        ))}
      </div>

      {/* Filter + tabel */}
      <div className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#111827]">
        <div className="grid grid-cols-2 gap-2.5 max-md:hidden md:grid-cols-3 xl:grid-cols-6">
          <select value={txProduct} onChange={(e) => setTxProduct(e.target.value)} aria-label="Filter produk" className={selectClass}>
            <option value="ALL">Semua Layanan</option>
            {products.filter((p) => p.isActive).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={txProvider} onChange={(e) => setTxProvider(e.target.value)} aria-label="Filter bank atau e-wallet" className={selectClass}>
            <option value="ALL">Semua Bank / E-Wallet</option>
            {providerOptions.map((prov) => (
              <option key={prov} value={prov}>
                {prov}
              </option>
            ))}
          </select>
          <select value={txMethod} onChange={(e) => setTxMethod(e.target.value as "ALL" | PaymentMethod)} aria-label="Filter metode" className={selectClass}>
            <option value="ALL">Semua Metode</option>
            {PAYMENT_METHOD_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABEL[m]}
              </option>
            ))}
          </select>
          <select value={txChannel} onChange={(e) => setTxChannel(e.target.value as "ALL" | TxChannel)} aria-label="Filter kanal" className={selectClass}>
            <option value="ALL">Semua Kanal</option>
            {CHANNEL_OPTIONS.map((ch) => (
              <option key={ch} value={ch}>
                {CHANNEL_LABEL[ch]}
              </option>
            ))}
          </select>
          <select value={txStatus} onChange={(e) => setTxStatus(e.target.value as "ALL" | TxStatus)} aria-label="Filter status" className={selectClass}>
            <option value="ALL">Semua Status</option>
            <option value="POSTED">Aktif</option>
            <option value="PENDING_VOID">Menunggu Batal</option>
            <option value="VOIDED">Batal</option>
          </select>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filter</span>
          </button>
        </div>

        {search.trim() && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Hasil pencarian untuk <span className="font-semibold text-slate-800 dark:text-white">“{search.trim()}”</span>
          </p>
        )}

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <LinkasIllustration name="belum-ada-transaksi" alt="Tidak ada transaksi yang cocok" size="lg" />
            <div>
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white">{loading ? "Memuat transaksi…" : "Tidak ada transaksi ditemukan"}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Coba ubah atau reset filter gerai, bank/e-wallet, maupun status transaksi.</p>
            </div>
          </div>
        ) : (
          <>
          {/* HP: daftar kartu (judul + total, lalu info sekunder + status) */}
          <ul className={`-mx-5 divide-y divide-slate-100 md:hidden dark:divide-slate-800/80 ${loading ? "opacity-60" : ""}`}>
            {rows.map((tx) => {
              const status = TX_STATUS_LABEL[tx.status];
              return (
                <li key={tx.id}>
                  <div {...rowButtonProps(() => openReceipt(tx, voidNotes))} className="w-full cursor-pointer space-y-1 px-5 py-3 text-left active:bg-[#EBF4FC]/60 dark:active:bg-white/[0.05]">
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</p>
                      <p className="shrink-0 font-mono text-[15px] font-bold whitespace-nowrap text-[#00529C] tabular-nums dark:text-[#60B2FF]">{formatRp(tx.totalAmount)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="min-w-0 flex-1 truncate text-sm text-slate-500 dark:text-slate-400">
                        <OutletLink outletId={tx.outletId} name={tx.outletName.split(" · ")[0] ?? tx.outletName} /> · {tx.userName} · {timeLabelWib(tx.createdAt)}
                      </p>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                          status === "Aktif"
                            ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                            : status === "Menunggu"
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      Pokok {formatRp(tx.principalAmount)} · Admin {formatRp(tx.profitAmount)} · <span className="font-semibold text-[#15803D] dark:text-emerald-400">+{formatRp(tx.netProfit)}</span> · {PAYMENT_METHOD_LABEL[tx.paymentMethod]} · {CHANNEL_LABEL[tx.channel]} · {tx.txNumber}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          {rows.length < total && (
            <div className="flex items-center justify-between gap-3 pt-2 text-sm text-slate-500 md:hidden dark:text-slate-400">
              <span>
                {rows.length} dari {total} transaksi
              </span>
              <button
                type="button"
                disabled={loading}
                onClick={() => loadPage(page + 1, true)}
                className="h-11 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 font-semibold text-[#00529C] disabled:opacity-60 dark:border-slate-700 dark:bg-[#111827] dark:text-[#60B2FF]"
              >
                Muat lebih banyak
              </button>
            </div>
          )}
          <div className={`-mx-5 overflow-x-auto px-5 transition-opacity max-md:hidden ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:border-slate-800">
                  <th className="py-3 pr-4">No. Transaksi</th>
                  <th className="px-3 py-3">Gerai & Pegawai</th>
                  <th className="px-3 py-3">Layanan & Bank / E-Wallet</th>
                  <th className="px-3 py-3 text-right">Nominal Pokok</th>
                  <th className="px-3 py-3 text-right">Keuntungan Bersih</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="py-3 pl-3 text-right">Struk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {rows.map((tx) => {
                  const status = TX_STATUS_LABEL[tx.status];
                  return (
                    <tr key={tx.id} onClick={() => openReceipt(tx, voidNotes)} className="group cursor-pointer transition-colors hover:bg-[#EBF4FC]/60 dark:hover:bg-white/[0.05]">
                      <td className="py-3.5 pr-4">
                        <p className="font-mono font-bold text-slate-900 transition-colors group-hover:text-[#00529C] dark:text-white dark:group-hover:text-[#60B2FF]">{tx.txNumber}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{timeLabelWib(tx.createdAt)}</p>
                      </td>
                      <td className="px-3 py-3.5">
                        <p><OutletLink outletId={tx.outletId} name={tx.outletName} /></p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {tx.userCode} · {tx.userName}
                        </p>
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="font-semibold text-slate-900 dark:text-white">{formatTxTitle(tx.productName, tx.provider)}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {tx.productName} · {PAYMENT_METHOD_LABEL[tx.paymentMethod]} · {CHANNEL_LABEL[tx.channel]}
                        </p>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums dark:text-white">{formatRp(tx.principalAmount)}</td>
                      <td className="px-3 py-3.5 text-right font-mono font-bold text-[#15803D] tabular-nums dark:text-emerald-400">+{formatRp(tx.netProfit)}</td>
                      <td className="px-3 py-3.5 text-right">
                        <p className="font-mono font-bold text-[#00529C] tabular-nums dark:text-[#60B2FF]">{formatRp(tx.totalAmount)}</p>
                        <p className="text-[10px] text-slate-400">Admin {formatRp(tx.profitAmount)}</p>
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            status === "Aktif"
                              ? "bg-[#EBF4FC] text-[#00529C] dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                              : status === "Menunggu"
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReceipt(tx, voidNotes);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#EBF4FC] px-2.5 py-1 text-[11px] font-semibold text-[#00529C] transition-colors hover:bg-[#00529C] hover:text-white dark:bg-[#00529C]/25 dark:text-[#60B2FF]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Struk</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length < total && (
              <div className="flex items-center justify-between pt-4 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Menampilkan {rows.length} dari {total} transaksi
                </span>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => loadPage(page + 1, true)}
                  className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 font-semibold text-[#00529C] hover:border-[#00529C] disabled:opacity-60 dark:border-slate-700 dark:bg-[#111827] dark:text-[#60B2FF]"
                >
                  Muat lebih banyak
                </button>
              </div>
            )}
          </div>
          </>
        )}
      </div>

      <MobileSheet
        open={filterOpen}
        title="Filter transaksi"
        onClose={() => setFilterOpen(false)}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDraft({ date: todayIso, outlet: "ALL", product: "ALL", provider: "ALL", method: "ALL", channel: "ALL", status: "ALL" })}
              className="h-12 cursor-pointer rounded-xl border border-slate-200 px-4 text-base font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(draft.date);
                setTxOutlet(draft.outlet);
                setTxProduct(draft.product);
                setTxProvider(draft.provider);
                setTxMethod(draft.method as "ALL" | PaymentMethod);
                setTxChannel(draft.channel as "ALL" | TxChannel);
                setTxStatus(draft.status as "ALL" | TxStatus);
                setFilterOpen(false);
              }}
              className="h-12 flex-1 cursor-pointer rounded-xl bg-[#00529C] text-base font-semibold text-white dark:bg-[#0066C0]"
            >
              Terapkan
            </button>
          </div>
        }
      >
        <SheetGroup label="Tanggal">
          <div className="flex flex-wrap gap-2">
            <SheetChip active={draft.date === todayIso} onClick={() => setDraft((d) => ({ ...d, date: todayIso }))}>Hari ini</SheetChip>
            <SheetChip active={draft.date === shiftIsoDate(todayIso, -1)} onClick={() => setDraft((d) => ({ ...d, date: shiftIsoDate(todayIso, -1) }))}>Kemarin</SheetChip>
          </div>
          <label className="mt-2 block text-sm text-slate-500 dark:text-slate-400">
            Pilih tanggal
            <input type="date" value={draft.date} max={todayIso} onChange={(e) => e.target.value && setDraft((d) => ({ ...d, date: e.target.value }))} className={`${sheetSelectClass} mt-1`} />
          </label>
        </SheetGroup>
        <SheetGroup label="Gerai">
          <select value={draft.outlet} onChange={(e) => setDraft((d) => ({ ...d, outlet: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua gerai</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </SheetGroup>
        <SheetGroup label="Jenis transaksi">
          <select value={draft.product} onChange={(e) => setDraft((d) => ({ ...d, product: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua layanan</option>
            {products.filter((p) => p.isActive).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select value={draft.provider} onChange={(e) => setDraft((d) => ({ ...d, provider: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua bank / e-wallet</option>
            {providerOptions.map((prov) => (
              <option key={prov} value={prov}>{prov}</option>
            ))}
          </select>
        </SheetGroup>
        <SheetGroup label="Metode, kanal & status">
          <select value={draft.method} onChange={(e) => setDraft((d) => ({ ...d, method: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua metode</option>
            {PAYMENT_METHOD_OPTIONS.map((m) => (
              <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>
            ))}
          </select>
          <select value={draft.channel} onChange={(e) => setDraft((d) => ({ ...d, channel: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua kanal</option>
            {CHANNEL_OPTIONS.map((ch) => (
              <option key={ch} value={ch}>{CHANNEL_LABEL[ch]}</option>
            ))}
          </select>
          <select value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))} className={sheetSelectClass}>
            <option value="ALL">Semua status</option>
            <option value="POSTED">Aktif</option>
            <option value="PENDING_VOID">Menunggu Batal</option>
            <option value="VOIDED">Batal</option>
          </select>
        </SheetGroup>
      </MobileSheet>
    </div>
  );
}

export default function OwnerTransaksiPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-white/70 dark:bg-white/10" />}>
      <TransaksiPageInner />
    </Suspense>
  );
}
