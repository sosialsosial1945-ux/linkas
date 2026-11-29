"use client";

import { createContext, useContext } from "react";
import type { AuthUser, OutletDto, ProductDto } from "@/types/api";

export interface OwnerContextValue {
  user: AuthUser;
  outlets: OutletDto[];
  products: ProductDto[];
  pendingVoids: number;
  refreshOutlets: () => void;
  refreshPendingVoids: () => void;
}

export const OwnerContext = createContext<OwnerContextValue | null>(null);

export function useOwnerContext(): OwnerContextValue {
  const ctx = useContext(OwnerContext);
  if (!ctx) {
    throw new Error("useOwnerContext harus dipakai di dalam OwnerLayout");
  }
  return ctx;
}
