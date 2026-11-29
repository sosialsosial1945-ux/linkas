"use client";

import { createContext, useContext } from "react";
import type { AuthUser, OutletDto, ProductDto, TransactionDto } from "@/types/api";
import type { DateRangeKey } from "@/lib/linkas/owner-range";
import type { VoidNoteMap } from "@/components/linkas/LinkasReceiptModal";

export interface OwnerContextValue {
  user: AuthUser;
  outlets: OutletDto[];
  products: ProductDto[];
  pendingVoids: number;
  refreshOutlets: () => void;
  refreshPendingVoids: () => void;
  /** Tanggal laporan terpilih (dipakai Ringkasan & Transaksi, seperti prototype). */
  selectedDate: string;
  setSelectedDate: (iso: string) => void;
  dateRange: DateRangeKey;
  setDateRange: (range: DateRangeKey) => void;
  notify: (message: string, tone?: "success" | "error" | "info") => void;
  /** Buka struk digital; `notes` opsional berisi alasan batal & catatan Owner per transaksi. */
  openReceipt: (tx: TransactionDto, notes?: VoidNoteMap) => void;
}

export const OwnerContext = createContext<OwnerContextValue | null>(null);

export function useOwnerContext(): OwnerContextValue {
  const ctx = useContext(OwnerContext);
  if (!ctx) {
    throw new Error("useOwnerContext harus dipakai di dalam OwnerLayout");
  }
  return ctx;
}
