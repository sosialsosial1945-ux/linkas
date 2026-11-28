/**
 * Seed data uji LinkKas (`T-002`).
 *
 * Isi: 6 gerai, 1 Owner + 6 pegawai, katalog produk BRILink, tarif 3 mode
 * (`FLAT_TIER`, `PERCENTAGE`, `SELL_MINUS_COST`), lalu 30 hari transaksi,
 * pengeluaran, pembatalan, dan Uang Belum Kembali.
 *
 * Perintah:
 *   npm run db:seed              -> kosongkan lalu isi ulang data uji
 *   npm run db:seed -- --clear   -> hanya kosongkan tabel data uji
 *   SEED_DAYS=7 npm run db:seed  -> perpendek rentang hari
 *
 * CATATAN: script ini MENGOSONGKAN tabel. Hanya untuk database development.
 * Jalan di `NODE_ENV=production` ditolak kecuali `SEED_FORCE=1`.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { closeDb, db } from "../../src/lib/db";
import {
  auditLogs,
  expenses,
  outlets,
  products,
  profitRules,
  receivablePayments,
  receivables,
  transactions,
  users,
  voidRequests,
  type NewExpense,
  type NewProduct,
  type NewProfitRule,
  type NewTransaction,
} from "../../src/lib/db/schema";
import { hashPassword } from "../../src/lib/auth/password";
import { addBusinessDays, toBusinessDate } from "../../src/lib/domain/business-date";

// ---------------------------------------------------------------------------
// Util acak deterministik: seed sama -> data sama, supaya bug bisa diulang.
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261128);
const randInt = (min: number, max: number) =>
  min + Math.floor(rand() * (max - min + 1));
const pick = <T>(arr: readonly T[]): T => arr[randInt(0, arr.length - 1)] as T;
const chance = (p: number) => rand() < p;

/** Nominal "bulat" seperti input kasir sungguhan (kelipatan Rp10.000/Rp50.000). */
function roundAmount(value: number, unit: number) {
  return Math.max(unit, Math.round(value / unit) * unit);
}

// ---------------------------------------------------------------------------
// Master data
// ---------------------------------------------------------------------------
const OUTLET_SEED = [
  { code: "G1", name: "BRILink Pasar Baru", address: "Jl. Pasar Baru No. 12" },
  { code: "G2", name: "BRILink Simpang Tiga", address: "Jl. Raya Simpang Tiga No. 4" },
  { code: "G3", name: "BRILink Terminal", address: "Jl. Terminal Lama No. 8" },
  { code: "G4", name: "BRILink Perumnas", address: "Jl. Perumnas Blok C No. 21" },
  { code: "G5", name: "BRILink Depan Sekolah", address: "Jl. Pendidikan No. 3" },
  { code: "G6", name: "BRILink Pasar Ikan", address: "Jl. Pelabuhan No. 17" },
] as const;

const STAFF_NAMES = [
  "Siti Aminah",
  "Rudi Hartono",
  "Dewi Lestari",
  "Agus Pratama",
  "Nur Hidayah",
  "Bayu Saputra",
] as const;

type ProductSeed = Omit<NewProduct, "id"> & { code: string };

