"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Delete,
  Sparkles,
} from "lucide-react";
import { KasirShell } from "@/components/layout/KasirShell";
import { ReceiptScannerCard } from "@/components/kasir/ReceiptScannerCard";
import { WhatsAppReceiptDialog } from "@/components/kasir/WhatsAppReceiptDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import { apiFetch, createIdempotencyKey, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah } from "@/lib/utils";
import type {
  AuthUser,
  ParseReceiptResponse,
  PaymentMethod,
  ProductDto,
  ProfitQuoteDto,
  TransactionDto,
  TxChannel,
} from "@/types/api";

const CHANNELS: { value: TxChannel; label: string }[] = [
  { value: "EDC_FISIK", label: "EDC Fisik" },
  { value: "BRILINK_MOBILE", label: "BRILink Mobile" },
  { value: "LAINNYA", label: "Lainnya" },
];

const PAYMENT_METHODS: { value: PaymentMethod; label: string; hint: string }[] = [
  { value: "CASH", label: "Tunai (Cash)", hint: "Uang fisik laci" },
  { value: "TRANSFER", label: "Transfer", hint: "Mutasi rekening" },
  { value: "QRIS", label: "QRIS", hint: "Scan QR" },
  { value: "DEBIT_EDC", label: "Debit EDC", hint: "Gesek kartu" },
];

const QUICK_AMOUNTS = [
  { label: "Rp50 rb", value: 50_000 },
  { label: "Rp100 rb", value: 100_000 },
  { label: "Rp500 rb", value: 500_000 },
  { label: "Rp1 jt", value: 1_000_000 },
];

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "DEL"] as const;

function parseDigits(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return 0;
  return Math.min(500_000_000, Number.parseInt(digits, 10));
}

