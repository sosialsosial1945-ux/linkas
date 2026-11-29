/**
 * Seed data uji LinKas (`T-002`, diperbarui 29 Nov 2026 mengikuti prototype RapiUI).
 *
 * Isi: 6 gerai, 1 Owner + 6 pegawai, 6 layanan BRILink dengan kelompok provider
 * (bank / e-wallet / biller / operator), tabel tarif `FLAT_TIER` per rentang
 * nominal yang ditentukan Owner (keputusan 29 Nov 2026: pelanggan bayar
 * pokok + tarif, tanpa tambahan otomatis; biaya bank & antar bank Rp0),
 * lalu 30 hari transaksi, pengeluaran, pembatalan, dan Uang Belum Kembali.
 *
 * Perintah:
 *   npm run db:seed              -> kosongkan lalu isi ulang data uji
 *   npm run db:seed -- --clear   -> hanya kosongkan tabel data uji
 *   SEED_DAYS=7 npm run db:seed  -> perpendek rentang hari
 *   SEED_OVERRIDE_RATE=0 npm run db:seed
 *                                -> tanpa simulasi tarif di-override pegawai
 *                                   (semua admin persis mengikuti rumus BR-01)
 *
 * CATATAN: script ini MENGOSONGKAN tabel. Hanya untuk database development.
 * Jalan di `NODE_ENV=production` ditolak kecuali `SEED_FORCE=1`.
 */
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { buildPoolConfig } from "../../src/lib/db";
import * as schema from "../../src/lib/db/schema";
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
  type ProviderGroup,
} from "../../src/lib/db/schema";
import { hashPassword } from "../../src/lib/auth/password";
import { addBusinessDays, toBusinessDate } from "../../src/lib/domain/business-date";
import { PROVIDER_OPTIONS } from "../../src/lib/linkas/format";

// Seed memakai role pemilik database (TRUNCATE & insert massal), bukan role aplikasi.
const seedUrl = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
if (!seedUrl) {
  throw new Error("DATABASE_MIGRATION_URL atau DATABASE_URL belum diatur.");
}
const pool = new Pool(buildPoolConfig(seedUrl));
const db = drizzle(pool, { schema, casing: "snake_case" });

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

const rand = mulberry32(20261129);
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(arr: readonly T[]): T => arr[randInt(0, arr.length - 1)] as T;
const chance = (p: number) => rand() < p;

/** Nominal "bulat" seperti input kasir sungguhan. */
function roundAmount(value: number, unit: number) {
  return Math.max(unit, Math.round(value / unit) * unit);
}

// ---------------------------------------------------------------------------
// Master data
// ---------------------------------------------------------------------------
const OUTLET_SEED = [
  { code: "G1", name: "Gerai 1 · Pasar Baru", address: "Jl. Pasar Baru Selatan No. 18" },
  { code: "G2", name: "Gerai 2 · Terminal Lama", address: "Jl. Raya Terminal No. 4" },
  { code: "G3", name: "Gerai 3 · Perumnas Timur", address: "Ruko Melati Blok B-07" },
  { code: "G4", name: "Gerai 4 · Simpang Empat", address: "Jl. Merdeka Utara No. 82" },
  { code: "G5", name: "Gerai 5 · Kawasan Pabrik", address: "Jl. Industri Barat KM 3" },
  { code: "G6", name: "Gerai 6 · Dekat Kampus", address: "Jl. Pendidikan No. 11A" },
] as const;

const STAFF_NAMES = [
  "Rina Wulandari",
  "Rudi Hartono",
  "Dewi Lestari",
  "Agus Pratama",
  "Nur Hidayah",
  "Bayu Saputra",
] as const;

type ProductSeed = Omit<NewProduct, "id" | "providerGroup"> & {
  code: string;
  providerGroup: ProviderGroup;
};

