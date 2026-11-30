"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { usePastTop, type HeaderPin } from "@/components/linkas/ScrollEffects";
import Image from "next/image";
import {
  Camera,
  CheckCircle2,
  FileText,
  HandCoins,
  History,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Receipt,
  ShieldAlert,
  Sparkles,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch, createIdempotencyKey, LinkKasApiError } from "@/lib/api/client";
import { toBusinessDate } from "@/lib/domain/business-date";
import { mascotForProduct } from "@/lib/mascots";
import {
  CHANNEL_LABEL,
  CHANNEL_OPTIONS,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHOD_OPTIONS,
  formatRp,
  formatTxTitle,
  parseAmountInput,
  productShortName,
  providerLabelFor,
  providersFor,
} from "@/lib/linkas/format";
import { useColorScheme } from "@/lib/linkas/theme";
import type {
  AuthUser,
  ExpenseDto,
  KasirTodaySummaryResponse,
  ListExpensesResponse,
  ListReceivablesResponse,
  ListTransactionsResponse,
  ParseReceiptResponse,
  ListVoidRequestsResponse,
  OutletDto,
  PaymentMethod,
  ProductDto,
  ProfitQuoteDto,
  ReceivableDto,
  TransactionDto,
  TxChannel,
} from "@/types/api";
import { LinkasBrandLogo } from "@/components/linkas/LinkasBrand";
import {
  LinkasReceiptModal,
  toReceiptTx,
  type VoidNoteMap,
} from "@/components/linkas/LinkasReceiptModal";
import { ToastBanner, type ToastNotice } from "@/components/ui/ToastStack";
import {
  KasirContext,
  type CreateExpenseInput,
  type CreateReceivableInput,
  type CreateTransactionInput,
  type KasirContextValue,
  type TxSheetPreset,
} from "@/components/layout/KasirContext";

const CANCEL_REASONS = [
  "Salah nominal input",
  "Salah bank / nomor rekening tujuan",
  "Pelanggan batal sebelum proses",
  "Duplikat pencatatan oleh kasir",
];

const PAY_METHOD_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "CASH", label: "Tunai (masuk laci)" },
  { value: "TRANSFER", label: "Transfer bank" },
  { value: "QRIS", label: "QRIS" },
];

const PRINCIPAL_PRESETS = [100_000, 300_000, 500_000, 1_000_000, 2_000_000];

interface FeePreview {
  adminFee: number;
  bankFee: number;
  netProfit: number;
  isInterbank: boolean;
  interbankSurcharge: number;
  loading: boolean;
}

const ZERO_FEE: FeePreview = {
  adminFee: 0,
  bankFee: 0,
  netProfit: 0,
  isInterbank: false,
  interbankSurcharge: 0,
  loading: false,
};

interface KasirShellProps {
  children: React.ReactNode;
}

/**
 * Cangkang portal kasir — port 1:1 dari `LinkasKasirView` prototype RapiUI
 * (kontainer HP 430px, header kompak, nav bawah 5 slot dengan tombol `+`
 * di tengah, sheet transaksi / batal / pelunasan, dan struk digital).
 * Data berasal dari API Rust; tab menjadi route Next (`/kasir`, `/riwayat`,
 * `/pengeluaran`, `/piutang`).
 */
const DEMO_RECEIPTS = [
  {
    id: "edc-tarik",
    label: "Contoh struk EDC · Tarik Tunai Rp500.000",
    rawText: [
      "BRI LINK MINI ATM EDC",
      "TID: 10293844  MID: 00001928374",
      "TARIK TUNAI DEBIT",
      "KARTU: 5221 84** **** 9876",
      "NO. REF: REF8821",
      "NOMINAL: Rp 500.000",
      "ADMIN: Rp 10.000",
      "STATUS: BERHASIL",
    ].join("\n"),
  },
  {
    id: "mobile-transfer",
    label: "Contoh struk Mobile · Transfer Rp1.500.000",
    rawText: [
      "BRILink Mobile",
      "Transaksi Berhasil",
      "Layanan: Transfer Antar Bank BCA",
      "No. Ref: BM991248",
      "Jumlah: Rp1.500.000",
      "Biaya Admin: Rp10.000",
    ].join("\n"),
  },
] as const;