const PRODUCT_SEED: ProductSeed[] = [
  // PERBANKAN
  { code: "TARIK_TUNAI", name: "Tarik Tunai", category: "PERBANKAN", cashFlowDirection: "OUTFLOW", isFavorite: true, sortOrder: 10, defaultCostAmount: 0 },
  { code: "SETOR_TUNAI", name: "Setor Tunai", category: "PERBANKAN", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 20, defaultCostAmount: 0 },
  { code: "TRANSFER_BANK", name: "Transfer Bank", category: "PERBANKAN", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 30, defaultCostAmount: 2500 },
  { code: "CEK_SALDO", name: "Cek Saldo", category: "PERBANKAN", cashFlowDirection: "INFLOW", sortOrder: 90, defaultCostAmount: 0 },
  // EWALLET
  { code: "TOPUP_DANA", name: "Top Up DANA", category: "EWALLET", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 40, defaultCostAmount: 0 },
  { code: "TOPUP_GOPAY", name: "Top Up GoPay", category: "EWALLET", cashFlowDirection: "INFLOW", sortOrder: 50, defaultCostAmount: 0 },
  { code: "TOPUP_OVO", name: "Top Up OVO", category: "EWALLET", cashFlowDirection: "INFLOW", sortOrder: 55, defaultCostAmount: 0 },
  { code: "TOPUP_SHOPEEPAY", name: "Top Up ShopeePay", category: "EWALLET", cashFlowDirection: "INFLOW", sortOrder: 56, defaultCostAmount: 0 },
  // EMONEY
  { code: "TOPUP_BRIZZI", name: "Top Up BRIZZI", category: "EMONEY", cashFlowDirection: "INFLOW", sortOrder: 60, defaultCostAmount: 0 },
  { code: "TOPUP_ETOLL", name: "Top Up e-Toll", category: "EMONEY", cashFlowDirection: "INFLOW", sortOrder: 61, defaultCostAmount: 0 },
  // TAGIHAN_PPOB
  { code: "PLN_TOKEN", name: "Token Listrik PLN", category: "TAGIHAN_PPOB", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 15, defaultCostAmount: 1500 },
  { code: "PLN_TAGIHAN", name: "Tagihan Listrik PLN", category: "TAGIHAN_PPOB", cashFlowDirection: "INFLOW", sortOrder: 25, defaultCostAmount: 1500 },
  { code: "PDAM", name: "Tagihan PDAM", category: "TAGIHAN_PPOB", cashFlowDirection: "INFLOW", sortOrder: 70, defaultCostAmount: 1500 },
  { code: "BPJS_KES", name: "BPJS Kesehatan", category: "TAGIHAN_PPOB", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 35, defaultCostAmount: 2500 },
  { code: "TELKOM_INDIHOME", name: "Telkom IndiHome", category: "TAGIHAN_PPOB", cashFlowDirection: "INFLOW", sortOrder: 71, defaultCostAmount: 2500 },
  // ANGSURAN
  { code: "ANGSURAN_FIF", name: "Angsuran FIF", category: "ANGSURAN", cashFlowDirection: "INFLOW", sortOrder: 75, defaultCostAmount: 2500 },
  { code: "ANGSURAN_ADIRA", name: "Angsuran Adira", category: "ANGSURAN", cashFlowDirection: "INFLOW", sortOrder: 76, defaultCostAmount: 2500 },
  { code: "ANGSURAN_BAF", name: "Angsuran BAF", category: "ANGSURAN", cashFlowDirection: "INFLOW", sortOrder: 77, defaultCostAmount: 2500 },
  // PULSA_DATA
  { code: "PULSA_TELKOMSEL", name: "Pulsa Telkomsel", category: "PULSA_DATA", cashFlowDirection: "INFLOW", isFavorite: true, sortOrder: 45, defaultCostAmount: 0 },
  { code: "PULSA_XL", name: "Pulsa XL", category: "PULSA_DATA", cashFlowDirection: "INFLOW", sortOrder: 80, defaultCostAmount: 0 },
  { code: "PAKET_DATA", name: "Paket Data", category: "PULSA_DATA", cashFlowDirection: "INFLOW", sortOrder: 81, defaultCostAmount: 0 },
  // VOUCHER_ACC
  { code: "VOUCHER_GAME", name: "Voucher Game", category: "VOUCHER_ACC", cashFlowDirection: "INFLOW", sortOrder: 85, defaultCostAmount: 0 },
  { code: "KARTU_PERDANA", name: "Kartu Perdana", category: "VOUCHER_ACC", cashFlowDirection: "INFLOW", sortOrder: 86, defaultCostAmount: 0 },
  { code: "AKSESORIS_HP", name: "Aksesoris HP", category: "VOUCHER_ACC", cashFlowDirection: "INFLOW", sortOrder: 87, defaultCostAmount: 0 },
  // LAINNYA
  { code: "LAYANAN_LAIN", name: "Layanan Lain", category: "LAINNYA", cashFlowDirection: "INFLOW", sortOrder: 99, defaultCostAmount: 0 },
];

/**
 * Tarif keuntungan (`BR-01`). Rentang per (outlet_id, product_id) tidak boleh
 * tumpang tindih — dijaga constraint `profit_rules_no_overlap_excl`.
 */
type RuleSeed = Omit<NewProfitRule, "id" | "productId"> & { productCode: string };

const PERCENTAGE_TIERS = (productCode: string): RuleSeed[] => [
  { productCode, calcMode: "PERCENTAGE", minAmount: 1_000, maxAmount: 1_000_000, rateBps: 200, minProfit: 5_000, roundingUnit: 1_000 },
  { productCode, calcMode: "PERCENTAGE", minAmount: 1_000_001, maxAmount: 5_000_000, rateBps: 150, minProfit: 10_000, roundingUnit: 1_000 },
  { productCode, calcMode: "PERCENTAGE", minAmount: 5_000_001, maxAmount: 500_000_000, rateBps: 100, minProfit: 25_000, maxProfit: 150_000, roundingUnit: 1_000 },
];

