import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /app-version — versi build yang sedang disajikan server.
 * Klien (PWA terpasang) membandingkannya dengan versi yang tertanam di bundle;
 * bila berbeda berarti ada deploy baru dan aplikasi memuat ulang dirinya.
 */
export function GET() {
  return NextResponse.json(
    { version: process.env.NEXT_PUBLIC_APP_VERSION ?? "dev" },
    { headers: { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" } }
  );
}