/** Katalog 6 layanan prototype RapiUI (`src/data/linkasData.ts` LINKAS_PRODUCTS). */
const PRODUCT_SEED: ProductSeed[] = [
  {
    code: "TRANSFER_BANK",
    name: "Transfer Bank",
    shortName: "Transfer Bank",
    category: "PERBANKAN",
    cashFlowDirection: "INFLOW",
    providerGroup: "BANK",
    providerLabel: "Bank Tujuan",
    defaultChannel: "EDC_FISIK",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "sky",
    isFavorite: true,
    sortOrder: 10,
  },
  {
    code: "TARIK_TUNAI",
    name: "Tarik Tunai",
    shortName: "Tarik Tunai",
    category: "PERBANKAN",
    cashFlowDirection: "OUTFLOW",
    providerGroup: "BANK",
    providerLabel: "Bank Kartu / Sumber",
    defaultChannel: "EDC_FISIK",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "emerald",
    isFavorite: true,
    sortOrder: 20,
  },
  {
    code: "TOPUP_EWALLET",
    name: "Top-up E-Wallet",
    shortName: "Top-up E-Wallet",
    category: "EWALLET",
    cashFlowDirection: "INFLOW",
    providerGroup: "EWALLET",
    providerLabel: "Pilih E-Wallet",
    defaultChannel: "BRILINK_MOBILE",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "cyan",
    isFavorite: true,
    sortOrder: 30,
  },
  {
    code: "SETOR_TUNAI",
    name: "Setor Tunai",
    shortName: "Setor Tunai",
    category: "PERBANKAN",
    cashFlowDirection: "INFLOW",
    providerGroup: "BANK",
    providerLabel: "Bank Tujuan Setor",
    defaultChannel: "EDC_FISIK",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "blue",
    isFavorite: true,
    sortOrder: 40,
  },
  {
    code: "BAYAR_TAGIHAN",
    name: "Bayar Tagihan",
    shortName: "Bayar Tagihan",
    category: "TAGIHAN_PPOB",
    cashFlowDirection: "INFLOW",
    providerGroup: "BILLER",
    providerLabel: "Jenis Tagihan",
    defaultChannel: "BRILINK_MOBILE",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "amber",
    isFavorite: true,
    sortOrder: 50,
  },
  {
    code: "PULSA_PAKET",
    name: "Pulsa & Paket Data",
    shortName: "Pulsa / Data",
    category: "PULSA_DATA",
    cashFlowDirection: "INFLOW",
    providerGroup: "OPERATOR",
    providerLabel: "Operator Seluler",
    defaultChannel: "BRILINK_MOBILE",
    defaultCostAmount: 0,
    interbankExtraCost: 0,
    accent: "violet",
    isFavorite: true,
    sortOrder: 60,
  },
];

/**
 * Tabel tarif `FLAT_TIER` per rentang nominal (`BR-01` mode 1).
 * Angka di bawah hanya contoh awal — Owner mengubahnya di Pengaturan.
 * Pelanggan membayar pokok + tarif; laba bersih = tarif (biaya bank Rp0).
 */
type RuleSeed = Omit<NewProfitRule, "id" | "productId"> & { productCode: string };

const FLAT = (productCode: string, min: number, max: number, tarif: number): RuleSeed => ({
  productCode,
  calcMode: "FLAT_TIER",
  minAmount: min,
  maxAmount: max,
  profitAmount: tarif,
  roundingUnit: 1,
});

/** Tangga tarif transaksi perbankan (transfer, tarik, setor). */
const BANK_LADDER = (productCode: string): RuleSeed[] => [
  FLAT(productCode, 1_000, 500_000, 5_000),
  FLAT(productCode, 500_001, 1_000_000, 10_000),
  FLAT(productCode, 1_000_001, 2_000_000, 15_000),
  FLAT(productCode, 2_000_001, 5_000_000, 20_000),
  FLAT(productCode, 5_000_001, 500_000_000, 25_000),
];

