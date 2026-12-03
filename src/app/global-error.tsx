"use client";

import { useEffect } from "react";
import "./globals.css";

/**
 * Penangkap error render React level akar (App Router). Error dilaporkan ke
 * Sentry (bila aktif) tanpa membocorkan stack trace ke pengguna (CP-020).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
      void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error));
    }
  }, [error]);

  return (
    <html lang="id">
      <body className="flex min-h-dvh items-center justify-center bg-white p-6 text-slate-900">
        <main className="max-w-sm text-center" role="alert">
          <p className="mb-4 text-base">
            Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-lg bg-[#1D5693] px-4 py-2 font-semibold text-white"
          >
            Muat Ulang
          </button>
        </main>
      </body>
    </html>
  );
}
