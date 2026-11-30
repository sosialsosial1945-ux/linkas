/**
 * Schema PostgreSQL LinkKas (docs/05 bagian 5.3 — 12 tabel).
 *
 * Aturan keras yang dikunci di level database:
 * - Uang selalu `bigint` integer Rupiah (AGENTS.md #1, `BR-04`).
 * - Semua waktu `timestamptz` UTC + kolom turunan `business_date` WIB (`BR-06`).
 * - Tidak ada kolom/flag hard delete untuk transactions, void_requests,
 *   expenses, audit_logs; pembatalan lewat `status` (`BR-07`).
 * - Invarian uang per transaksi dikunci CHECK: `total_amount` (`BR-02`) dan
 *   `net_profit` (`BR-03`) tidak bisa menyimpang walau lewat SQL manual.
 */
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/** Uang: integer Rupiah, tidak pernah float/desimal (`BR-04`). */
const money = (name: string) => bigint(name, { mode: "number" });

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow();

// Nilai enum dipakai juga oleh Zod di src/lib/validation agar DB dan API
// tidak pernah berbeda daftar nilainya.
export const USER_ROLES = ["OWNER", "STAFF"] as const;
export const PRODUCT_CATEGORIES = [
  "PERBANKAN",
  "EWALLET",
  "EMONEY",
  "TAGIHAN_PPOB",
  "ANGSURAN",
  "PULSA_DATA",
  "VOUCHER_ACC",
  "LAINNYA",
] as const;
export const CASH_FLOW_DIRECTIONS = ["INFLOW", "OUTFLOW"] as const;
export const CALC_MODES = [
  "FLAT_TIER",
  "PERCENTAGE",
  "SELL_MINUS_COST",
  // Keputusan Owner 29 Nov 2026 (ikut prototype RapiUI): admin dasar +
  // biaya per kelipatan nominal + tambahan antar bank.
  "TIER_STEP",
] as const;
/** Kelompok pilihan bank / e-wallet / biller / operator pada form kasir. */
export const PROVIDER_GROUPS = [
  "BANK",
  "EWALLET",
  "BILLER",
  "OPERATOR",
  "NONE",
] as const;
export const ROUNDING_UNITS = [1, 500, 1000] as const;
export const TX_CHANNELS = ["EDC_FISIK", "BRILINK_MOBILE", "LAINNYA"] as const;
export const PAYMENT_METHODS = [
  "CASH",
  "TRANSFER",
  "QRIS",
  "DEBIT_EDC",
] as const;
export const TX_STATUSES = ["POSTED", "PENDING_VOID", "VOIDED"] as const;
export const VOID_REQUEST_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
] as const;
export const EXPENSE_CATEGORIES = [
  "KERTAS_STRUK",
  "LISTRIK_AIR",
  "INTERNET",
  "GAJI",
  "SEWA",
  "KONSUMSI",
  "TRANSPORT",
  "LAINNYA",
] as const;
export const EXPENSE_STATUSES = ["ACTIVE", "VOIDED"] as const;
export const RECEIVABLE_TYPES = [
  "KASBON",
  "SALAH_TF",
  "DANA_TALANGAN",
] as const;
export const RECEIVABLE_STATUSES = [
  "OPEN",
  "PARTIAL",
  "SETTLED",
  "WRITTEN_OFF",
] as const;
export const RECEIVABLE_PAYMENT_METHODS = ["CASH", "TRANSFER", "QRIS"] as const;

/** Helper daftar nilai untuk CHECK constraint. */
const inList = (column: string, values: readonly (string | number)[]) =>
  sql.raw(
    `${column} IN (${values
      .map((v) => (typeof v === "number" ? `${v}` : `'${v}'`))
      .join(", ")})`
  );

// ---------------------------------------------------------------------------
// 1. outlets
// ---------------------------------------------------------------------------
export const outlets = pgTable(
  "outlets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 16 }).notNull().unique(),
    name: varchar("name", { length: 100 }).notNull(),
    address: text("address"),
    timezone: varchar("timezone", { length: 40 })
      .notNull()
      .default("Asia/Jakarta"),
    isActive: boolean("is_active").notNull().default(true),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [index("outlets_is_active_idx").on(t.isActive)]
);