const GLOBAL_RULES: RuleSeed[] = [
  ...BANK_LADDER("TRANSFER_BANK"),
  ...BANK_LADDER("TARIK_TUNAI"),
  ...BANK_LADDER("SETOR_TUNAI"),
  FLAT("TOPUP_EWALLET", 1_000, 500_000, 3_000),
  FLAT("TOPUP_EWALLET", 500_001, 500_000_000, 5_000),
  FLAT("BAYAR_TAGIHAN", 1_000, 500_000_000, 4_000),
  FLAT("PULSA_PAKET", 1_000, 500_000_000, 2_500),
];

/** Tarif khusus gerai: menguji fallback outlet -> global di `BR-01`. */
const OUTLET_RULES: Record<string, RuleSeed[]> = {
  G3: [FLAT("TARIK_TUNAI", 1_000, 500_000, 6_000)],
};

// Bobot pemilihan layanan supaya distribusi mirip gerai sungguhan.
const PRODUCT_WEIGHTS: Record<string, number> = {
  TARIK_TUNAI: 30,
  TRANSFER_BANK: 24,
  SETOR_TUNAI: 14,
  TOPUP_EWALLET: 12,
  BAYAR_TAGIHAN: 12,
  PULSA_PAKET: 8,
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
// Kalkulasi tarif versi seed — cermin `backend/src/domain/tariff.rs`
// (implementasi kanonik ada di Rust; invarian BR-02/BR-03 dijaga CHECK DB).
// ---------------------------------------------------------------------------
function isInterbank(product: ProductSeed, provider: string): boolean {
  return product.providerGroup === "BANK" && provider.trim().toUpperCase() !== "BRI";
}

function resolveSeedProfit(rule: RuleSeed, principal: number, interbank: boolean): number {
  if (rule.calcMode === "TIER_STEP") {
    const step = Math.max(1, rule.tierStep ?? 1);
    const extraTiers = Math.floor((Math.max(1, principal) - 1) / step);
    const base = (rule.profitAmount ?? 0) + extraTiers * (rule.tierFee ?? 0);
    const total = base + (interbank ? (rule.interbankProfitAdd ?? 0) : 0);
    const floored = Math.max(total, rule.minProfit ?? 0);
    return rule.maxProfit ? Math.min(floored, rule.maxProfit) : floored;
  }
  if (rule.calcMode === "PERCENTAGE") {
    const raw = Math.ceil((principal * (rule.rateBps ?? 0)) / 10_000);
    const unit = rule.roundingUnit ?? 1_000;
    const rounded = Math.ceil(raw / unit) * unit;
    const floored = Math.max(rounded, rule.minProfit ?? 0);
    return rule.maxProfit ? Math.min(floored, rule.maxProfit) : floored;
  }
  return rule.profitAmount ?? 0;
}

function principalFor(productCode: string): number {
  switch (productCode) {
    case "TARIK_TUNAI":
    case "SETOR_TUNAI":
      return roundAmount(randInt(1, 60) * 100_000, 50_000);
    case "TRANSFER_BANK":
      return roundAmount(randInt(1, 80) * 100_000, 50_000);
    case "TOPUP_EWALLET":
      return pick([50_000, 100_000, 150_000, 200_000, 300_000, 500_000]);
    case "BAYAR_TAGIHAN":
      return roundAmount(randInt(42_000, 650_000), 1_000);
    case "PULSA_PAKET":
      return pick([10_000, 20_000, 25_000, 50_000, 100_000]);
    default:
      return roundAmount(randInt(20_000, 500_000), 10_000);
  }
}

function providerFor(product: ProductSeed): string {
  const options = PROVIDER_OPTIONS[product.providerGroup] ?? [];
  if (options.length === 0) return "";
  if (product.providerGroup === "BANK") {
    // Mayoritas pelanggan BRILink memakai BRI; sisanya bank lain (tarif antar bank).
    return chance(0.6) ? "BRI" : pick(options.filter((o) => o !== "BRI"));
  }
  return pick(options);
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
  // Porsi transaksi yang tarifnya diubah manual pegawai (bahan audit log
  // TX_PROFIT_OVERRIDDEN). Set 0 bila ingin semua angka persis rumus.
  const overrideRate = Math.min(1, Math.max(0, Number(process.env.SEED_OVERRIDE_RATE ?? 0.035)));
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
    .values(OUTLET_SEED.map((o) => ({ code: o.code, name: o.name, address: o.address })))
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
    userRows.filter((u) => u.outletId).map((u) => [u.outletId as string, u.id])
  );
  console.log(`  users: ${userRows.length} baris`);

  // --- Produk ---
  const productRows = await db
    .insert(products)
    .values(PRODUCT_SEED)
    .returning({ id: products.id, code: products.code });
  const productIdByCode = new Map(productRows.map((p) => [p.code, p.id]));
  const productSeedByCode = new Map(PRODUCT_SEED.map((p) => [p.code, p]));
  console.log(`  products: ${productRows.length} baris`);

  // --- Tarif keuntungan ---
  const toRuleRow = (r: RuleSeed, outletId: string | null): NewProfitRule => {
    const { productCode, ...rest } = r;
    return { ...rest, productId: productIdByCode.get(productCode) as string, outletId };
  };
  const ruleRows: NewProfitRule[] = GLOBAL_RULES.map((r) => toRuleRow(r, null));
  for (const [outletCode, rules] of Object.entries(OUTLET_RULES)) {
    for (const r of rules) ruleRows.push(toRuleRow(r, outletByCode.get(outletCode) as string));
  }
  await db.insert(profitRules).values(ruleRows);
  console.log(`  profit_rules: ${ruleRows.length} baris`);

  /** Cari tarif efektif: khusus gerai lebih dulu, lalu global (`BR-01`). */
  function findRule(outletCode: string, productCode: string, principal: number) {
    const match = (r: RuleSeed) =>
      r.productCode === productCode &&
      principal >= (r.minAmount ?? 0) &&
      principal <= r.maxAmount;
    return (OUTLET_RULES[outletCode] ?? []).find(match) ?? GLOBAL_RULES.find(match);
  }

  // --- Transaksi 30 hari ---
  const txValues: NewTransaction[] = [];
  const pendingVoidTargets: number[] = [];
  const voidedTargets: number[] = [];

  for (let d = days - 1; d >= 0; d--) {
    const businessDate = addBusinessDays(today, -d);
    const weekday = new Date(`${businessDate}T12:00:00+07:00`).getUTCDay();
    // Sabtu lebih ramai, Minggu lebih sepi.
    const dayFactor = weekday === 6 ? 1.18 : weekday === 0 ? 0.74 : 1;

    for (const outlet of OUTLET_SEED) {
      const outletFactor = 0.78 + (OUTLET_SEED.indexOf(outlet) % 3) * 0.19;
      const count = Math.max(20, Math.round(randInt(96, 138) * dayFactor * outletFactor));
      const outletId = outletByCode.get(outlet.code) as string;
      const userId = staffByOutlet.get(outletId) as string;

      for (let n = 1; n <= count; n++) {
        const productCode = weightedProductCode();
        const product = productSeedByCode.get(productCode);
        const productId = productIdByCode.get(productCode);
        if (!product || !productId) continue;
        const principal = principalFor(productCode);
        const rule = findRule(outlet.code, productCode, principal);
        if (!rule) continue;

        const provider = providerFor(product);
        const interbank = isInterbank(product, provider);
        let profit = resolveSeedProfit(rule, principal, interbank);
        const overridden = overrideRate > 0 && chance(overrideRate);
        if (overridden) profit = Math.max(0, profit + pick([-1_000, 1_000, 2_000]));
        const cost = (product.defaultCostAmount ?? 0) + (interbank ? (product.interbankExtraCost ?? 0) : 0);
        const createdAt = instantWithin(businessDate);
        const txNumber = `TRX-${outlet.code}-${businessDate.replaceAll("-", "")}-${String(n).padStart(4, "0")}`;

        txValues.push({
          txNumber,
          idempotencyKey: randomUUID(),
          outletId,
          userId,
          productId,
          channel: product.defaultChannel === "EDC_FISIK"
            ? (chance(0.8) ? "EDC_FISIK" : "BRILINK_MOBILE")
            : (chance(0.85) ? "BRILINK_MOBILE" : "EDC_FISIK"),
          paymentMethod: paymentMethodFor(productCode),
          principalAmount: principal,
          profitAmount: profit,
          costAmount: cost,
          totalAmount: principal + profit,
          netProfit: profit - cost,
          isProfitOverridden: overridden,
          provider: provider || null,
          referenceNo: chance(0.4) ? `***${randInt(1000, 9999)}` : null,
          note: chance(0.12) ? "Pelanggan langganan" : null,
          status: "POSTED",
          businessDate,
          createdAt,
          updatedAt: createdAt,
        });

        const index = txValues.length - 1;
        if (d <= 2 && chance(0.004)) pendingVoidTargets.push(index);
        else if (chance(0.0035)) voidedTargets.push(index);
      }
    }
  }

  for (const i of pendingVoidTargets) (txValues[i] as NewTransaction).status = "PENDING_VOID";
  for (const i of voidedTargets) (txValues[i] as NewTransaction).status = "VOIDED";

  const insertedTx: { id: string; index: number }[] = [];
  const CHUNK = 500;
  for (let i = 0; i < txValues.length; i += CHUNK) {
    const chunk = txValues.slice(i, i + CHUNK);
    const rows = await db.insert(transactions).values(chunk).returning({ id: transactions.id });
    rows.forEach((r, j) => insertedTx.push({ id: r.id, index: i + j }));
  }
  console.log(
    `  transactions: ${txValues.length.toLocaleString("id-ID")} baris ` +
      `(${pendingVoidTargets.length} PENDING_VOID, ${voidedTargets.length} VOIDED)`
  );
  const txIdByIndex = new Map(insertedTx.map((t) => [t.index, t.id]));

  // --- Permintaan pembatalan (alasan = daftar di sheet kasir prototype) ---
  const VOID_REASONS = [
    "Salah nominal input",
    "Salah bank / nomor rekening tujuan",
    "Pelanggan batal sebelum proses",
    "Duplikat pencatatan oleh kasir",
  ];
  const voidRows = [
    ...pendingVoidTargets.map((i) => {
      const tx = txValues[i] as NewTransaction;
      return {
        transactionId: txIdByIndex.get(i) as string,
        outletId: tx.outletId,
        requestedBy: tx.userId,
        reason: pick(VOID_REASONS),
        status: "PENDING" as const,
        createdAt: new Date((tx.createdAt as Date).getTime() + 15 * 60_000),
      };
    }),
    ...voidedTargets.map((i) => {
      const tx = txValues[i] as NewTransaction;
      const requestedAt = new Date((tx.createdAt as Date).getTime() + 20 * 60_000);
      return {
        transactionId: txIdByIndex.get(i) as string,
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
    await insertChunked("void_requests", voidRows, (chunk) => db.insert(voidRequests).values(chunk));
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
    ["Sewa server dan domain LinKas", 185_000],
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
  await insertChunked("expenses", expenseValues, (chunk) => db.insert(expenses).values(chunk));

  // --- Uang Belum Kembali (`BR-17`) ---
  const g1 = outletByCode.get("G1") as string;
  const g4 = outletByCode.get("G4") as string;
  const g6 = outletByCode.get("G6") as string;
  const transferId = productIdByCode.get("TRANSFER_BANK");
  const salahTfSource = insertedTx.find(
    (t) => (txValues[t.index] as NewTransaction).productId === transferId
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
        action: "TX_PROFIT_OVERRIDDEN",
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
      action: "PROFIT_RULE_UPDATED",
      entityType: "profit_rules",
      entityId: null,
      oldValue: { tierFee: 2_500 },
      newValue: { tierFee: 3_000 },
      ipAddress: "10.0.0.2",
      createdAt: new Date(),
    },
  ];
  await insertChunked("audit_logs", auditRows, (chunk) => db.insert(auditLogs).values(chunk));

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
    await pool.end();
  });
