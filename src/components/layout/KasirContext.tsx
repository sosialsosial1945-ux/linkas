"use client";

import { createContext, useContext } from "react";
import type { AuthUser, ProductDto } from "@/types/api";

export interface KasirContextValue {
  user: AuthUser;
  products: ProductDto[];
}

export const KasirContext = createContext<KasirContextValue | null>(null);

export function useKasirContext(): KasirContextValue {
  const ctx = useContext(KasirContext);
  if (!ctx) {
    throw new Error("useKasirContext harus dipakai di dalam KasirLayout");
  }
  return ctx;
}