// ---------------------------------------------------------------------------
// 2. users
// ---------------------------------------------------------------------------
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userCode: varchar("user_code", { length: 20 }).notNull().unique(),
    name: varchar("name", { length: 100 }).notNull(),
    role: varchar("role", { length: 20 }).notNull(),
    outletId: uuid("outlet_id").references(() => outlets.id),
    passwordHash: text("password_hash").notNull(),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("users_user_code_idx").on(t.userCode),
    index("users_outlet_id_idx").on(t.outletId),
    index("users_is_active_idx").on(t.isActive),
    check("users_role_check", inList("role", USER_ROLES)),
    // STAFF wajib terikat satu gerai, OWNER tidak terikat gerai (docs/02 2.3).
    check(
      "users_outlet_scope_check",
      sql`(role = 'STAFF' AND outlet_id IS NOT NULL) OR (role = 'OWNER' AND outlet_id IS NULL)`
    ),
    check("users_failed_login_count_check", sql`failed_login_count >= 0`),
    // Kode login disimpan uppercase (`BR-15`).
    check("users_user_code_upper_check", sql`user_code = upper(user_code)`),
  ]
);

// ---------------------------------------------------------------------------
// 3. user_sessions
// ---------------------------------------------------------------------------
export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    index("user_sessions_user_id_idx").on(t.userId),
    index("user_sessions_expires_at_idx").on(t.expiresAt),
    index("user_sessions_revoked_at_idx").on(t.revokedAt),
  ]
);

// ---------------------------------------------------------------------------
// 4. products
// ---------------------------------------------------------------------------
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 30 }).notNull().unique(),
    name: varchar("name", { length: 80 }).notNull(),
    /** Label pendek untuk tombol kasir (`Pulsa / Data`). */
    shortName: varchar("short_name", { length: 40 }),
    category: varchar("category", { length: 30 }).notNull(),
    /** Arah uang fisik laci saat transaksi (`BR-18`). */
    cashFlowDirection: varchar("cash_flow_direction", { length: 16 })
      .notNull()
      .default("INFLOW"),
    /** Kelompok provider yang dipilih kasir (bank tujuan, e-wallet, dst). */
    providerGroup: varchar("provider_group", { length: 20 })
      .notNull()
      .default("NONE"),
    /** Teks label pemilih provider di form (`Bank Tujuan`). */
    providerLabel: varchar("provider_label", { length: 60 }),
    /** Kanal bawaan saat produk dipilih di form kasir. */
    defaultChannel: varchar("default_channel", { length: 20 })
      .notNull()
      .default("EDC_FISIK"),
    defaultCostAmount: money("default_cost_amount").notNull().default(0),
    /** Tambahan biaya bank bila provider bukan BRI (antar bank). */
    interbankExtraCost: money("interbank_extra_cost").notNull().default(0),
    /** Warna aksen kartu produk di UI. */
    accent: varchar("accent", { length: 20 }),
    isFavorite: boolean("is_favorite").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("products_category_idx").on(t.category),
    index("products_is_favorite_idx").on(t.isFavorite),
    index("products_is_active_idx").on(t.isActive),
    check("products_category_check", inList("category", PRODUCT_CATEGORIES)),
    check(
      "products_cash_flow_direction_check",
      inList("cash_flow_direction", CASH_FLOW_DIRECTIONS)
    ),
    check(
      "products_default_cost_amount_check",
      sql`default_cost_amount >= 0`
    ),
    check(
      "products_provider_group_check",
      inList("provider_group", PROVIDER_GROUPS)
    ),
    check(
      "products_default_channel_check",
      inList("default_channel", TX_CHANNELS)
    ),
    check(
      "products_interbank_extra_cost_check",
      sql`interbank_extra_cost >= 0`
    ),
  ]
);