const FLAT = (productCode: string, profit: number): RuleSeed => ({
  productCode,
  calcMode: "FLAT_TIER",
  minAmount: 1_000,
  maxAmount: 500_000_000,
  profitAmount: profit,
});

const SELL_MINUS_COST = (productCode: string, margin: number): RuleSeed => ({
  productCode,
  calcMode: "SELL_MINUS_COST",
  minAmount: 1_000,
  maxAmount: 500_000_000,
  profitAmount: margin,
});

const GLOBAL_RULES: RuleSeed[] = [
  ...PERCENTAGE_TIERS("TARIK_TUNAI"),
  ...PERCENTAGE_TIERS("SETOR_TUNAI"),
  ...PERCENTAGE_TIERS("TRANSFER_BANK"),
  FLAT("CEK_SALDO", 2_000),
  FLAT("TOPUP_DANA", 2_500),
  FLAT("TOPUP_GOPAY", 2_500),
  FLAT("TOPUP_OVO", 2_500),
  FLAT("TOPUP_SHOPEEPAY", 2_500),
  FLAT("TOPUP_BRIZZI", 3_000),
  FLAT("TOPUP_ETOLL", 3_000),
  FLAT("PLN_TOKEN", 3_000),
  FLAT("PLN_TAGIHAN", 3_000),
  FLAT("PDAM", 3_000),
  FLAT("BPJS_KES", 5_000),
  FLAT("TELKOM_INDIHOME", 5_000),
  FLAT("ANGSURAN_FIF", 5_000),
  FLAT("ANGSURAN_ADIRA", 5_000),
  FLAT("ANGSURAN_BAF", 5_000),
  SELL_MINUS_COST("PULSA_TELKOMSEL", 1_800),
  SELL_MINUS_COST("PULSA_XL", 1_500),
  SELL_MINUS_COST("PAKET_DATA", 2_000),
  SELL_MINUS_COST("VOUCHER_GAME", 2_000),
  SELL_MINUS_COST("KARTU_PERDANA", 3_000),
  SELL_MINUS_COST("AKSESORIS_HP", 5_000),
  FLAT("LAYANAN_LAIN", 2_000),
];

/** Tarif khusus gerai: menguji fallback outlet -> global di `BR-01`. */
const OUTLET_RULES: Record<string, RuleSeed[]> = {
  G3: [
    { productCode: "TARIK_TUNAI", calcMode: "PERCENTAGE", minAmount: 1_000, maxAmount: 1_000_000, rateBps: 250, minProfit: 6_000, roundingUnit: 1_000 },
    { productCode: "TARIK_TUNAI", calcMode: "PERCENTAGE", minAmount: 1_000_001, maxAmount: 500_000_000, rateBps: 150, minProfit: 12_000, maxProfit: 200_000, roundingUnit: 1_000 },
  ],
  G5: [FLAT("PLN_TOKEN", 3_500)],
};

// Bobot pemilihan produk supaya distribusi mirip gerai sungguhan.
const PRODUCT_WEIGHTS: Record<string, number> = {
  TARIK_TUNAI: 26,
  SETOR_TUNAI: 14,
  TRANSFER_BANK: 16,
  PLN_TOKEN: 12,
  TOPUP_DANA: 6,
  TOPUP_GOPAY: 3,
  TOPUP_OVO: 2,
  TOPUP_SHOPEEPAY: 2,
  PULSA_TELKOMSEL: 5,
  PULSA_XL: 2,
  PAKET_DATA: 2,
  BPJS_KES: 3,
  PLN_TAGIHAN: 2,
  PDAM: 1,
  TELKOM_INDIHOME: 1,
  ANGSURAN_FIF: 1,
  ANGSURAN_ADIRA: 1,
  TOPUP_BRIZZI: 1,
  TOPUP_ETOLL: 1,
  CEK_SALDO: 1,
  VOUCHER_GAME: 1,
  KARTU_PERDANA: 1,
  AKSESORIS_HP: 1,
  ANGSURAN_BAF: 1,
  LAYANAN_LAIN: 1,
};

