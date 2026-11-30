export type UserRole = "OWNER" | "STAFF";
export type TxStatus = "POSTED" | "PENDING_VOID" | "VOIDED";
export type VoidRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type TxChannel = "EDC_FISIK" | "BRILINK_MOBILE" | "LAINNYA";
export type PaymentMethod = "CASH" | "TRANSFER" | "QRIS" | "DEBIT_EDC";
export type CalcMode = "FLAT_TIER" | "PERCENTAGE" | "SELL_MINUS_COST" | "TIER_STEP";
/** Kelompok pilihan bank / e-wallet / biller / operator di form kasir. */
export type ProviderGroup = "BANK" | "EWALLET" | "BILLER" | "OPERATOR" | "NONE";
export type CashFlowDirection = "INFLOW" | "OUTFLOW";
export type ReceivableType = "KASBON" | "SALAH_TF" | "DANA_TALANGAN";
export type ReceivableStatus = "OPEN" | "PARTIAL" | "SETTLED" | "WRITTEN_OFF";

export interface AuthUser {
  id: string;
  userCode: string;
  name: string;
  role: UserRole;
  outletId: string | null;
  outletName: string | null;
}

export interface LoginResponseData {
  user: AuthUser;
  redirectTo: "/owner/dashboard" | "/kasir";
}