// ---------------------------------------------------------------------------
// 5. profit_rules
// ---------------------------------------------------------------------------
export const profitRules = pgTable(
  "profit_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `null` = tarif global semua gerai. */
    outletId: uuid("outlet_id").references(() => outlets.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    calcMode: varchar("calc_mode", { length: 20 })
      .notNull()
      .default("FLAT_TIER"),
    minAmount: money("min_amount").notNull().default(0),
    maxAmount: money("max_amount").notNull(),
    profitAmount: money("profit_amount").notNull().default(0),
    /** Persentase dalam basis points, tanpa float (`BR-01`). */
    rateBps: integer("rate_bps").notNull().default(0),
    minProfit: money("min_profit").notNull().default(0),
    maxProfit: money("max_profit"),
    roundingUnit: integer("rounding_unit").notNull().default(1000),
    /** `TIER_STEP`: kelipatan nominal yang menambah biaya (`Rp1.000.000`). */
    tierStep: money("tier_step").notNull().default(0),
    /** `TIER_STEP`: tambahan admin per kelipatan `tier_step`. */
    tierFee: money("tier_fee").notNull().default(0),
    /** `TIER_STEP`: tambahan admin bila provider bukan BRI. */
    interbankProfitAdd: money("interbank_profit_add").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("profit_rules_outlet_id_idx").on(t.outletId),
    index("profit_rules_product_id_idx").on(t.productId),
    index("profit_rules_lookup_idx").on(
      t.productId,
      t.outletId,
      t.isActive
    ),
    check("profit_rules_calc_mode_check", inList("calc_mode", CALC_MODES)),
    check("profit_rules_min_amount_check", sql`min_amount >= 0`),
    check("profit_rules_max_amount_check", sql`max_amount >= min_amount`),
    check("profit_rules_profit_amount_check", sql`profit_amount >= 0`),
    check("profit_rules_rate_bps_check", sql`rate_bps >= 0 AND rate_bps <= 2500`),
    check("profit_rules_min_profit_check", sql`min_profit >= 0`),
    check(
      "profit_rules_max_profit_check",
      sql`max_profit IS NULL OR max_profit >= min_profit`
    ),
    check(
      "profit_rules_rounding_unit_check",
      inList("rounding_unit", ROUNDING_UNITS)
    ),
    // Mode PERCENTAGE wajib punya rate_bps (docs/02 2.3 validasi antar-field).
    check(
      "profit_rules_percentage_requires_rate_check",
      sql`calc_mode <> 'PERCENTAGE' OR rate_bps >= 1`
    ),
    check("profit_rules_tier_step_check", sql`tier_step >= 0`),
    check("profit_rules_tier_fee_check", sql`tier_fee >= 0`),
    check(
      "profit_rules_interbank_profit_add_check",
      sql`interbank_profit_add >= 0`
    ),
    // Mode TIER_STEP wajib punya kelipatan nominal yang valid.
    check(
      "profit_rules_tier_step_requires_step_check",
      sql`calc_mode <> 'TIER_STEP' OR tier_step >= 1`
    ),
  ]
);

