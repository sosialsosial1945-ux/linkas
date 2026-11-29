/**
 * Helper tampilan portal LinKas — pemetaan enum API ke label UI prototype
 * (`docs/design-assets/prototype`, RapiUI 29 Nov 2026) dan format uang.
 *
 * Semua angka tetap berasal dari server; file ini hanya memformat.
 */
import type {
  ExpenseDto,
  PaymentMethod,
  ProductDto,
  ProviderGroup,
  ReceivableStatus,
  ReceivableType,
  TxChannel,
  TxStatus,
} from "@/types/api";

/** `Rp1.010.000` tanpa spasi (UX Copy Style Guide 4.7). */
export function formatRp(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return value < 0 ? `-Rp${formatted}` : `Rp${formatted}`;
}

/** `14:35 WIB` dari instant UTC. */
export function timeLabelWib(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const shifted = new Date(d.getTime() + 7 * 60 * 60_000);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} WIB`;
}

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
  DEBIT_EDC: "Debit EDC",
};
export const PAYMENT_METHOD_OPTIONS: PaymentMethod[] = [
  "CASH",
  "TRANSFER",
  "QRIS",
  "DEBIT_EDC",
];

export const CHANNEL_LABEL: Record<TxChannel, string> = {
  EDC_FISIK: "EDC",
  BRILINK_MOBILE: "Mobile",
  LAINNYA: "Lainnya",
};
export const CHANNEL_OPTIONS: TxChannel[] = [
  "EDC_FISIK",
  "BRILINK_MOBILE",
  "LAINNYA",
];

export type TxStatusLabel = "Aktif" | "Menunggu" | "Batal";
export const TX_STATUS_LABEL: Record<TxStatus, TxStatusLabel> = {
  POSTED: "Aktif",
  PENDING_VOID: "Menunggu",
  VOIDED: "Batal",
};
export const TX_STATUS_BY_LABEL: Record<TxStatusLabel, TxStatus> = {
  Aktif: "POSTED",
  Menunggu: "PENDING_VOID",
  Batal: "VOIDED",
};

export const RECEIVABLE_TYPE_LABEL: Record<ReceivableType, string> = {
  KASBON: "Kasbon",
  SALAH_TF: "Salah TF",
  DANA_TALANGAN: "Dana Talangan",
};
/** Urutan tombol di form piutang prototype. */
export const RECEIVABLE_TYPE_OPTIONS: ReceivableType[] = [
  "SALAH_TF",
  "KASBON",
  "DANA_TALANGAN",
];

export const RECEIVABLE_STATUS_LABEL: Record<ReceivableStatus, string> = {
  OPEN: "Belum Lunas",
  PARTIAL: "Sebagian",
  SETTLED: "Lunas",
  WRITTEN_OFF: "Kerugian",
};

/** Kategori pengeluaran DB (`docs/02 BR-11`) dengan label gaya prototype. */
export const EXPENSE_CATEGORY_OPTIONS: { value: ExpenseDto["category"]; label: string }[] = [
  { value: "KERTAS_STRUK", label: "Kertas Struk EDC" },
  { value: "LISTRIK_AIR", label: "Listrik & Air" },
  { value: "INTERNET", label: "Internet" },
  { value: "KONSUMSI", label: "Konsumsi & Kebersihan" },
  { value: "TRANSPORT", label: "Transport" },
  { value: "GAJI", label: "Gaji" },
  { value: "SEWA", label: "Sewa" },
  { value: "LAINNYA", label: "Lainnya" },
];
export function expenseCategoryLabel(value: string): string {
  return EXPENSE_CATEGORY_OPTIONS.find((c) => c.value === value)?.label ?? value;
}

/** Pilihan provider per kelompok (sama dengan prototype). Kasir boleh menulis lainnya. */
export const PROVIDER_OPTIONS: Record<ProviderGroup, string[]> = {
  BANK: [
    "BRI",
    "BCA",
    "Mandiri",
    "BNI",
    "BSI",
    "BTN",
    "CIMB Niaga",
    "SeaBank",
    "Bank Jago",
    "BPD / Daerah",
  ],
  EWALLET: ["GoPay", "DANA", "OVO", "ShopeePay", "LinkAja", "ISaku", "Sakuku", "AstraPay"],
  BILLER: [
    "PLN Token / Listrik",
    "BPJS Kesehatan",
    "PDAM",
    "Cicilan FIF / Adira",
    "IndiHome / WiFi",
    "PBB / Pajak",
  ],
  OPERATOR: ["Telkomsel", "Indosat (IM3)", "XL / Axis", "Tri (3)", "Smartfren", "by.U"],
  NONE: [],
};

export function providersFor(product: ProductDto): string[] {
  return PROVIDER_OPTIONS[product.providerGroup] ?? [];
}

export function productShortName(product: ProductDto): string {
  return product.shortName ?? product.name;
}

export function providerLabelFor(product: ProductDto): string {
  return product.providerLabel ?? "Pilih Provider";
}

/** Judul transaksi gaya prototype: `Transfer BCA`, `Tarik Tunai BRI`, `Top-up DANA`. */
export function formatTxTitle(productName: string, provider: string | null | undefined): string {
  if (!provider) return productName;
  if (productName === "Transfer Bank") return `Transfer ${provider}`;
  if (productName === "Tarik Tunai") return `Tarik Tunai ${provider}`;
  if (productName === "Setor Tunai") return `Setor Tunai ${provider}`;
  if (productName === "Top-up E-Wallet") return `Top-up ${provider}`;
  if (productName === "Bayar Tagihan") return `Tagihan ${provider}`;
  if (productName === "Pulsa & Paket Data") return `Pulsa ${provider}`;
  return `${productName} · ${provider}`;
}

/** Angka saja dari input teks nominal. */
export function parseAmountInput(raw: string): number {
  return Number(raw.replace(/\D/g, "")) || 0;
}

/** `Hari ini, 08:15 WIB` / `28 Nov 2026, 14:35 WIB` / `Belum pernah masuk`. */
export function formatLastLogin(iso: string | null | undefined): string {
  if (!iso) return "Belum pernah masuk";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const shifted = new Date(d.getTime() + 7 * 60 * 60_000);
  const dateIso = shifted.toISOString().slice(0, 10);
  const todayIso = new Date(Date.now() + 7 * 60 * 60_000).toISOString().slice(0, 10);
  const time = timeLabelWib(iso);
  if (dateIso === todayIso) return `Hari ini, ${time}`;
  const [y, m, dd] = dateIso.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${dd} ${names[(m ?? 1) - 1]} ${y}, ${time}`;
}

/** `28 Nov 2026` dari business_date. */
export function formatBusinessDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  if (!y || !m || !d) return iso;
  return `${d} ${names[m - 1]} ${y}`;
}

/** Inisial nama (`Rina Wulandari` -> `RW`). */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((p) => p[0] ?? "").join("").toUpperCase() || "LK";
}