export interface OutletDto {
  id: string;
  code: string;
  name: string;
  address: string | null;
  timezone: string;
  isActive: boolean;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductDto {
  id: string;
  code: string;
  name: string;
  shortName: string | null;
  category: string;
  cashFlowDirection: CashFlowDirection;
  providerGroup: ProviderGroup;
  providerLabel: string | null;
  defaultChannel: TxChannel;
  defaultCostAmount: number;
  /** Tambahan biaya bank bila provider bukan BRI (antar bank). */
  interbankExtraCost: number;
  accent: string | null;
  isFavorite: boolean;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfitRuleDto {
  id: string;
  outletId: string | null;
  productId: string;
  calcMode: CalcMode;
  minAmount: number;
  maxAmount: number;
  profitAmount: number;
  rateBps: number;
  minProfit: number;
  maxProfit: number | null;
  roundingUnit: number;
  tierStep: number;
  tierFee: number;
  interbankProfitAdd: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfitQuoteDto {
  productId: string;
  principalAmount: number;
  matchedRuleId: string | null;
  calcMode: CalcMode | null;
  profitAmount: number;
  defaultCostAmount: number;
  totalAmount: number;
  netProfit: number;
  cashFlowDirection: CashFlowDirection;
  /** Biaya bank efektif (sudah termasuk tambahan antar bank bila ada). */
  costAmount: number;
  isInterbank: boolean;
  /** Tambahan antar bank yang benar-benar diterapkan (admin + biaya bank); 0 bila tarif tidak membedakan bank. */
  interbankSurcharge: number;
  provider: string | null;
}

export interface DailyCashAndProfitSummary {
  postedCount: number;
  grossProfit: number;
  totalExpenses: number;
  netBusinessProfit: number;
  totalTurnover: number;
  pendingVoidCount: number;
  pendingVoidHeldAmount: number;
  voidedCount: number;
  physicalCashIn: number;
  physicalCashOut: number;
  physicalCashNetDelta: number;
  nonCashTransfer: number;
  nonCashQris: number;
  nonCashDebitEdc: number;
  turnoverCash: number;
  turnoverTransfer: number;
  turnoverQris: number;
  turnoverDebitEdc: number;
}

export interface LastTxTemplateDto {
  productId: string;
  productName: string;
  channel: TxChannel;
  paymentMethod: PaymentMethod;
  provider: string | null;
  principalAmount: number;
}

export interface KasirTodaySummaryResponse {
  outletId: string;
  outletName: string;
  businessDate: string;
  ledger: DailyCashAndProfitSummary;
  openReceivableCount: number;
  openReceivableRemaining: number;
  lastPostedTxTemplate: LastTxTemplateDto | null;
}

export interface TransactionDto {
  id: string;
  txNumber: string;
  outletId: string;
  outletName: string;
  userId: string;
  userCode: string;
  userName: string;
  productId: string;
  productCode: string;
  productName: string;
  productCategory: string;
  cashFlowDirection: CashFlowDirection;
  channel: TxChannel;
  paymentMethod: PaymentMethod;
  principalAmount: number;
  profitAmount: number;
  costAmount: number;
  totalAmount: number;
  netProfit: number;
  isProfitOverridden: boolean;
  /** Bank / e-wallet / biller / operator pilihan kasir. */
  provider: string | null;
  referenceNo: string | null;
  note: string | null;
  status: TxStatus;
  businessDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionListSummary {
  count: number;
  totalPrincipal: number;
  totalProfit: number;
  totalAmount: number;
  totalCash: number;
  pendingVoidCount: number;
  pendingVoidAmount: number;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

export interface ListTransactionsResponse {
  data: TransactionDto[];
  summary: TransactionListSummary;
  meta: PageMeta;
}

export interface ExpenseDto {
  id: string;
  outletId: string | null;
  outletName: string | null;
  category: string;
  amount: number;
  note: string;
  receiptKey: string | null;
  status: "ACTIVE" | "VOIDED";
  voidReason: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  businessDate: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface ListExpensesResponse {
  data: ExpenseDto[];
  totalActiveAmount: number;
}

export interface ReceivableDto {
  id: string;
  outletId: string;
  outletName: string;
  sourceTransactionId: string | null;
  sourceTxNumber: string | null;
  type: ReceivableType;
  partyName: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  status: ReceivableStatus;
  note: string;
  dueDate: string | null;
  businessDate: string;
  createdBy: string;
  createdByName: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  writeOffExpenseId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListReceivablesResponse {
  data: ReceivableDto[];
  summary: {
    openCount: number;
    partialCount: number;
    totalOutstanding: number;
  };
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  copyId?: string;
}

export interface VoidRequestDetailDto {
  id: string;
  transactionId: string;
  txNumber: string;
  outletId: string;
  outletName: string;
  productName: string;
  provider: string | null;
  channel: TxChannel;
  paymentMethod: PaymentMethod;
  principalAmount: number;
  profitAmount: number;
  totalAmount: number;
  netProfit: number;
  txStatus: TxStatus;
  businessDate: string;
  requestedBy: string;
  requestedByCode: string;
  requestedByName: string;
  reason: string;
  status: VoidRequestStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  ownerNote: string | null;
  createdAt: string;
}

export interface ListVoidRequestsResponse {
  data: VoidRequestDetailDto[];
  counts: {
    pendingCount: number;
    voidedCount: number;
  };
  meta: PageMeta;
}

export interface DashboardKpi {
  netBusinessProfit: number;
  grossProfit: number;
  totalTurnover: number;
  totalCash: number;
  totalNonCash: number;
  totalExpense: number;
  outletExpense: number;
  centralExpense: number;
  activeTxCount: number;
  pendingVoidCount: number;
  pendingVoidAmount: number;
  voidedCount: number;
  physicalCashIn: number;
  physicalCashOut: number;
  physicalCashNetDelta: number;
  openReceivableCount: number;
  openReceivableAmount: number;
}

export interface OutletReportRow {
  outletId: string;
  code: string;
  name: string;
  txCount: number;
  totalCash: number;
  totalNonCash: number;
  totalTurnover: number;
  grossProfit: number;
  expense: number;
  netProfit: number;
  pendingVoidCount: number;
  voidedCount: number;
  openReceivableAmount: number;
}

export interface PaymentMethodReportRow {
  method: PaymentMethod;
  count: number;
  totalAmount: number;
}

export interface ProductReportRow {
  productId: string;
  code: string;
  name: string;
  category: string;
  count: number;
  totalAmount: number;
  grossProfit: number;
}

export interface DailyTrendRow {
  date: string;
  txCount: number;
  grossProfit: number;
  expense: number;
  netProfit: number;
}

/** Rincian per bank / e-wallet / biller / operator (kartu "Rincian Bank & E-Wallet"). */
export interface ProviderReportRow {
  productId: string;
  productCode: string;
  productName: string;
  providerGroup: ProviderGroup;
  provider: string;
  count: number;
  totalAmount: number;
  grossProfit: number;
}

/** Tren per jam WIB untuk rentang "Hari Ini". */
export interface HourlyTrendRow {
  hour: number;
  txCount: number;
  grossProfit: number;
  expense: number;
  netProfit: number;
}

export interface DashboardReportResponse {
  startDate: string;
  endDate: string;
  outletId: string | null;
  kpi: DashboardKpi;
  byOutlet: OutletReportRow[];
  byPaymentMethod: PaymentMethodReportRow[];
  byProduct: ProductReportRow[];
  byProvider: ProviderReportRow[];
  dailyTrend: DailyTrendRow[];
  hourlyTrend: HourlyTrendRow[];
}

export interface AiInsightsResponse {
  generatedAt: string;
  source: "AI_ENHANCED" | "DETERMINISTIC_FALLBACK";
  hasWeeklyPattern: boolean;
  crowdStatusToday: {
    outletId: string;
    outletName: string;
    todayTx: number;
    avgSameDayTx: number;
    deltaPct: number;
    label: "RAMAI" | "NORMAL" | "SEPI";
  }[];
  dayOfWeekPattern: {
    busiestDay: string;
    quietestDay: string;
    peakHourWib: number;
    breakdown: {
      dayName: string;
      avgTx: number;
      avgGrossProfit: number;
    }[];
  } | null;
  topProfitProducts: {
    productName: string;
    outletName: string;
    profitSharePct: number;
    grossProfit: number;
  }[];
  anomalies: {
    severity: "HIGH" | "MEDIUM";
    outletName: string;
    message: string;
  }[];
  summaryBullets: string[];
}

export interface UserListItemDto {
  id: string;
  userCode: string;
  name: string;
  role: UserRole;
  outletId: string | null;
  outletName: string | null;
  failedLoginCount: number;
  lockedUntil: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** Login terakhir (sesi terbaru); null bila belum pernah masuk. */
  lastLoginAt: string | null;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorCode: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  createdAt: string;
}

export interface ListAuditLogsResponse {
  data: AuditLogDto[];
  meta: PageMeta;
}

export interface DemoAccountInfo {
  role: UserRole;
  userCode: string;
  label: string;
  subtitle: string;
}

export interface DemoStatusResponse {
  enabled: boolean;
  accounts: DemoAccountInfo[];
}

export interface ParseReceiptResponse {
  source: "GEMINI_VISION" | "DETERMINISTIC_TEXT" | "MANUAL_FALLBACK";
  confidence: "HIGH" | "MEDIUM" | "LOW";
  matchedProductId: string | null;
  matchedProductName: string | null;
  principalAmount: number | null;
  channel: TxChannel;
  paymentMethod: PaymentMethod;
  referenceNo: string | null;
  note: string;
  warning: string | null;
}

// ---------------------------------------------------------------------------
// Progres & Strategi (AI) — Owner (Detail Gerai) & Kasir (dashboard). Endpoint terpisah.
// ---------------------------------------------------------------------------
export interface InsightFact {
  id: string;
  label: string;
  value: string;
  compareLabel?: string;
  compareValue?: string;
  changePct?: number;
  direction?: "up" | "down" | "flat";
}

export interface InsightPoint {
  text: string;
  factIds: string[];
  category?: string;
}

interface InsightBase {
  outletId: string;
  status: "READY" | "INSUFFICIENT";
  source: "AI" | "FACTS_ONLY" | "INSUFFICIENT";
  generatedAt: string;
  progres: InsightPoint[];
  strategi: InsightPoint[];
  facts: InsightFact[];
  message: string | null;
}

export interface OwnerOutletInsightResponse extends InsightBase {
  period: "hari" | "minggu" | "bulan";
  windowStart: string;
  windowEnd: string;
}

export interface KasirInsightResponse extends InsightBase {
  asOf: string;
}