const EXPENSE_SEED: { category: NewExpense["category"]; note: string; min: number; max: number }[] = [
  { category: "KERTAS_STRUK", note: "Beli 5 roll kertas struk EDC", min: 25_000, max: 60_000 },
  { category: "LISTRIK_AIR", note: "Token listrik kios", min: 50_000, max: 150_000 },
  { category: "INTERNET", note: "Paket data modem kios", min: 50_000, max: 120_000 },
  { category: "KONSUMSI", note: "Air minum dan kopi kios", min: 15_000, max: 45_000 },
  { category: "TRANSPORT", note: "Bensin setor tunai ke bank", min: 20_000, max: 60_000 },
  { category: "LAINNYA", note: "Perbaikan kabel printer EDC", min: 25_000, max: 90_000 },
];

// ---------------------------------------------------------------------------
// Kalkulasi tarif versi seed.
// Catatan: implementasi kanonik `BR-01` adalah milik `T-003`
// (src/lib/domain/). Versi di sini hanya untuk menghasilkan angka data uji
// yang konsisten; invarian `BR-02`/`BR-03` tetap dijaga CHECK di database.
// ---------------------------------------------------------------------------
function resolveSeedProfit(rule: RuleSeed, principal: number): number {
  if (rule.calcMode === "FLAT_TIER" || rule.calcMode === "SELL_MINUS_COST") {
    return rule.profitAmount ?? 0;
  }
  const rateBps = rule.rateBps ?? 0;
  const unit = rule.roundingUnit ?? 1_000;
  const raw = Math.ceil((principal * rateBps) / 10_000);
  const rounded = Math.ceil(raw / unit) * unit;
  const floored = Math.max(rounded, rule.minProfit ?? 0);
  return rule.maxProfit ? Math.min(floored, rule.maxProfit) : floored;
}

function principalFor(productCode: string): number {
  switch (productCode) {
    case "TARIK_TUNAI":
    case "SETOR_TUNAI":
      return roundAmount(randInt(1, 60) * 100_000, 50_000);
    case "TRANSFER_BANK":
      return roundAmount(randInt(1, 80) * 100_000, 50_000);
    case "PLN_TOKEN":
      return pick([20_000, 50_000, 100_000, 200_000, 500_000]);
    case "PLN_TAGIHAN":
      return roundAmount(randInt(80_000, 650_000), 1_000);
    case "PDAM":
      return roundAmount(randInt(40_000, 250_000), 1_000);
    case "BPJS_KES":
      return roundAmount(randInt(42_000, 350_000), 1_000);
    case "TELKOM_INDIHOME":
      return roundAmount(randInt(250_000, 600_000), 1_000);
    case "ANGSURAN_FIF":
    case "ANGSURAN_ADIRA":
    case "ANGSURAN_BAF":
      return roundAmount(randInt(450_000, 2_500_000), 10_000);
    case "PULSA_TELKOMSEL":
    case "PULSA_XL":
      return pick([10_200, 15_200, 20_300, 25_400, 50_600, 100_800]);
    case "PAKET_DATA":
      return pick([18_000, 28_000, 48_000, 78_000]);
    case "VOUCHER_GAME":
      return pick([10_000, 20_000, 50_000, 100_000]);
    case "KARTU_PERDANA":
      return pick([12_000, 25_000, 50_000]);
    case "AKSESORIS_HP":
      return pick([15_000, 25_000, 45_000, 75_000]);
    case "CEK_SALDO":
      return 1_000;
    default:
      return roundAmount(randInt(20_000, 500_000), 10_000);
  }
}

