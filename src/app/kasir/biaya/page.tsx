"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Route lama `/kasir/biaya` → `/kasir/pengeluaran` (label tab "Pengeluaran", 29 Nov 2026). */
export default function KasirBiayaRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/kasir/pengeluaran");
  }, [router]);
  return null;
}
