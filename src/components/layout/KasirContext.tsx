"use client";

import { createContext, useContext } from "react";
import type {
  AuthUser,
  ExpenseDto,
  KasirTodaySummaryResponse,
  PaymentMethod,
  ProductDto,
  ReceivableDto,
  ReceivableType,
  TransactionDto,
  TxChannel,
} from "@/types/api";
import type { VoidNoteMap } from "@/components/linkas/LinkasReceiptModal";
import type { HeaderPin } from "@/components/linkas/ScrollEffects";

export interface TxSheetPreset {
  productId?: string;
  principal?: number;
  paymentMethod?: PaymentMethod;
  provider?: string | null;
}

export interface CreateTransactionInput {
  productId: string;
  provider: string;
  principalAmount: number;
  paymentMethod: PaymentMethod;
  channel: TxChannel;
}

export interface CreateExpenseInput {
  category: ExpenseDto["category"];
  amount: number;
  note: string;
}

export interface CreateReceivableInput {
  type: ReceivableType;
  partyName: string;
  amount: number;
  note: string;
}

export interface KasirContextValue {
  user: AuthUser;
  outlet: { id: string; name: string };
  products: ProductDto[];
  summary: KasirTodaySummaryResponse | null;
  /** Transaksi gerai untuk business_date hari ini (semua status). */
  transactions: TransactionDto[];
  /** Pengeluaran gerai (semua tanggal yang dimuat; halaman memfilter sendiri). */
  expenses: ExpenseDto[];
  receivables: ReceivableDto[];
  voidNotes: VoidNoteMap;
  today: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
  notify: (message: string, tone?: "success" | "error" | "info") => void;
  /** Status header sticky (solid + ringkasan) yang didaftarkan halaman; null = bawaan shell. */
  setHeaderPin: (pin: HeaderPin | null) => void;

  openTxSheet: (preset?: TxSheetPreset) => void;
  openReceipt: (tx: TransactionDto) => void;
  openCancel: (tx: TransactionDto) => void;
  openPay: (rec: ReceivableDto) => void;

  createTransaction: (input: CreateTransactionInput) => Promise<TransactionDto>;
  requestCancel: (txId: string, reason: string) => Promise<void>;
  addExpense: (input: CreateExpenseInput) => Promise<void>;
  addReceivable: (input: CreateReceivableInput) => Promise<void>;
  payReceivable: (recId: string, amount: number, paymentMethod: PaymentMethod) => Promise<void>;
}

export const KasirContext = createContext<KasirContextValue | null>(null);

export function useKasirContext(): KasirContextValue {
  const ctx = useContext(KasirContext);
  if (!ctx) {
    throw new Error("useKasirContext harus dipakai di dalam KasirLayout");
  }
  return ctx;
}