// ---------------------------------------------------------------------------
// 6. transactions
// ---------------------------------------------------------------------------
export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    txNumber: varchar("tx_number", { length: 30 }).notNull().unique(),
    /** Anti-duplikat double submit (`BR-13`). */
    idempotencyKey: varchar("idempotency_key", { length: 64 })
      .notNull()
      .unique(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    channel: varchar("channel", { length: 20 }).notNull(),
    paymentMethod: varchar("payment_method", { length: 20 }).notNull(),
    principalAmount: money("principal_amount").notNull(),
    profitAmount: money("profit_amount").notNull(),
    costAmount: money("cost_amount").notNull().default(0),
    totalAmount: money("total_amount").notNull(),
    netProfit: money("net_profit").notNull(),
    isProfitOverridden: boolean("is_profit_overridden")
      .notNull()
      .default(false),
    /** Bank / e-wallet / biller / operator yang dipilih kasir (`BCA`, `DANA`). */
    provider: varchar("provider", { length: 40 }),
    /** Maks 4 digit akhir rekening/kartu — bukan nomor penuh (UU PDP). */
    referenceNo: varchar("reference_no", { length: 40 }),
    note: varchar("note", { length: 200 }),
    status: varchar("status", { length: 20 }).notNull().default("POSTED"),
    /** Tanggal WIB hasil cut-off `BR-06`. */
    businessDate: date("business_date", { mode: "string" }).notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("transactions_outlet_date_status_idx").on(
      t.outletId,
      t.businessDate,
      t.status
    ),
    index("transactions_date_status_idx").on(t.businessDate, t.status),
    index("transactions_user_id_idx").on(t.userId),
    index("transactions_product_id_idx").on(t.productId),
    index("transactions_status_idx").on(t.status),
    index("transactions_created_at_idx").on(t.createdAt),
    check("transactions_channel_check", inList("channel", TX_CHANNELS)),
    check(
      "transactions_payment_method_check",
      inList("payment_method", PAYMENT_METHODS)
    ),
    check("transactions_status_check", inList("status", TX_STATUSES)),
    check(
      "transactions_principal_amount_check",
      sql`principal_amount >= 1000 AND principal_amount <= 500000000`
    ),
    check(
      "transactions_profit_amount_check",
      sql`profit_amount >= 0 AND profit_amount <= 50000000`
    ),
    check(
      "transactions_cost_amount_check",
      sql`cost_amount >= 0 AND cost_amount <= 50000000`
    ),
    // `BR-02` dan `BR-03` dikunci di database, bukan cuma di kode.
    check(
      "transactions_total_amount_check",
      sql`total_amount = principal_amount + profit_amount`
    ),
    check(
      "transactions_net_profit_check",
      sql`net_profit = profit_amount - cost_amount`
    ),
  ]
);

// ---------------------------------------------------------------------------
// 7. void_requests (arsip permanen pembatalan — anti-hapus)
// ---------------------------------------------------------------------------
export const voidRequests = pgTable(
  "void_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id),
    /** Denormalisasi untuk filter cepat Owner. */
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id),
    reason: varchar("reason", { length: 300 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    ownerNote: varchar("owner_note", { length: 300 }),
    createdAt,
  },
  (t) => [
    index("void_requests_transaction_id_idx").on(t.transactionId),
    index("void_requests_outlet_id_idx").on(t.outletId),
    index("void_requests_status_idx").on(t.status),
    check(
      "void_requests_status_check",
      inList("status", VOID_REQUEST_STATUSES)
    ),
    check(
      "void_requests_reason_check",
      sql`length(btrim(reason)) >= 5`
    ),
    // Keputusan Owner wajib lengkap: siapa dan kapan.
    check(
      "void_requests_review_pair_check",
      sql`(status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status <> 'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)`
    ),
    // Satu transaksi tidak boleh punya 2 pengajuan PENDING sekaligus (docs/02 2.2).
    uniqueIndex("void_requests_one_pending_per_tx_idx")
      .on(t.transactionId)
      .where(sql`status = 'PENDING'`),
  ]
);

// ---------------------------------------------------------------------------
// 8. expenses
// ---------------------------------------------------------------------------
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `null` = Pengeluaran Pusat, hanya Owner (`BR-11`). */
    outletId: uuid("outlet_id").references(() => outlets.id),
    category: varchar("category", { length: 40 }).notNull(),
    amount: money("amount").notNull(),
    note: varchar("note", { length: 200 }).notNull(),
    /** Object key di private storage, bukan URL publik. */
    receiptKey: text("receipt_key"),
    status: varchar("status", { length: 20 }).notNull().default("ACTIVE"),
    voidReason: varchar("void_reason", { length: 300 }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt,
  },
  (t) => [
    index("expenses_outlet_id_idx").on(t.outletId),
    index("expenses_category_idx").on(t.category),
    index("expenses_business_date_idx").on(t.businessDate),
    index("expenses_status_idx").on(t.status),
    check("expenses_category_check", inList("category", EXPENSE_CATEGORIES)),
    check("expenses_status_check", inList("status", EXPENSE_STATUSES)),
    check(
      "expenses_amount_check",
      sql`amount >= 500 AND amount <= 500000000`
    ),
    check(
      "expenses_void_pair_check",
      sql`(status = 'ACTIVE' AND voided_by IS NULL AND voided_at IS NULL) OR (status = 'VOIDED' AND voided_by IS NOT NULL AND voided_at IS NOT NULL AND length(btrim(coalesce(void_reason, ''))) >= 5)`
    ),
  ]
);