function weightedProductCode(): string {
  const entries = Object.entries(PRODUCT_WEIGHTS);
  const total = entries.reduce((acc, [, w]) => acc + w, 0);
  let roll = rand() * total;
  for (const [code, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return code;
  }
  return "TARIK_TUNAI";
}

/** Metode bayar mengikuti `BR-18`: Tarik Tunai uangnya masuk non-tunai. */
function paymentMethodFor(productCode: string): NewTransaction["paymentMethod"] {
  if (productCode === "TARIK_TUNAI") {
    return pick(["TRANSFER", "DEBIT_EDC", "QRIS"] as const);
  }
  if (chance(0.72)) return "CASH";
  return pick(["TRANSFER", "QRIS", "DEBIT_EDC"] as const);
}

/** Instant UTC untuk jam sibuk kios pada satu business_date WIB. */
function instantWithin(businessDate: string): Date {
  const hour = chance(0.55) ? randInt(7, 12) : randInt(13, 20);
  const minute = randInt(0, 59);
  const second = randInt(0, 59);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const ss = String(second).padStart(2, "0");
  const instant = new Date(`${businessDate}T${hh}:${mm}:${ss}+07:00`);
  // Jangan pernah menghasilkan transaksi bertanggal masa depan pada hari ini.
  const now = Date.now();
  return instant.getTime() > now ? new Date(now - randInt(0, 3_600_000)) : instant;
}

const TRUNCATE_ORDER = [
  "receivable_payments",
  "receivables",
  "void_requests",
  "audit_logs",
  "expenses",
  "transactions",
  "profit_rules",
  "products",
  "user_sessions",
  "users",
  "ai_insights_cache",
  "outlets",
];

async function clearAll() {
  await db.execute(
    sql.raw(`TRUNCATE TABLE ${TRUNCATE_ORDER.map((t) => `"${t}"`).join(", ")} CASCADE`)
  );
}

async function insertChunked<T>(
  label: string,
  rows: T[],
  insert: (chunk: T[]) => Promise<unknown>,
  chunkSize = 500
) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await insert(rows.slice(i, i + chunkSize));
  }
  console.log(`  ${label}: ${rows.length.toLocaleString("id-ID")} baris`);
}

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.SEED_FORCE !== "1") {
    throw new Error(
      "Seed menolak jalan di NODE_ENV=production. Pakai SEED_FORCE=1 bila memang disengaja."
    );
  }

  const clearOnly = process.argv.includes("--clear");
  const days = Number(process.env.SEED_DAYS ?? 30);
  const today = toBusinessDate();

  console.log("Mengosongkan tabel data uji...");
  await clearAll();
  if (clearOnly) {
    console.log("Selesai. Seluruh tabel data uji kosong.");
    return;
  }

  console.log(`Mengisi data uji ${days} hari terakhir (sampai ${today} WIB)...`);

  // --- Gerai ---
  const outletRows = await db
    .insert(outlets)
    .values(
      OUTLET_SEED.map((o) => ({
        code: o.code,
        name: o.name,
        address: o.address,
      }))
    )
    .returning({ id: outlets.id, code: outlets.code });
  const outletByCode = new Map(outletRows.map((o) => [o.code, o.id]));
  console.log(`  outlets: ${outletRows.length} baris`);

  // --- Pengguna ---
  // Kredensial development saja; produksi memakai kredensial yang di-set Owner.
  const ownerPassword = "ownerlinkkas2026";
  const staffPin = "123456";
  const [ownerHash, staffHash] = await Promise.all([
    hashPassword(ownerPassword),
    hashPassword(staffPin),
  ]);

  const userRows = await db
    .insert(users)
    .values([
      {
        userCode: "OWN-01",
        name: "Jemmi (Owner)",
        role: "OWNER",
        outletId: null,
        passwordHash: ownerHash,
      },
      ...OUTLET_SEED.map((o, i) => ({
        userCode: `PEG-${o.code}-01`,
        name: STAFF_NAMES[i] as string,
        role: "STAFF" as const,
        outletId: outletByCode.get(o.code) as string,
        passwordHash: staffHash,
      })),
    ])
    .returning({ id: users.id, userCode: users.userCode, outletId: users.outletId });

  const ownerId = userRows.find((u) => u.userCode === "OWN-01")?.id as string;
  const staffByOutlet = new Map(
    userRows
      .filter((u) => u.outletId)
      .map((u) => [u.outletId as string, u.id])
  );
  console.log(`  users: ${userRows.length} baris`);

  // --- Produk ---
  const productRows = await db
    .insert(products)
    .values(PRODUCT_SEED)
    .returning({
      id: products.id,
      code: products.code,
      defaultCostAmount: products.defaultCostAmount,
    });
  const productByCode = new Map(productRows.map((p) => [p.code, p]));
  console.log(`  products: ${productRows.length} baris`);

  // --- Tarif keuntungan ---
  const ruleValues: NewProfitRule[] = GLOBAL_RULES.map((r) => ({
    ...r,
    productId: productByCode.get(r.productCode)?.id as string,
    outletId: null,
  }));
  for (const [outletCode, rules] of Object.entries(OUTLET_RULES)) {
    for (const r of rules) {
      ruleValues.push({
        ...r,
        productId: productByCode.get(r.productCode)?.id as string,
        outletId: outletByCode.get(outletCode) as string,
      });
    }
  }
  // `productCode` hanya penanda di seed, bukan kolom tabel.
  const ruleRows = ruleValues.map(({ ...rest }) => {
    delete (rest as Record<string, unknown>).productCode;
    return rest;
  });
  await db.insert(profitRules).values(ruleRows);
  console.log(`  profit_rules: ${ruleRows.length} baris`);

  /** Cari tarif efektif: khusus gerai lebih dulu, lalu global (`BR-01`). */
  function findRule(outletCode: string, productCode: string, principal: number) {
    const outletSpecific = (OUTLET_RULES[outletCode] ?? []).find(
      (r) =>
        r.productCode === productCode &&
        principal >= (r.minAmount ?? 0) &&
        principal <= r.maxAmount
    );
    if (outletSpecific) return outletSpecific;
    return GLOBAL_RULES.find(
      (r) =>
        r.productCode === productCode &&
        principal >= (r.minAmount ?? 0) &&
        principal <= r.maxAmount
    );
  }

  // --- Transaksi 30 hari ---
  const txValues: NewTransaction[] = [];
  const pendingVoidTargets: { index: number; outletCode: string }[] = [];
  const voidedTargets: { index: number; outletCode: string }[] = [];

  for (let d = days - 1; d >= 0; d--) {
    const businessDate = addBusinessDays(today, -d);
    const weekday = new Date(`${businessDate}T12:00:00+07:00`).getUTCDay();
    // Sabtu lebih ramai, Minggu lebih sepi.
    const dayFactor = weekday === 6 ? 1.18 : weekday === 0 ? 0.74 : 1;

    for (const outlet of OUTLET_SEED) {
      // Tiap gerai punya karakter volume sendiri.
      const outletFactor = 0.78 + (OUTLET_SEED.indexOf(outlet) % 3) * 0.19;
      const count = Math.max(
        20,
        Math.round(randInt(96, 138) * dayFactor * outletFactor)
      );
      const outletId = outletByCode.get(outlet.code) as string;
      const userId = staffByOutlet.get(outletId) as string;

      for (let n = 1; n <= count; n++) {
        const productCode = weightedProductCode();
        const product = productByCode.get(productCode);
        if (!product) continue;
        const principal = principalFor(productCode);
        const rule = findRule(outlet.code, productCode, principal);
        if (!rule) continue;

        let profit = resolveSeedProfit(rule, principal);
        const overridden = chance(0.035);
        if (overridden) {
          profit = Math.max(0, profit + pick([-1_000, 1_000, 2_000]));
        }
        const cost = product.defaultCostAmount ?? 0;
        const createdAt = instantWithin(businessDate);
        const txNumber = `TRX-${outlet.code}-${businessDate.replaceAll("-", "")}-${String(n).padStart(4, "0")}`;

        txValues.push({
          txNumber,
          idempotencyKey: randomUUID(),
          outletId,
          userId,
          productId: product.id,
          channel: chance(0.62) ? "EDC_FISIK" : "BRILINK_MOBILE",
          paymentMethod: paymentMethodFor(productCode),
          principalAmount: principal,
          profitAmount: profit,
          costAmount: cost,
          totalAmount: principal + profit,
          netProfit: profit - cost,
          isProfitOverridden: overridden,
          referenceNo: chance(0.4) ? `***${randInt(1000, 9999)}` : null,
          note: chance(0.12) ? "Pelanggan langganan" : null,
          status: "POSTED",
          businessDate,
          createdAt,
          updatedAt: createdAt,
        });

        const index = txValues.length - 1;
        // Pembatalan: sebagian masih menunggu Owner, sebagian sudah disetujui.
        if (d <= 2 && chance(0.004)) {
          pendingVoidTargets.push({ index, outletCode: outlet.code });
        } else if (chance(0.0035)) {
          voidedTargets.push({ index, outletCode: outlet.code });
        }
      }
    }
  }

  for (const t of pendingVoidTargets) {
    (txValues[t.index] as NewTransaction).status = "PENDING_VOID";
  }
  for (const t of voidedTargets) {
    (txValues[t.index] as NewTransaction).status = "VOIDED";
  }

  const insertedTx: { id: string; index: number }[] = [];
  const CHUNK = 500;
  for (let i = 0; i < txValues.length; i += CHUNK) {
    const chunk = txValues.slice(i, i + CHUNK);
    const rows = await db
      .insert(transactions)
      .values(chunk)
      .returning({ id: transactions.id });
    rows.forEach((r, j) => insertedTx.push({ id: r.id, index: i + j }));
  }
  console.log(
    `  transactions: ${txValues.length.toLocaleString("id-ID")} baris ` +
      `(${pendingVoidTargets.length} PENDING_VOID, ${voidedTargets.length} VOIDED)`
  );

  const txIdByIndex = new Map(insertedTx.map((t) => [t.index, t.id]));

  // --- Permintaan pembatalan ---
  const VOID_REASONS = [
    "Nominal salah input, seharusnya lebih kecil",
    "Pelanggan membatalkan setelah struk tercetak",
    "Transaksi dobel karena jaringan lambat",
    "Salah pilih produk, seharusnya transfer bank",
  ];
  const voidRows = [
    ...pendingVoidTargets.map((t) => {
      const tx = txValues[t.index] as NewTransaction;
      return {
        transactionId: txIdByIndex.get(t.index) as string,
        outletId: tx.outletId,
        requestedBy: tx.userId,
        reason: pick(VOID_REASONS),
        status: "PENDING" as const,
        createdAt: new Date((tx.createdAt as Date).getTime() + 15 * 60_000),
      };
    }),
    ...voidedTargets.map((t) => {
      const tx = txValues[t.index] as NewTransaction;
      const requestedAt = new Date((tx.createdAt as Date).getTime() + 20 * 60_000);
      return {
        transactionId: txIdByIndex.get(t.index) as string,
        outletId: tx.outletId,
        requestedBy: tx.userId,
        reason: pick(VOID_REASONS),
        status: "APPROVED" as const,
        reviewedBy: ownerId,
        reviewedAt: new Date(requestedAt.getTime() + 90 * 60_000),
        ownerNote: "Disetujui, sudah dicek ke mutasi",
        createdAt: requestedAt,
      };
    }),
  ];
  if (voidRows.length > 0) {
    await insertChunked("void_requests", voidRows, (chunk) =>
      db.insert(voidRequests).values(chunk)
    );
  }

  // --- Pengeluaran operasional ---
  const expenseValues: NewExpense[] = [];
  for (let d = days - 1; d >= 0; d--) {
    const businessDate = addBusinessDays(today, -d);
    for (const outlet of OUTLET_SEED) {
      if (!chance(0.45)) continue;
      const template = pick(EXPENSE_SEED);
      const outletId = outletByCode.get(outlet.code) as string;
      expenseValues.push({
        outletId,
        category: template.category,
        amount: roundAmount(randInt(template.min, template.max), 500),
        note: template.note,
        status: "ACTIVE",
        businessDate,
        createdBy: staffByOutlet.get(outletId) as string,
        createdAt: instantWithin(businessDate),
      });
    }
  }
  // Pengeluaran Pusat (`outlet_id = null`, hanya Owner — `BR-11`).
  for (const [note, amount] of [
    ["Sewa server dan domain LinkKas", 185_000],
    ["Gaji admin pusat", 1_500_000],
    ["Bensin kunjungan 6 gerai", 320_000],
  ] as const) {
    expenseValues.push({
      outletId: null,
      category: note.startsWith("Gaji") ? "GAJI" : note.startsWith("Sewa") ? "SEWA" : "TRANSPORT",
      amount,
      note,
      status: "ACTIVE",
      businessDate: addBusinessDays(today, -randInt(1, Math.min(days - 1, 20))),
      createdBy: ownerId,
      createdAt: new Date(),
    });
  }
  // Satu pengeluaran salah input yang sudah di-void Owner (`ACTIVE -> VOIDED`).
  const voidedExpenseDate = addBusinessDays(today, -3);
  expenseValues.push({
    outletId: outletByCode.get("G2") as string,
    category: "LAINNYA",
    amount: 75_000,
    note: "Salah input, dobel dengan nota sebelumnya",
    status: "VOIDED",
    voidReason: "Dobel dengan pengeluaran kertas struk hari yang sama",
    voidedBy: ownerId,
    voidedAt: new Date(`${voidedExpenseDate}T10:00:00+07:00`),
    businessDate: voidedExpenseDate,
    createdBy: staffByOutlet.get(outletByCode.get("G2") as string) as string,
    createdAt: new Date(`${voidedExpenseDate}T08:30:00+07:00`),
  });

  await insertChunked("expenses", expenseValues, (chunk) =>
    db.insert(expenses).values(chunk)
  );

  // --- Uang Belum Kembali (`BR-17`) ---
  const g1 = outletByCode.get("G1") as string;
  const g4 = outletByCode.get("G4") as string;
  const g6 = outletByCode.get("G6") as string;
  const salahTfSource = insertedTx.find(
    (t) => (txValues[t.index] as NewTransaction).productId === productByCode.get("TRANSFER_BANK")?.id
  );

  const receivableRows = await db
    .insert(receivables)
    .values([
      {
        outletId: g1,
        type: "KASBON",
        partyName: "Pak Sumardi (warung sebelah)",
        amount: 500_000,
        paidAmount: 200_000,
        status: "PARTIAL",
        note: "Kasbon tarik tunai, janji dilunasi akhir bulan",
        dueDate: addBusinessDays(today, 5),
        businessDate: addBusinessDays(today, -9),
        createdBy: staffByOutlet.get(g1) as string,
      },
      {
        outletId: g4,
        type: "SALAH_TF",
        sourceTransactionId: salahTfSource?.id ?? null,
        partyName: "Penerima a.n. R. Saputra",
        amount: 1_000_000,
        paidAmount: 0,
        status: "OPEN",
        note: "Salah rekening tujuan, baru disadari sore hari",
        businessDate: addBusinessDays(today, -4),
        createdBy: staffByOutlet.get(g4) as string,
      },
      {
        outletId: g6,
        type: "DANA_TALANGAN",
        partyName: "Bu Rohmah (pelanggan tetap)",
        amount: 750_000,
        paidAmount: 750_000,
        status: "SETTLED",
        note: "Talangan bayar angsuran, sudah kembali penuh",
        businessDate: addBusinessDays(today, -14),
        createdBy: staffByOutlet.get(g6) as string,
        resolvedBy: staffByOutlet.get(g6) as string,
        resolvedAt: new Date(`${addBusinessDays(today, -11)}T11:20:00+07:00`),
      },
    ])
    .returning({ id: receivables.id, type: receivables.type });
  console.log(`  receivables: ${receivableRows.length} baris`);

  const kasbonId = receivableRows.find((r) => r.type === "KASBON")?.id as string;
  const talanganId = receivableRows.find((r) => r.type === "DANA_TALANGAN")?.id as string;

  await db.insert(receivablePayments).values([
    {
      receivableId: kasbonId,
      amount: 200_000,
      paymentMethod: "CASH",
      note: "Cicilan pertama",
      businessDate: addBusinessDays(today, -5),
      receivedBy: staffByOutlet.get(g1) as string,
    },
    {
      receivableId: talanganId,
      amount: 750_000,
      paymentMethod: "TRANSFER",
      note: "Pelunasan via transfer",
      businessDate: addBusinessDays(today, -11),
      receivedBy: staffByOutlet.get(g6) as string,
    },
  ]);
  console.log("  receivable_payments: 2 baris");

  // --- Audit log ---
  const overriddenSample = insertedTx
    .filter((t) => (txValues[t.index] as NewTransaction).isProfitOverridden)
    .slice(0, 25);
  const auditRows = [
    ...overriddenSample.map((t) => {
      const tx = txValues[t.index] as NewTransaction;
      return {
        actorId: tx.userId,
        action: "TX_PROFIT_OVERRIDE",
        entityType: "transactions",
        entityId: t.id,
        oldValue: { profitAmount: null },
        newValue: { profitAmount: tx.profitAmount },
        ipAddress: "10.0.0.21",
        createdAt: tx.createdAt as Date,
      };
    }),
    ...voidRows.map((v) => ({
      actorId: v.requestedBy,
      action: v.status === "APPROVED" ? "VOID_APPROVED" : "VOID_REQUESTED",
      entityType: "void_requests",
      entityId: null,
      oldValue: { status: "POSTED" },
      newValue: { status: v.status === "APPROVED" ? "VOIDED" : "PENDING_VOID" },
      ipAddress: "10.0.0.22",
      createdAt: v.createdAt,
    })),
    {
      actorId: ownerId,
      action: "RULE_UPDATED",
      entityType: "profit_rules",
      entityId: null,
      oldValue: { rateBps: 200 },
      newValue: { rateBps: 250 },
      ipAddress: "10.0.0.2",
      createdAt: new Date(),
    },
  ];
  await insertChunked("audit_logs", auditRows, (chunk) =>
    db.insert(auditLogs).values(chunk)
  );

  console.log("\nKredensial development (bukan untuk produksi):");
  console.log(`  Owner : OWN-01 / ${ownerPassword}`);
  console.log(`  Pegawai: PEG-G1-01 .. PEG-G6-01 / ${staffPin}`);
  console.log("\nSeed selesai.");
}

main()
  .catch((err) => {
    console.error("Seed gagal:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