/** Kompres foto struk di browser (canvas, maks. 1280px, JPEG 82%) agar upload ringan di jaringan gerai. */
async function compressImageToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal membaca file gambar."));
      el.src = url;
    });
    const maxWidth = 1280;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas tidak tersedia.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const comma = dataUrl.indexOf(",");
    return { base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl, mimeType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function KasirShell({ children }: KasirShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { isDark, toggle: toggleTheme } = useColorScheme();

  const [user, setUser] = useState<AuthUser | null>(null);
  // Owner membuka portal kasir atas nama satu gerai (?outletId= atau gerai aktif pertama).
  const [ownerOutlets, setOwnerOutlets] = useState<OutletDto[]>([]);
  const [ownerOutletId, setOwnerOutletId] = useState<string | null>(null);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [summary, setSummary] = useState<KasirTodaySummaryResponse | null>(null);
  const [transactions, setTransactions] = useState<TransactionDto[]>([]);
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [receivables, setReceivables] = useState<ReceivableDto[]>([]);
  const [voidNotes, setVoidNotes] = useState<VoidNoteMap>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastId = useRef(0);

  const today = useMemo(() => toBusinessDate(), []);

  const notify = useCallback((message: string, tone: ToastNotice["tone"] = "success") => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone, message });
  }, []);

  const loadOutletData = useCallback(async () => {
    // STAFF: server memaksa gerai sendiri. OWNER: kirim outletId gerai yang dipilih.
    const o = ownerOutletId ? `&outletId=${ownerOutletId}` : "";
    const [sum, txs, exps, recs, voids] = await Promise.all([
      apiFetch<KasirTodaySummaryResponse>(`/api/v1/kasir/today-summary?x=1${o}`).catch(() => null),
      apiFetch<ListTransactionsResponse>(
        `/api/v1/transactions?startDate=${today}&endDate=${today}&pageSize=200${o}`
      ).catch(() => null),
      apiFetch<ListExpensesResponse>(`/api/v1/expenses?startDate=${today}&endDate=${today}${o}`).catch(
        () => null
      ),
      apiFetch<ListReceivablesResponse>(`/api/v1/receivables?x=1${o}`).catch(() => null),
      apiFetch<ListVoidRequestsResponse>(`/api/v1/void-requests?pageSize=100${o}`).catch(() => null),
    ]);
    setSummary(sum);
    setTransactions(txs?.data ?? []);
    setExpenses(exps?.data ?? []);
    setReceivables(recs?.data ?? []);
    const notes: VoidNoteMap = {};
    for (const v of voids?.data ?? []) {
      notes[v.transactionId] = { reason: v.reason, ownerNote: v.ownerNote };
    }
    setVoidNotes(notes);
  }, [ownerOutletId, today]);

  // Muat sesi + produk sekali di level layout; Owner juga memuat daftar gerai.
  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ user: AuthUser }>("/api/v1/auth/me"),
      apiFetch<ProductDto[]>("/api/v1/products").catch(() => [] as ProductDto[]),
    ])
      .then(async ([meRes, prodList]) => {
        if (!active) return;
        setUser(meRes.user);
        setProducts(prodList);
        if (meRes.user.role === "OWNER") {
          const list = await apiFetch<OutletDto[]>("/api/v1/outlets").catch(() => [] as OutletDto[]);
          if (!active) return;
          const activeOutlets = list.filter((x) => x.isActive);
          setOwnerOutlets(activeOutlets);
          const wanted = new URLSearchParams(window.location.search).get("outletId");
          const chosen = activeOutlets.find((x) => x.id === wanted) ?? activeOutlets[0] ?? null;
          setOwnerOutletId(chosen?.id ?? null);
        }
        if (active) setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof LinkKasApiError && err.status === 401) {
          router.replace(err.code === "SESSION_REPLACED" ? "/login?info=perangkat-lain" : "/login");
          return;
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadOutletData, router]);

  /**
   * BR-19: satu akun penjaga hanya aktif di satu HP. Bila sesi ini sudah
   * dicabut karena akun masuk di HP lain, arahkan ke login dengan penjelasan.
   */
  const ensureSession = useCallback(async (): Promise<boolean> => {
    try {
      await apiFetch<{ user: AuthUser }>("/api/v1/auth/me");
      return true;
    } catch (err) {
      if (err instanceof LinkKasApiError && err.status === 401) {
        router.replace(err.code === "SESSION_REPLACED" ? "/login?info=perangkat-lain" : "/login");
        return false;
      }
      return true; // gangguan jaringan: biarkan tampilan lama tetap terlihat
    }
  }, [router]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (!(await ensureSession())) return;
      await loadOutletData();
    } finally {
      setRefreshing(false);
    }
  }, [ensureSession, loadOutletData]);

  // Muat data gerai setelah sesi siap (dan setiap Owner mengganti gerai).
  useEffect(() => {
    if (!user) return;
    if (user.role === "OWNER" && !ownerOutletId) return;
    void loadOutletData();
  }, [loadOutletData, ownerOutletId, user]);

  // Saat HP dibuka kembali (tab/aplikasi kembali aktif), pastikan sesi masih milik HP ini.
  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void ensureSession();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [ensureSession, user]);

  // ----- Sheet transaksi -------------------------------------------------
  const [txSheetOpen, setTxSheetOpen] = useState(false);
  // Nav HP lewat portal (butuh DOM) & disembunyikan saat keyboard HP terbuka.
  const [portalReady, setPortalReady] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    setPortalReady(true);
    const isTextField = (el: Element | null) =>
      !!el &&
      (el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        (el.tagName === "INPUT" &&
          !["checkbox", "radio", "button", "submit", "file", "range"].includes((el as HTMLInputElement).type)) ||
        (el as HTMLElement).isContentEditable);
    const sync = () => {
      const vv = window.visualViewport;
      const shrunk = vv ? window.innerHeight - vv.height > 150 : false;
      setKeyboardOpen(isTextField(document.activeElement) || shrunk);
    };
    const onFocusOut = () => window.setTimeout(sync, 60);
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", onFocusOut);
    window.visualViewport?.addEventListener("resize", sync);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", onFocusOut);
      window.visualViewport?.removeEventListener("resize", sync);
    };
  }, []);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<string>("");
  const [customProviderMode, setCustomProviderMode] = useState(false);
  const [customProviderText, setCustomProviderText] = useState("");
  const [principalInput, setPrincipalInput] = useState("500000");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [channel, setChannel] = useState<TxChannel>("EDC_FISIK");
  const [fee, setFee] = useState<FeePreview>(ZERO_FEE);
  const [savingTx, setSavingTx] = useState(false);
  // Baca struk otomatis (foto -> Gemini Vision di server, teks -> parser deterministik; BR-14)
  const scanFileRef = useRef<HTMLInputElement>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanTextOpen, setScanTextOpen] = useState(false);
  const [scanRawText, setScanRawText] = useState("");
  const [scanResult, setScanResult] = useState<ParseReceiptResponse | null>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? products[0] ?? null,
    [products, selectedProductId]
  );

  const selectProductInSheet = useCallback(
    (prod: ProductDto, presetProvider?: string | null) => {
      const providers = providersFor(prod);
      setSelectedProductId(prod.id);
      setMethod(prod.cashFlowDirection === "OUTFLOW" ? "DEBIT_EDC" : "CASH");
      setChannel(prod.defaultChannel);
      if (presetProvider && providers.includes(presetProvider)) {
        setCustomProviderMode(false);
        setSelectedProvider(presetProvider);
        setCustomProviderText("");
      } else if (presetProvider) {
        setCustomProviderMode(true);
        setCustomProviderText(presetProvider);
      } else {
        setCustomProviderMode(false);
        setSelectedProvider(providers[0] ?? "");
        setCustomProviderText("");
      }
    },
    []
  );

  const openTxSheet = useCallback(
    (preset?: TxSheetPreset) => {
      const target =
        (preset?.productId ? products.find((p) => p.id === preset.productId) : undefined) ??
        products[0];
      if (!target) {
        notify("Daftar layanan belum tersedia. Muat ulang halaman.", "error");
        return;
      }
      selectProductInSheet(target, preset?.provider);
      setPrincipalInput(String(preset?.principal ?? 500_000));
      if (preset?.paymentMethod) setMethod(preset.paymentMethod);
      setScanResult(null);
      setScanError(null);
      setScanTextOpen(false);
      setScanRawText("");
      setTxSheetOpen(true);
    },
    [notify, products, selectProductInSheet]
  );

  const applyParsedReceipt = useCallback(
    (res: ParseReceiptResponse) => {
      const matched = res.matchedProductId ? products.find((p) => p.id === res.matchedProductId) : undefined;
      if (matched) selectProductInSheet(matched);
      if (res.principalAmount && res.principalAmount > 0) setPrincipalInput(String(res.principalAmount));
      setMethod(res.paymentMethod);
      setChannel(res.channel);
      setScanResult(res);
      if (res.warning) notify(res.warning, "info");
      else if (matched || res.principalAmount) notify("Form terisi dari struk. Periksa lagi sebelum disimpan.", "success");
    },
    [notify, products, selectProductInSheet]
  );

  const runReceiptParse = useCallback(
    async (body: { imageBase64?: string; mimeType?: string; rawText?: string }) => {
      setScanBusy(true);
      setScanError(null);
      try {
        const res = await apiFetch<ParseReceiptResponse>("/api/v1/receipts/parse", { method: "POST", body });
        applyParsedReceipt(res);
      } catch (err) {
        setScanError(
          err instanceof LinkKasApiError ? err.message : "Struk belum terbaca. Periksa koneksi atau isi nominal secara manual."
        );
      } finally {
        setScanBusy(false);
      }
    },
    [applyParsedReceipt]
  );

  const handleScanFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setScanError("Pilih file gambar struk (JPG, PNG, atau WebP).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setScanError("Format foto harus JPG, PNG, atau WebP dengan ukuran maksimal 5 MB.");
      return;
    }
    setScanBusy(true);
    setScanError(null);
    try {
      const { base64, mimeType } = await compressImageToBase64(file);
      await runReceiptParse({ imageBase64: base64, mimeType });
    } catch {
      setScanError("Foto struk belum bisa diproses. Ambil ulang foto atau tempel teks struk.");
      setScanBusy(false);
    }
  };

  const handleScanText = () => {
    if (!scanRawText.trim()) {
      setScanError("Tempel teks struk atau pilih contoh struk terlebih dahulu.");
      return;
    }
    void runReceiptParse({ rawText: scanRawText.trim() });
  };

  const effectiveProvider = customProviderMode ? customProviderText.trim() : selectedProvider;
  const parsedPrincipal = parseAmountInput(principalInput);

  // Preview tarif dari server (BR-01 — angka tidak pernah dihitung di klien).
  useEffect(() => {
    if (!txSheetOpen || !selectedProduct) return;
    if (parsedPrincipal < 1_000) {
      setFee(ZERO_FEE);
      return;
    }
    const ctrl = new AbortController();
    setFee((prev) => ({ ...prev, loading: true }));
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        productId: selectedProduct.id,
        amount: String(parsedPrincipal),
      });
      if (effectiveProvider) params.set("provider", effectiveProvider);
      apiFetch<ProfitQuoteDto>(`/api/v1/profit-rules/quote?${params.toString()}`, {
        signal: ctrl.signal,
      })
        .then((q) =>
          setFee({
            adminFee: q.profitAmount,
            bankFee: q.costAmount,
            netProfit: q.netProfit,
            isInterbank: q.isInterbank,
            interbankSurcharge: q.interbankSurcharge ?? 0,
            loading: false,
          })
        )
        .catch(() => setFee((prev) => ({ ...prev, loading: false })));
    }, 250);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [effectiveProvider, parsedPrincipal, selectedProduct, txSheetOpen]);

  const createTransaction = useCallback(
    async (input: CreateTransactionInput) => {
      const created = await apiFetch<TransactionDto>("/api/v1/transactions", {
        method: "POST",
        idempotencyKey: createIdempotencyKey(),
        body: {
          outletId: ownerOutletId ?? undefined,
          productId: input.productId,
          provider: input.provider,
          principalAmount: input.principalAmount,
          paymentMethod: input.paymentMethod,
          channel: input.channel,
        },
      });
      await refresh();
      return created;
    },
    [ownerOutletId, refresh]
  );

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || savingTx) return;
    if (!effectiveProvider) {
      notify(`Pilih atau tulis ${providerLabelFor(selectedProduct).toLowerCase()} terlebih dahulu.`, "error");
      return;
    }
    if (parsedPrincipal < 10_000) {
      notify("Nominal pokok minimal Rp10.000.", "error");
      return;
    }
    setSavingTx(true);
    try {
      const created = await createTransaction({
        productId: selectedProduct.id,
        provider: effectiveProvider,
        principalAmount: parsedPrincipal,
        paymentMethod: method,
        channel,
      });
      setTxSheetOpen(false);
      notify(
        `${formatTxTitle(created.productName, created.provider)} (${created.txNumber}) tercatat · Keuntungan +${formatRp(created.netProfit)}`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Transaksi belum tersimpan.", "error");
    } finally {
      setSavingTx(false);
    }
  };

  // ----- Sheet pembatalan ----------------------------------------------
  const [cancelTarget, setCancelTarget] = useState<TransactionDto | null>(null);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0] ?? "");
  const [sendingCancel, setSendingCancel] = useState(false);

  const requestCancel = useCallback(
    async (txId: string, reason: string) => {
      await apiFetch(`/api/v1/transactions/${txId}/request-void`, {
        method: "POST",
        body: { reason },
      });
      await refresh();
    },
    [refresh]
  );

  const openCancel = useCallback((tx: TransactionDto) => {
    setCancelTarget(tx);
    setCancelReason(CANCEL_REASONS[0] ?? "");
  }, []);

  // ----- Struk -----------------------------------------------------------
  const [receiptTx, setReceiptTx] = useState<TransactionDto | null>(null);
  const openReceipt = useCallback((tx: TransactionDto) => setReceiptTx(tx), []);

  // ----- Pelunasan piutang ---------------------------------------------
  const [payTarget, setPayTarget] = useState<ReceivableDto | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [savingPay, setSavingPay] = useState(false);

  const openPay = useCallback((rec: ReceivableDto) => {
    setPayTarget(rec);
    setPayAmount(String(Math.max(0, rec.remainingAmount)));
    setPayMethod("CASH");
  }, []);

  const payReceivable = useCallback(
    async (recId: string, amount: number, paymentMethod: PaymentMethod) => {
      await apiFetch(`/api/v1/receivables/${recId}/payments`, {
        method: "POST",
        body: { amount, paymentMethod },
      });
      await refresh();
    },
    [refresh]
  );

  const addExpense = useCallback(
    async (input: CreateExpenseInput) => {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        idempotencyKey: createIdempotencyKey(),
        body: { outletId: ownerOutletId ?? undefined, category: input.category, amount: input.amount, note: input.note },
      });
      await refresh();
    },
    [ownerOutletId, refresh]
  );

  const addReceivable = useCallback(
    async (input: CreateReceivableInput) => {
      await apiFetch("/api/v1/receivables", {
        method: "POST",
        body: {
          outletId: ownerOutletId ?? undefined,
          type: input.type,
          partyName: input.partyName,
          amount: input.amount,
          note: input.note,
        },
      });
      await refresh();
    },
    [ownerOutletId, refresh]
  );

  // ----- Logout ------------------------------------------------------------
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  };

  const outlet = useMemo(
    () =>
      user
        ? {
            id: ownerOutletId ?? user.outletId ?? "",
            name:
              summary?.outletName ??
              ownerOutlets.find((x) => x.id === ownerOutletId)?.name ??
              user.outletName ??
              "Portal Kasir",
          }
        : null,
    [ownerOutletId, ownerOutlets, summary?.outletName, user]
  );

  const openReceivablesCount = useMemo(
    () => receivables.filter((r) => r.status === "OPEN" || r.status === "PARTIAL").length,
    [receivables]
  );

  // Header sticky (lihat OwnerShell): transparan → tembus pandang → solid + ringkasan.
  const [headerPin, setHeaderPin] = useState<HeaderPin | null>(null);
  const [topSentinelRef, scrolled] = usePastTop(0);
  const headerSolid = headerPin ? headerPin.solid : scrolled;

  const ctxValue = useMemo<KasirContextValue | null>(
    () =>
      user && outlet
        ? {
            user,
            outlet,
            products,
            summary,
            transactions,
            expenses,
            receivables,
            voidNotes,
            today,
            refreshing,
            refresh,
            notify,
            openTxSheet,
            openReceipt,
            openCancel,
            openPay,
            createTransaction,
            requestCancel,
            addExpense,
            addReceivable,
            payReceivable,
            setHeaderPin,
          }
        : null,
    [
      setHeaderPin,
      addExpense,
      addReceivable,
      createTransaction,
      expenses,
      notify,
      openCancel,
      openPay,
      openReceipt,
      openTxSheet,
      outlet,
      payReceivable,
      products,
      receivables,
      refresh,
      refreshing,
      requestCancel,
      summary,
      today,
      transactions,
      user,
      voidNotes,
    ]
  );

  if (loading) {
    return (
      <div className="linkas-mobile-backdrop flex min-h-screen justify-center sm:px-4 sm:py-6">
        <div className="linkas-kasir-surface flex min-h-screen w-full flex-col gap-4 p-4 sm:min-h-[820px] sm:max-w-[430px] sm:rounded-[30px]">
          <div className="h-15 animate-pulse rounded-2xl bg-white/70 dark:bg-white/10" />
          <div className="h-40 animate-pulse rounded-2xl bg-[#00529C]/20" />
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[108px] animate-pulse rounded-2xl bg-white/70 dark:bg-white/10" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!user || !ctxValue || !outlet) {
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

  const activeTab: "kasir" | "riwayat" | "pengeluaran" | "piutang" = pathname.startsWith("/kasir/riwayat")
    ? "riwayat"
    : pathname.startsWith("/kasir/pengeluaran")
      ? "pengeluaran"
      : pathname.startsWith("/kasir/piutang")
        ? "piutang"
        : "kasir";

  const navItemClass = (tab: typeof activeTab) =>
    `flex h-full flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
      activeTab === tab
        ? "text-[#00529C] dark:text-[#60B2FF] font-semibold"
        : "text-slate-500 dark:text-slate-400"
    }`;
  const navPillClass = (tab: typeof activeTab) =>
    `inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
      activeTab === tab ? "bg-[#00529C]/12 dark:bg-[#60B2FF]/15" : ""
    }`;

  /**
   * Nav bawah 5 slot. Varian "mobile" dirender ke <body> (portal) dengan
   * position: fixed agar selalu menempel di dasar layar seperti aplikasi native
   * dan tidak terpengaruh wrapper halaman; varian "frame" tetap absolute di
   * dalam bingkai HP pada layar >= 640px.
   */
  const renderBottomNav = (variant: "mobile" | "frame") => (
    <nav
      aria-label="Navigasi bawah kasir"
      className={
        variant === "mobile"
          ? "fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200/80 bg-white pb-[env(safe-area-inset-bottom)] dark:border-white/10 dark:bg-[#0D1A2F] sm:hidden"
          : "absolute inset-x-0 bottom-0 z-30 hidden grid-cols-5 border-t border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0D1A2F] sm:grid"
      }
    >
      <Link href="/kasir" aria-current={activeTab === "kasir" ? "page" : undefined} className={`h-16 ${navItemClass("kasir")}`}>
        <span className={navPillClass("kasir")}>
          <Receipt className="h-5 w-5" />
        </span>
        <span className="text-[10px] leading-none">Kasir</span>
      </Link>

      <Link href="/kasir/riwayat" aria-current={activeTab === "riwayat" ? "page" : undefined} className={`h-16 ${navItemClass("riwayat")}`}>
        <span className={navPillClass("riwayat")}>
          <History className="h-5 w-5" />
        </span>
        <span className="text-[10px] leading-none">Riwayat</span>
      </Link>

      <div className="relative flex h-16 flex-col items-center justify-center gap-1">
        <button
          type="button"
          onClick={() => openTxSheet()}
          aria-label="Buat transaksi baru"
          className="absolute -top-[22px] left-1/2 flex h-14 w-14 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full bg-[#00529C] text-white shadow-[0_8px_20px_-6px_rgba(0,82,156,0.55)] ring-[6px] ring-white transition-transform duration-[120ms] active:scale-[0.94] dark:bg-[#0066C0] dark:ring-[#0D1A2F]"
        >
          <Plus className="h-6 w-6 stroke-[2.5]" />
        </button>
        <span aria-hidden="true" className="h-7" />
        <span className="text-[10px] font-semibold leading-none text-[#00529C] dark:text-[#60B2FF]">Transaksi</span>
      </div>

      <Link href="/kasir/pengeluaran" aria-current={activeTab === "pengeluaran" ? "page" : undefined} className={`h-16 ${navItemClass("pengeluaran")}`}>
        <span className={navPillClass("pengeluaran")}>
          <Wallet className="h-5 w-5" />
        </span>
        <span className="text-[10px] leading-none">Pengeluaran</span>
      </Link>

      <Link href="/kasir/piutang" aria-current={activeTab === "piutang" ? "page" : undefined} className={`relative h-16 ${navItemClass("piutang")}`}>
        <span className={`relative ${navPillClass("piutang")}`}>
          <HandCoins className="h-5 w-5" />
          {openReceivablesCount > 0 && <span className="absolute top-0.5 right-2 h-2 w-2 rounded-full bg-amber-500" />}
        </span>
        <span className="text-[10px] leading-none">Piutang</span>
      </Link>
    </nav>
  );

  const providers = selectedProduct ? providersFor(selectedProduct) : [];

  return (
    <KasirContext.Provider value={ctxValue}>
      <div className="linkas-mobile-backdrop flex min-h-screen justify-center text-[#14253B] dark:text-slate-100 sm:px-4 sm:py-6">
        {/* Kontainer aplikasi kasir ala HP */}
        <div className="linkas-kasir-surface relative flex min-h-screen w-full flex-col overflow-clip sm:min-h-[820px] sm:max-h-[880px] sm:max-w-[430px] sm:rounded-[30px] sm:border sm:border-white/75 sm:shadow-[0_24px_60px_-15px_rgba(0,82,156,0.24)] sm:dark:border-white/12 dark:sm:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)]">
          <div ref={topSentinelRef} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 h-px w-px" />
          {/* Header kompak: sticky di HP (window scroll), tetap di atas bingkai di desktop */}
          <header
            className={`sticky top-0 z-30 flex h-[calc(60px+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-2.5 border-b px-4 pt-[env(safe-area-inset-top)] sm:h-15 sm:pt-0 transition-[background-color,border-color,box-shadow] duration-200 ease-out motion-reduce:transition-none ${
              headerSolid
                ? "border-slate-200/80 bg-white shadow-[0_1px_10px_-2px_rgba(15,23,42,0.1)] dark:border-white/10 dark:bg-[#0D1A2F]"
                : scrolled
                  ? "border-transparent bg-white/70 backdrop-blur-xl dark:bg-[#0D1A2F]/70"
                  : "border-transparent bg-transparent"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <LinkasBrandLogo variant="icon" size="sm" priority />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold leading-tight text-[#14253B] dark:text-white">
                  {outlet.name}
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-mono">{user.userCode}</span> · {user.name}
                </p>
                {user.role === "OWNER" && ownerOutlets.length > 1 && (
                  <select
                    value={ownerOutletId ?? ""}
                    onChange={(e) => setOwnerOutletId(e.target.value)}
                    aria-label="Pilih gerai yang dibuka Owner"
                    className="mt-0.5 h-6 max-w-[180px] rounded-md border border-[#00529C]/15 bg-white/70 px-1.5 text-[10px] font-semibold text-[#00529C] dark:border-white/15 dark:bg-white/10 dark:text-[#60B2FF]"
                  >
                    {ownerOutlets.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.code} · {x.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {headerPin?.summaryValue && (
                <div
                  aria-hidden={!headerSolid}
                  className={`mr-1 hidden w-[84px] shrink-0 text-right leading-tight transition-opacity duration-200 ease-out motion-reduce:transition-none min-[360px]:block ${
                    headerSolid ? "opacity-100" : "opacity-0"
                  }`}
                >
                  <p className="truncate text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">{headerPin.summaryLabel}</p>
                  <p className="truncate font-mono text-xs font-bold text-[#15803D] tabular-nums dark:text-emerald-400">{headerPin.summaryValue}</p>
                </div>
              )}
              <Link
                href="/kasir/progres"
                aria-label="Progres & Strategi"
                title="Progres & Strategi"
                aria-current={pathname.startsWith("/kasir/progres") ? "page" : undefined}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl hover:bg-[#00529C]/10 dark:hover:bg-white/10 ${
                  pathname.startsWith("/kasir/progres") ? "bg-[#00529C]/12 text-[#00529C] dark:bg-[#60B2FF]/15 dark:text-[#60B2FF]" : "text-[#F28C28]"
                }`}
              >
                <Sparkles className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[#00529C] hover:bg-[#00529C]/10 dark:text-[#60B2FF] dark:hover:bg-white/10"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Keluar ke halaman masuk"
                title="Keluar"
                disabled={loggingOut}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-600 hover:bg-[#00529C]/10 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-white/10"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Konten tab */}
          <main className="flex-1 space-y-4 px-4 py-4 pb-[calc(116px+env(safe-area-inset-bottom))] sm:overflow-y-auto sm:pb-28">{children}</main>

          {/* Nav bawah di dalam bingkai HP (desktop/tablet); di HP dirender lewat portal ke <body> */}
          {renderBottomNav("frame")}

          {/* Sheet transaksi cepat */}
          {txSheetOpen && selectedProduct && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setTxSheetOpen(false)}
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            >
              <form
                onSubmit={handleSaveTransaction}
                onClick={(e) => e.stopPropagation()}
                className="max-h-[90vh] w-full space-y-4 overflow-y-auto rounded-t-3xl border border-[#00529C]/12 bg-white p-5 dark:border-white/10 dark:bg-[#111C2E] sm:max-w-[410px] sm:rounded-2xl"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#14253B] dark:text-white">
                      Catat Transaksi Baru
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{outlet.name}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTxSheetOpen(false)}
                    aria-label="Tutup form transaksi"
                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Baca struk otomatis: foto struk EDC / BRILink Mobile atau tempel teks */}
                <section
                  aria-label="Baca struk otomatis"
                  className="space-y-2.5 rounded-2xl border border-[#00529C]/12 bg-[#F8F6F1] p-3.5 dark:border-white/12 dark:bg-[#16243A]"
                >
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#F28C28]" />
                    <p className="font-display text-sm font-bold text-[#14253B] dark:text-white">Baca struk otomatis</p>
                  </div>
                  <input
                    ref={scanFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handleScanFile}
                    className="hidden"
                    aria-label="Foto atau unggah struk transaksi"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={scanBusy}
                      onClick={() => scanFileRef.current?.click()}
                      className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#00529C]/25 bg-white text-sm font-semibold text-[#14253B] hover:border-[#0066C0] disabled:opacity-60 dark:border-white/15 dark:bg-[#111C2E] dark:text-white"
                    >
                      {scanBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                      <span>{scanBusy ? "Membaca…" : "Foto Struk"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={scanBusy}
                      onClick={() => setScanTextOpen((v) => !v)}
                      className={`inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border bg-white text-sm font-semibold transition-colors disabled:opacity-60 dark:bg-[#111C2E] ${
                        scanTextOpen
                          ? "border-[#0066C0] text-[#00529C] dark:text-[#60B2FF]"
                          : "border-[#00529C]/25 text-[#14253B] hover:border-[#0066C0] dark:border-white/15 dark:text-white"
                      }`}
                    >
                      <FileText className="h-4 w-4" />
                      <span>Teks / Contoh</span>
                    </button>
                  </div>

                  {scanTextOpen && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {DEMO_RECEIPTS.map((sample) => (
                          <button
                            key={sample.id}
                            type="button"
                            disabled={scanBusy}
                            onClick={() => {
                              setScanRawText(sample.rawText);
                              void runReceiptParse({ rawText: sample.rawText });
                            }}
                            className="cursor-pointer rounded-lg border border-[#00529C]/20 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#00529C] hover:bg-[#EBF4FC] disabled:opacity-60 dark:border-white/15 dark:bg-[#111C2E] dark:text-[#60B2FF]"
                          >
                            {sample.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={4}
                        value={scanRawText}
                        onChange={(e) => setScanRawText(e.target.value)}
                        placeholder="Tempel teks bukti transaksi dari BRILink Mobile atau struk EDC di sini…"
                        aria-label="Teks struk transaksi"
                        className="min-h-[88px] w-full rounded-xl border border-[#00529C]/15 bg-white px-3 py-2 font-mono text-xs text-[#14253B] dark:border-white/15 dark:bg-[#111C2E] dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={scanBusy}
                        onClick={handleScanText}
                        className="h-10 w-full cursor-pointer rounded-xl bg-[#00529C] text-xs font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"
                      >
                        {scanBusy ? "Membaca teks struk…" : "Baca Teks Struk"}
                      </button>
                    </div>
                  )}

                  {scanResult && !scanError && (
                    <p className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        {scanResult.source === "GEMINI_VISION" ? "Foto terbaca" : "Teks terbaca"}
                        {scanResult.matchedProductName ? ` · ${scanResult.matchedProductName}` : ""}
                        {scanResult.principalAmount ? ` · ${formatRp(scanResult.principalAmount)}` : ""}
                        {scanResult.referenceNo ? ` · Ref ${scanResult.referenceNo}` : ""}
                      </span>
                    </p>
                  )}
                  {scanError && (
                    <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      {scanError}
                    </p>
                  )}
                </section>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Jenis Layanan
                  </label>
                  <div className="flex items-start gap-3">
                    <Image
                      src={mascotForProduct(selectedProduct)}
                      alt={`Ilustrasi ${selectedProduct.name}`}
                      width={72}
                      height={72}
                      className="h-[72px] w-[72px] shrink-0 rounded-2xl border border-[#00529C]/12 bg-white object-cover dark:border-white/12"
                    />
                    <div className="grid flex-1 grid-cols-3 gap-1.5">
                      {products.map((p) => {
                        const isSelected = p.id === selectedProduct.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => selectProductInSheet(p)}
                            className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] font-semibold transition-colors ${
                              isSelected
                                ? "border-[#00529C] bg-[#00529C] text-white dark:border-[#0066C0] dark:bg-[#0066C0]"
                                : "border-[#00529C]/12 bg-[#F8F6F1] text-slate-700 dark:border-white/12 dark:bg-[#16243A] dark:text-slate-300"
                            }`}
                          >
                            <Image src={mascotForProduct(p)} alt="" width={28} height={28} className="h-7 w-7 rounded-lg bg-white object-cover" />
                            <span className="line-clamp-2 w-full text-center leading-tight">{productShortName(p)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {providerLabelFor(selectedProduct)}
                    </label>
                    {fee.isInterbank && fee.interbankSurcharge > 0 && (
                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        Tarif Antar Bank
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {providers.map((prov) => {
                      const active = !customProviderMode && selectedProvider === prov;
                      return (
                        <button
                          key={prov}
                          type="button"
                          onClick={() => {
                            setCustomProviderMode(false);
                            setSelectedProvider(prov);
                          }}
                          className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? "border-[#0066C0] bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]"
                              : "border-[#00529C]/12 bg-white text-slate-700 hover:border-[#0066C0]/50 dark:border-white/12 dark:bg-[#16243A] dark:text-slate-300"
                          }`}
                        >
                          {prov}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCustomProviderMode(true)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        customProviderMode
                          ? "border-[#0066C0] bg-[#EBF4FC] text-[#00529C] dark:bg-[#0E2A4F] dark:text-[#60B2FF]"
                          : "border-dashed border-[#00529C]/25 text-slate-500 dark:border-white/20 dark:text-slate-400"
                      }`}
                    >
                      + Lainnya
                    </button>
                  </div>

                  {customProviderMode && (
                    <input
                      type="text"
                      value={customProviderText}
                      onChange={(e) => setCustomProviderText(e.target.value)}
                      maxLength={40}
                      placeholder={`Tulis nama ${providerLabelFor(selectedProduct).toLowerCase()}…`}
                      className="mt-2 h-10 w-full rounded-xl border border-[#0066C0] bg-[#F8F6F1] px-3.5 text-sm text-[#14253B] dark:bg-[#16243A] dark:text-white"
                    />
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nominal Pokok (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={principalInput}
                    onChange={(e) => setPrincipalInput(e.target.value.replace(/\D/g, ""))}
                    className="h-12 w-full rounded-xl border border-[#00529C]/20 bg-[#F8F6F1] px-4 font-mono text-base font-bold text-[#14253B] tabular-nums dark:border-white/15 dark:bg-[#16243A] dark:text-white"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {PRINCIPAL_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setPrincipalInput(String(amt))}
                        className="cursor-pointer rounded-lg bg-[#F4F1EA] px-2.5 py-1 font-mono text-[11px] text-[#14253B] hover:bg-[#EBF4FC] dark:bg-[#16243A] dark:text-slate-200"
                      >
                        {amt >= 1_000_000 ? `${amt / 1_000_000}jt` : `${amt / 1_000}rb`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Metode Bayar
                    </label>
                    <select
                      value={method}
                      onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                      className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
                    >
                      {PAYMENT_METHOD_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Kanal
                    </label>
                    <select
                      value={channel}
                      onChange={(e) => setChannel(e.target.value as TxChannel)}
                      className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
                    >
                      {CHANNEL_OPTIONS.map((ch) => (
                        <option key={ch} value={ch}>
                          {CHANNEL_LABEL[ch]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Preview tarif & keuntungan (angka dari server) */}
                <div
                  className={`space-y-1.5 rounded-xl border border-emerald-200/80 bg-[#F4F8F5] p-3.5 text-xs transition-opacity dark:border-emerald-500/20 dark:bg-emerald-950/30 ${
                    fee.loading ? "opacity-70" : ""
                  }`}
                >
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-300">Ringkasan layanan</span>
                    <span className="font-semibold text-[#14253B] dark:text-white">
                      {formatTxTitle(selectedProduct.name, effectiveProvider || "—")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-300">Biaya admin pelanggan</span>
                    <span className="font-mono font-semibold text-[#14253B] tabular-nums dark:text-white">
                      {formatRp(fee.adminFee)}
                    </span>
                  </div>
                  {fee.bankFee > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Potongan biaya bank</span>
                      <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        -{formatRp(fee.bankFee)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-emerald-200/80 pt-1.5 font-semibold dark:border-emerald-500/20">
                    <span className="text-[#15803D] dark:text-emerald-400">Keuntungan bersih</span>
                    <span className="font-mono text-[#15803D] tabular-nums dark:text-emerald-400">
                      +{formatRp(fee.netProfit)}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingTx}
                  className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] disabled:opacity-60 dark:bg-[#0066C0]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{savingTx ? "Menyimpan…" : "Simpan Transaksi"}</span>
                </button>
              </form>
            </div>
          )}

          {/* Sheet ajukan pembatalan */}
          {cancelTarget && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setCancelTarget(null)}
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full space-y-4 rounded-t-3xl border border-[#00529C]/12 bg-white p-5 dark:border-white/10 dark:bg-[#111C2E] sm:max-w-[390px] sm:rounded-2xl"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#14253B] dark:text-white">
                    Ajukan pembatalan
                  </h2>
                  <button
                    type="button"
                    onClick={() => setCancelTarget(null)}
                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-[#14253B] dark:text-white">
                    {cancelTarget.txNumber}
                  </span>{" "}
                  · {formatTxTitle(cancelTarget.productName, cancelTarget.provider)} (
                  {formatRp(cancelTarget.principalAmount)}). Pengajuan akan ditinjau Owner.
                </p>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Pilih alasan pembatalan
                  </p>
                  {CANCEL_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setCancelReason(r)}
                      className={`w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                        cancelReason === r
                          ? "border-rose-500 bg-rose-50 font-semibold text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
                          : "border-[#00529C]/12 text-slate-700 dark:border-white/12 dark:text-slate-300"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCancelTarget(null)}
                    className="h-11 flex-1 cursor-pointer rounded-xl border border-[#00529C]/15 text-xs font-semibold text-slate-700 dark:border-white/15 dark:text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={sendingCancel}
                    onClick={async () => {
                      if (!cancelTarget) return;
                      setSendingCancel(true);
                      try {
                        await requestCancel(cancelTarget.id, cancelReason);
                        notify(`Pengajuan batal ${cancelTarget.txNumber} dikirim ke Owner.`, "info");
                        setCancelTarget(null);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : "Pengajuan belum terkirim.", "error");
                      } finally {
                        setSendingCancel(false);
                      }
                    }}
                    className="h-11 flex-1 cursor-pointer rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    {sendingCancel ? "Mengirim…" : "Kirim ke Owner"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Sheet pelunasan piutang */}
          {payTarget && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setPayTarget(null)}
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full space-y-4 rounded-t-3xl border border-[#00529C]/12 bg-white p-5 dark:border-white/10 dark:bg-[#111C2E] sm:max-w-[390px] sm:rounded-2xl"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#14253B] dark:text-white">
                    Catat pelunasan
                  </h2>
                  <button
                    type="button"
                    onClick={() => setPayTarget(null)}
                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pihak: <strong className="text-[#14253B] dark:text-white">{payTarget.partyName}</strong>
                </p>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nominal diterima (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value.replace(/\D/g, ""))}
                    className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3.5 font-mono text-sm font-bold text-[#14253B] tabular-nums dark:border-white/15 dark:bg-[#16243A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Diterima melalui
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="h-11 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-3 text-sm text-[#14253B] dark:border-white/15 dark:bg-[#16243A] dark:text-white"
                  >
                    {PAY_METHOD_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={savingPay}
                  onClick={async () => {
                    const amt = parseAmountInput(payAmount);
                    if (amt <= 0 || !payTarget) return;
                    setSavingPay(true);
                    try {
                      await payReceivable(payTarget.id, amt, payMethod);
                      notify(`Pelunasan ${formatRp(amt)} dari ${payTarget.partyName} tercatat.`);
                      setPayTarget(null);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : "Pelunasan belum tersimpan.", "error");
                    } finally {
                      setSavingPay(false);
                    }
                  }}
                  className="h-11 w-full cursor-pointer rounded-xl bg-[#15803D] text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingPay ? "Menyimpan…" : "Simpan Pelunasan"}
                </button>
              </div>
            </div>
          )}

          {/* Struk digital */}
          {receiptTx && (
            <LinkasReceiptModal
              tx={toReceiptTx(receiptTx, voidNotes)}
              onClose={() => setReceiptTx(null)}
              onNotify={(m) => notify(m, "info")}
            />
          )}
        </div>
      </div>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      {portalReady && !keyboardOpen && createPortal(renderBottomNav("mobile"), document.body)}
    </KasirContext.Provider>
  );
}
