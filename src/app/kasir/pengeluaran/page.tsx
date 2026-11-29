"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Route lama `/kasir/pengeluaran` → tab Biaya / Piutang (struktur prototype). */
export default function KasirPengeluaranRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    router.replace(searchParams.get("tab") === "piutang" ? "/kasir/piutang" : "/kasir/biaya");
  }, [router, searchParams]);
  return null;
}