function formatInputDigits(n: number): string {
  if (!n) return "";
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function calcModeBadgeLabel(mode: ProfitQuoteDto["calcMode"]): string {
  if (mode === "PERCENTAGE") return "Tarif Persentase";
  if (mode === "SELL_MINUS_COST") return "Harga Jual - Modal";
  if (mode === "FLAT_TIER") return "Admin Bulat";
  return "Tarif Manual";
}

function NewTransactionInner({ user }: { user: AuthUser }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialProductId = searchParams.get("productId") ?? "";
  const initialChannel = (searchParams.get("channel") as TxChannel | null) ?? "EDC_FISIK";
  const initialMethod = (searchParams.get("paymentMethod") as PaymentMethod | null) ?? "CASH";

  const [products, setProducts] = useState<ProductDto[]>([]);
  const [productId, setProductId] = useState(initialProductId);
  const [channel, setChannel] = useState<TxChannel>(initialChannel);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialMethod);
  const [principal, setPrincipal] = useState<number>(0);
  const [profitText, setProfitText] = useState<string>("0");
  const [profitOverridden, setProfitOverridden] = useState(false);
  const [quote, setQuote] = useState<ProfitQuoteDto | null>(null);
  const [referenceNo, setReferenceNo] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [softDupOpen, setSoftDupOpen] = useState(false);
  const [savedReceiptTx, setSavedReceiptTx] = useState<TransactionDto | null>(null);

  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const lastSubmittedRef = useRef<{ productId: string; principal: number; at: number } | null>(null);

  // Mobile keyboard safe viewport inset (docs/04 §4.9 #1)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty("--kb-inset", `${inset}px`);
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      document.documentElement.style.setProperty("--kb-inset", "0px");
    };
  }, []);

  useEffect(() => {
    apiFetch<ProductDto[]>("/api/v1/products")
      .then((list) => {
        setProducts(list);
        if (!initialProductId && list[0]) {
          setProductId(list[0].id);
        }
      })
      .catch(() => {
        setErrorMsg("Gagal memuat daftar produk. Muat ulang halaman, ya.");
      });
  }, [initialProductId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId]
  );

  // Auto-select non-cash Debit EDC when Tarik Tunai chosen from empty query
  useEffect(() => {
    if (selectedProduct?.cashFlowDirection === "OUTFLOW" && !searchParams.get("paymentMethod")) {
      setPaymentMethod("DEBIT_EDC");
    }
  }, [selectedProduct, searchParams]);

  // Live 3-mode profit quote (BR-01)
  useEffect(() => {
    if (!productId || principal < 1_000) {
      setQuote(null);
      if (!profitOverridden) setProfitText("0");
      return;
    }
    const timer = window.setTimeout(() => {
      const outletParam = user.outletId ? `&outletId=${user.outletId}` : "";
      apiFetch<ProfitQuoteDto>(
        `/api/v1/profit-rules/quote?productId=${productId}&amount=${principal}${outletParam}`
      )
        .then((q) => {
          setQuote(q);
          if (!profitOverridden) {
            setProfitText(formatInputDigits(q.profitAmount));
          }
        })
        .catch(() => {
          // Keep current manual input if quote fails transiently
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [productId, principal, profitOverridden, user.outletId]);

  const profitAmount = useMemo(() => parseDigits(profitText), [profitText]);
  const totalAmount = principal + profitAmount;

  const handleKeypad = (key: (typeof KEYPAD_KEYS)[number]) => {
    setErrorMsg(null);
    const currentStr = principal === 0 ? "" : String(principal);
    if (key === "DEL") {
      const next = currentStr.slice(0, -1);
      setPrincipal(next ? Number.parseInt(next, 10) : 0);
      return;
    }
    const nextStr = `${currentStr}${key}`;
    const parsed = Number.parseInt(nextStr, 10);
    if (!Number.isNaN(parsed) && parsed <= 500_000_000) {
      setPrincipal(parsed);
    }
  };

  const executeSubmit = useCallback(async () => {
    if (!productId) {
      setErrorMsg("Pilih produk terlebih dahulu.");
      return;
    }
    if (principal < 1_000) {
      setErrorMsg("Nominal minimal Rp1.000 dan tidak boleh kosong.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await apiFetch<TransactionDto>("/api/v1/transactions", {
        method: "POST",
        idempotencyKey: idempotencyKeyRef.current,
        body: {
          outletId: user.outletId ?? undefined,
          productId,
          channel,
          paymentMethod,
          principalAmount: principal,
          profitAmount: profitOverridden ? profitAmount : undefined,
          referenceNo: referenceNo.trim() || undefined,
          note: note.trim() || undefined,
        },
      });

      lastSubmittedRef.current = { productId, principal, at: Date.now() };
      idempotencyKeyRef.current = createIdempotencyKey();

      setToast({
        id: Date.now(),
        tone: "success",
        message: `Transaksi ${created.productName} sebesar ${formatRupiah(created.totalAmount)} berhasil dicatat.`,
      });
      setSavedReceiptTx(created);

      // Reset form siap untuk pelanggan berikutnya
      setPrincipal(0);
      setProfitText("0");
      setProfitOverridden(false);
      setReferenceNo("");
      setNote("");
    } catch (err) {
      setErrorMsg(
        err instanceof LinkKasApiError
          ? err.message
          : "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    channel,
    note,
    paymentMethod,
    principal,
    productId,
    profitAmount,
    profitOverridden,
    referenceNo,
    user.outletId,
  ]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (principal < 1_000) {
      setErrorMsg("Nominal minimal Rp1.000 dan tidak boleh kosong.");
      return;
    }
    // BR-13 Soft duplicate check (30 detik) -> CP-007
    const prev = lastSubmittedRef.current;
    if (
      prev &&
      prev.productId === productId &&
      prev.principal === principal &&
      Date.now() - prev.at < 30_000
    ) {
      setSoftDupOpen(true);
      return;
    }
    void executeSubmit();
  };

  const handleReceiptParsed = (res: ParseReceiptResponse) => {
    setErrorMsg(null);
    if (res.matchedProductId) {
      setProductId(res.matchedProductId);
      setProfitOverridden(false);
    }
    if (res.principalAmount) {
      setPrincipal(res.principalAmount);
    }
    setChannel(res.channel);
    setPaymentMethod(res.paymentMethod);
    if (res.referenceNo) {
      setReferenceNo(res.referenceNo);
    }
    if (res.note) {
      setNote(res.note);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/kasir"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold"
          style={{ color: "var(--text-secondary)" }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Beranda</span>
        </Link>
        <h1 className="text-lg font-bold">Catat transaksi baru</h1>
      </div>

      {/* Baca Struk Otomatis (Foto EDC / Teks BRILink Mobile) */}
      <ReceiptScannerCard onParsed={handleReceiptParsed} />

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm"
          style={{
            backgroundColor: "var(--status-danger-soft)",
            borderColor: "color-mix(in srgb, var(--status-danger) 35%, transparent)",
            color: "var(--status-danger)",
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="space-y-4">
        {/* Produk & Kanal */}
        <section
          className="space-y-3.5 rounded-3xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div>
            <label htmlFor="tx-product" className="mb-1.5 block text-xs font-semibold">
              Jenis layanan / produk
            </label>
            <select
              key={products.length > 0 ? "loaded" : "empty"}
              id="tx-product"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setProfitOverridden(false);
              }}
              className="lk-input"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold">Kanal transaksi</p>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Kanal transaksi">
              {CHANNELS.map((c) => {
                const active = channel === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setChannel(c.value)}
                    className="min-h-[44px] rounded-xl border-2 px-2 text-xs font-semibold transition-colors"
                    style={{
                      borderColor: active ? "var(--accent-primary)" : "var(--border-subtle)",
                      backgroundColor: active ? "var(--accent-primary-soft)" : "var(--bg-elevated)",
                      color: active ? "var(--accent-primary)" : "var(--text-primary)",
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Nominal + Quick Chips + Keypad 000 */}
        <section
          className="space-y-3 rounded-3xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div>
            <label htmlFor="tx-principal" className="block text-xs font-semibold">
              Nominal pokok transaksi
            </label>
            <div className="mt-1.5 flex items-center gap-2 rounded-2xl border-2 px-3.5 py-2.5" style={{ borderColor: "var(--accent-primary)", backgroundColor: "var(--bg-elevated)" }}>
              <span className="tabular-rupiah text-xl font-bold" style={{ color: "var(--text-muted)" }}>
                Rp
              </span>
              <input
                id="tx-principal"
                type="text"
                inputMode="numeric"
                value={formatInputDigits(principal)}
                onChange={(e) => setPrincipal(parseDigits(e.target.value))}
                placeholder="0"
                className="tabular-rupiah w-full bg-transparent text-2xl font-bold outline-none"
              />
            </div>
          </div>

          {/* 4 Quick Nominal Chips */}
          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_AMOUNTS.map((chip) => (
              <button
                key={chip.value}
                type="button"
                onClick={() => setPrincipal(chip.value)}
                className="min-h-[40px] rounded-xl border text-xs font-semibold"
                style={{
                  backgroundColor:
                    principal === chip.value ? "var(--accent-primary-soft)" : "var(--bg-elevated)",
                  borderColor:
                    principal === chip.value ? "var(--accent-primary)" : "var(--border-subtle)",
                  color:
                    principal === chip.value ? "var(--accent-primary)" : "var(--text-primary)",
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Keypad Cepat 000 untuk 1 tangan di HP */}
          <div className="grid grid-cols-3 gap-2">
            {KEYPAD_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleKeypad(k)}
                aria-label={k === "DEL" ? "Hapus satu digit" : `Angka ${k}`}
                className="tabular-rupiah flex min-h-[48px] items-center justify-center rounded-xl border text-lg font-bold active:scale-[0.98]"
                style={{
                  backgroundColor: k === "000" ? "var(--accent-primary-soft)" : "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: k === "000" ? "var(--accent-primary)" : "var(--text-primary)",
                }}
              >
                {k === "DEL" ? <Delete className="h-5 w-5" aria-hidden="true" /> : k}
              </button>
            ))}
          </div>

          {/* Keuntungan Otomatis 3 Mode + Override */}
          <div
            className="rounded-2xl border p-3.5"
            style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tx-profit" className="text-xs font-semibold">
                Keuntungan / biaya admin
              </label>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-primary-soft)",
                  color: "var(--accent-primary)",
                }}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {calcModeBadgeLabel(quote?.calcMode ?? null)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="tabular-rupiah text-sm font-bold" style={{ color: "var(--text-muted)" }}>
                Rp
              </span>
              <input
                id="tx-profit"
                type="text"
                inputMode="numeric"
                value={profitText}
                onChange={(e) => {
                  setProfitOverridden(true);
                  setProfitText(formatInputDigits(parseDigits(e.target.value)));
                }}
                className="lk-input tabular-rupiah min-h-[42px] py-2 text-base font-bold"
              />
              {profitOverridden && (
                <button
                  type="button"
                  onClick={() => {
                    setProfitOverridden(false);
                    if (quote) setProfitText(formatInputDigits(quote.profitAmount));
                  }}
                  className="shrink-0 text-xs font-semibold underline"
                  style={{ color: "var(--accent-primary)" }}
                >
                  Reset
                </button>
              )}
            </div>
            {profitOverridden && (
              <p className="mt-1.5 text-[11px]" style={{ color: "var(--status-warning)" }}>
                Keuntungan diubah manual dari tarif bawaan dan akan tercatat di log audit.
              </p>
            )}
          </div>
        </section>

        {/* Metode Pembayaran — Zero-Shift Radio Tiles 2x2 (docs/04 §4.9 #3) */}
        <fieldset
          className="rounded-3xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <legend className="px-1 text-xs font-semibold">Metode pembayaran</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map((m) => (
              <label key={m.value} className="lk-radio-tile">
                <input
                  type="radio"
                  name="paymentMethod"
                  value={m.value}
                  checked={paymentMethod === m.value}
                  onChange={() => setPaymentMethod(m.value)}
                  className="h-4 w-4 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-tight">{m.label}</span>
                  <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {m.hint}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Referensi & Catatan Opsional (UU PDP Compliant) */}
        <section
          className="space-y-3 rounded-3xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div>
            <label htmlFor="tx-ref" className="block text-xs font-semibold">
              No. referensi struk (opsional)
            </label>
            <p className="mt-0.5 mb-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              Jangan tulis nomor rekening penuh; cukup 4 digit terakhir jika perlu.
            </p>
            <input
              id="tx-ref"
              type="text"
              maxLength={40}
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="Contoh: REF8821 atau **4912"
              className="lk-input"
            />
          </div>
          <div>
            <label htmlFor="tx-note" className="mb-1.5 block text-xs font-semibold">
              Catatan singkat (opsional)
            </label>
            <input
              id="tx-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Transfer ke BRI atas nama keluarga"
              className="lk-input"
            />
          </div>
        </section>

        {/* Preview Total & Tombol Simpan Transaksi */}
        <section
          className="rounded-3xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
        >
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span style={{ color: "var(--text-secondary)" }}>Total transaksi</span>
            <span className="tabular-rupiah text-xl font-bold">{formatRupiah(totalAmount)}</span>
          </div>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            Nominal {formatRupiah(principal)} + Keuntungan {formatRupiah(profitAmount)}
            {selectedProduct?.cashFlowDirection === "OUTFLOW"
              ? " · Uang pokok keluar dari laci tunai."
              : "."}
          </p>

          <div className="mt-4 flex gap-2.5">
            <button
              type="button"
              onClick={() => router.push("/kasir")}
              className="lk-btn-secondary shrink-0"
            >
              Kembali
            </button>
            <button type="submit" disabled={submitting} className="lk-btn-primary flex-1">
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? "Menyimpan transaksi…" : "Simpan Transaksi"}</span>
            </button>
          </div>
        </section>
      </form>

      <ConfirmDialog
        open={softDupOpen}
        title="Catat transaksi serupa?"
        description="Transaksi serupa baru saja dicatat kurang dari 30 detik lalu. Lanjutkan pencatatan?"
        confirmLabel="Lanjutkan Simpan"
        cancelLabel="Batal"
        busy={submitting}
        onConfirm={() => {
          setSoftDupOpen(false);
          void executeSubmit();
        }}
        onCancel={() => setSoftDupOpen(false)}
      />

      <WhatsAppReceiptDialog
        tx={savedReceiptTx}
        title="Transaksi berhasil dicatat"
        closeLabel="Catat Lagi"
        onClose={() => setSavedReceiptTx(null)}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function KasirNewTransactionPage() {
  return (
    <KasirShell>
      {(user) => (
        <Suspense
          fallback={
            <div className="h-64 animate-pulse rounded-3xl" style={{ backgroundColor: "var(--bg-subtle)" }} />
          }
        >
          <NewTransactionInner user={user} />
        </Suspense>
      )}
    </KasirShell>
  );
}