// ---------------------------------------------------------------------------
// 9. audit_logs (append-only)
// ---------------------------------------------------------------------------
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id),
    action: varchar("action", { length: 50 }).notNull(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: uuid("entity_id"),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    /** IPv4/IPv6; tidak pernah berisi PIN/password/secret (UU PDP). */
    ipAddress: varchar("ip_address", { length: 45 }),
    createdAt,
  },
  (t) => [
    index("audit_logs_actor_id_idx").on(t.actorId),
    index("audit_logs_action_idx").on(t.action),
    index("audit_logs_entity_id_idx").on(t.entityId),
    index("audit_logs_created_at_idx").on(t.createdAt),
  ]
);

// ---------------------------------------------------------------------------
// 10. ai_insights_cache
// ---------------------------------------------------------------------------
export const aiInsightsCache = pgTable("ai_insights_cache", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Contoh: `ALL:2026-11-28` atau `G1:2026-11-28`. */
  scopeKey: varchar("scope_key", { length: 60 }).notNull().unique(),
  /** Angka deterministik hasil SQL — AI tidak pernah menghitung uang. */
  metricsJson: jsonb("metrics_json").notNull(),
  narrativeJson: jsonb("narrative_json"),
  generatedAt: timestamp("generated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// 11. receivables (`BR-17`)
// ---------------------------------------------------------------------------
export const receivables = pgTable(
  "receivables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    /** Terisi jika berasal dari transaksi yang baru disadari salah TF. */
    sourceTransactionId: uuid("source_transaction_id").references(
      () => transactions.id
    ),
    type: varchar("type", { length: 20 }).notNull(),
    /** Nama pihak saja — tanpa NIK atau nomor rekening penuh (UU PDP). */
    partyName: varchar("party_name", { length: 100 }).notNull(),
    amount: money("amount").notNull(),
    paidAmount: money("paid_amount").notNull().default(0),
    status: varchar("status", { length: 20 }).notNull().default("OPEN"),
    note: varchar("note", { length: 300 }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** Pengeluaran kerugian yang dibuat otomatis saat `WRITTEN_OFF`. */
    writeOffExpenseId: uuid("write_off_expense_id").references(
      () => expenses.id
    ),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("receivables_outlet_status_idx").on(t.outletId, t.status),
    index("receivables_source_transaction_id_idx").on(t.sourceTransactionId),
    index("receivables_type_idx").on(t.type),
    index("receivables_status_idx").on(t.status),
    index("receivables_business_date_idx").on(t.businessDate),
    check("receivables_type_check", inList("type", RECEIVABLE_TYPES)),
    check("receivables_status_check", inList("status", RECEIVABLE_STATUSES)),
    check("receivables_amount_check", sql`amount >= 1000`),
    check(
      "receivables_paid_amount_check",
      sql`paid_amount >= 0 AND paid_amount <= amount`
    ),
    check(
      "receivables_settled_pair_check",
      sql`(status IN ('OPEN', 'PARTIAL') AND resolved_by IS NULL AND resolved_at IS NULL) OR (status IN ('SETTLED', 'WRITTEN_OFF') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)`
    ),
  ]
);

// ---------------------------------------------------------------------------
// 12. receivable_payments
// ---------------------------------------------------------------------------
export const receivablePayments = pgTable(
  "receivable_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receivableId: uuid("receivable_id")
      .notNull()
      .references(() => receivables.id),
    amount: money("amount").notNull(),
    paymentMethod: varchar("payment_method", { length: 20 }).notNull(),
    note: varchar("note", { length: 200 }),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    receivedBy: uuid("received_by")
      .notNull()
      .references(() => users.id),
    createdAt,
  },
  (t) => [
    index("receivable_payments_receivable_id_idx").on(t.receivableId),
    index("receivable_payments_business_date_idx").on(t.businessDate),
    check("receivable_payments_amount_check", sql`amount >= 1000`),
    check(
      "receivable_payments_payment_method_check",
      inList("payment_method", RECEIVABLE_PAYMENT_METHODS)
    ),
  ]
);

// ---------------------------------------------------------------------------
// Relations (dipakai Drizzle relational query: db.query.*)
// ---------------------------------------------------------------------------
export const outletsRelations = relations(outlets, ({ many }) => ({
  users: many(users),
  transactions: many(transactions),
  expenses: many(expenses),
  profitRules: many(profitRules),
  receivables: many(receivables),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  outlet: one(outlets, {
    fields: [users.outletId],
    references: [outlets.id],
  }),
  sessions: many(userSessions),
  transactions: many(transactions),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const productsRelations = relations(products, ({ many }) => ({
  profitRules: many(profitRules),
  transactions: many(transactions),
}));

export const profitRulesRelations = relations(profitRules, ({ one }) => ({
  outlet: one(outlets, {
    fields: [profitRules.outletId],
    references: [outlets.id],
  }),
  product: one(products, {
    fields: [profitRules.productId],
    references: [products.id],
  }),
}));

export const transactionsRelations = relations(
  transactions,
  ({ one, many }) => ({
    outlet: one(outlets, {
      fields: [transactions.outletId],
      references: [outlets.id],
    }),
    user: one(users, {
      fields: [transactions.userId],
      references: [users.id],
    }),
    product: one(products, {
      fields: [transactions.productId],
      references: [products.id],
    }),
    voidRequests: many(voidRequests),
  })
);

export const voidRequestsRelations = relations(voidRequests, ({ one }) => ({
  transaction: one(transactions, {
    fields: [voidRequests.transactionId],
    references: [transactions.id],
  }),
  outlet: one(outlets, {
    fields: [voidRequests.outletId],
    references: [outlets.id],
  }),
  requester: one(users, {
    fields: [voidRequests.requestedBy],
    references: [users.id],
    relationName: "voidRequestRequester",
  }),
  reviewer: one(users, {
    fields: [voidRequests.reviewedBy],
    references: [users.id],
    relationName: "voidRequestReviewer",
  }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  outlet: one(outlets, {
    fields: [expenses.outletId],
    references: [outlets.id],
  }),
  creator: one(users, {
    fields: [expenses.createdBy],
    references: [users.id],
  }),
}));

export const receivablesRelations = relations(
  receivables,
  ({ one, many }) => ({
    outlet: one(outlets, {
      fields: [receivables.outletId],
      references: [outlets.id],
    }),
    sourceTransaction: one(transactions, {
      fields: [receivables.sourceTransactionId],
      references: [transactions.id],
    }),
    payments: many(receivablePayments),
  })
);

export const receivablePaymentsRelations = relations(
  receivablePayments,
  ({ one }) => ({
    receivable: one(receivables, {
      fields: [receivablePayments.receivableId],
      references: [receivables.id],
    }),
  })
);

// ---------------------------------------------------------------------------
// Tipe turunan
// ---------------------------------------------------------------------------
export type Outlet = typeof outlets.$inferSelect;
export type NewOutlet = typeof outlets.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserSession = typeof userSessions.$inferSelect;
export type NewUserSession = typeof userSessions.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProfitRule = typeof profitRules.$inferSelect;
export type NewProfitRule = typeof profitRules.$inferInsert;
export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
export type VoidRequest = typeof voidRequests.$inferSelect;
export type NewVoidRequest = typeof voidRequests.$inferInsert;
export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
export type AiInsightCache = typeof aiInsightsCache.$inferSelect;
export type NewAiInsightCache = typeof aiInsightsCache.$inferInsert;
export type Receivable = typeof receivables.$inferSelect;
export type NewReceivable = typeof receivables.$inferInsert;
export type ReceivablePayment = typeof receivablePayments.$inferSelect;
export type NewReceivablePayment = typeof receivablePayments.$inferInsert;

export type UserRole = (typeof USER_ROLES)[number];
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export type CashFlowDirection = (typeof CASH_FLOW_DIRECTIONS)[number];
export type CalcMode = (typeof CALC_MODES)[number];
export type ProviderGroup = (typeof PROVIDER_GROUPS)[number];
export type TxChannel = (typeof TX_CHANNELS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type TxStatus = (typeof TX_STATUSES)[number];
export type VoidRequestStatus = (typeof VOID_REQUEST_STATUSES)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export type ReceivableType = (typeof RECEIVABLE_TYPES)[number];
export type ReceivableStatus = (typeof RECEIVABLE_STATUSES)[number];
export type ReceivablePaymentMethod =
  (typeof RECEIVABLE_PAYMENT_METHODS)[number];

// ---------------------------------------------------------------------------
// 13. Progres & Strategi (AI) — cache, umpan balik, dan log panggilan.
// Owner & Kasir sengaja memakai tabel cache TERPISAH (fakta, prompt, cache tidak
// boleh saling dipakai). Angka di `facts_json` selalu hasil SQL; AI hanya narasi.
// ---------------------------------------------------------------------------
export const ownerOutletInsights = pgTable(
  "owner_outlet_insights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    /** `hari` | `minggu` | `bulan` */
    period: varchar("period", { length: 10 }).notNull(),
    /** Tanggal bisnis (WIB) saat insight dibuat; 1 baris per gerai × periode × hari. */
    businessDate: date("business_date").notNull(),
    factsJson: jsonb("facts_json").notNull(),
    insightJson: jsonb("insight_json").notNull(),
    /** `AI` | `FACTS_ONLY` | `INSUFFICIENT` */
    source: varchar("source", { length: 20 }).notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("owner_outlet_insights_scope_uq").on(
      t.outletId,
      t.period,
      t.businessDate
    ),
  ]
);

export const kasirOutletInsights = pgTable(
  "kasir_outlet_insights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    businessDate: date("business_date").notNull(),
    factsJson: jsonb("facts_json").notNull(),
    insightJson: jsonb("insight_json").notNull(),
    source: varchar("source", { length: 20 }).notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("kasir_outlet_insights_scope_uq").on(
      t.outletId,
      t.businessDate
    ),
  ]
);

export const insightFeedback = pgTable(
  "insight_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    period: varchar("period", { length: 10 }).notNull(),
    businessDate: date("business_date").notNull(),
    /** `PROGRES` | `STRATEGI` */
    block: varchar("block", { length: 12 }).notNull(),
    /** `UP` | `DOWN` */
    vote: varchar("vote", { length: 4 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("insight_feedback_outlet_idx").on(t.outletId, t.businessDate)]
);

export const insightCallLogs = pgTable(
  "insight_call_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `OWNER` | `KASIR` */
    role: varchar("role", { length: 10 }).notNull(),
    outletId: uuid("outlet_id")
      .notNull()
      .references(() => outlets.id),
    period: varchar("period", { length: 10 }).notNull(),
    businessDate: date("business_date").notNull(),
    attempt: integer("attempt").notNull(),
    promptTokens: integer("prompt_tokens"),
    outputTokens: integer("output_tokens"),
    durationMs: integer("duration_ms").notNull(),
    /** `PASSED` | `REJECTED` | `ERROR` | `SKIPPED` */
    outcome: varchar("outcome", { length: 12 }).notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("insight_call_logs_created_idx").on(t.createdAt)]
);
