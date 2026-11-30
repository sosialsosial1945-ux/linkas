import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OwnerShell } from "@/components/layout/OwnerShell";

export const dynamic = "force-dynamic";

function rustApiBase(): string {
  const raw = process.env.RUST_API_URL?.trim();
  return (raw || "http://127.0.0.1:8080").replace(/\/+$/, "");
}

/**
 * Penjaga sisi server untuk seluruh halaman Owner (termasuk /owner/gerai/:id):
 * peran diperiksa di backend lewat sesi, bukan hanya menyembunyikan menu.
 * - Belum masuk → /login
 * - Bukan OWNER (Kasir) → /kasir
 * Bila backend tidak bisa dihubungi, halaman tetap dirender; seluruh data Owner
 * tetap dijaga endpoint OWNER ONLY di backend.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const cookieHeader = store
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  if (!cookieHeader) redirect("/login");

  let role: string | null = null;
  let unauthenticated = false;
  try {
    const res = await fetch(`${rustApiBase()}/api/v1/auth/me`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    });
    if (res.status === 401) unauthenticated = true;
    else if (res.ok) {
      const body = (await res.json()) as { data?: { user?: { role?: string }; role?: string } };
      role = body.data?.user?.role ?? body.data?.role ?? null;
    }
  } catch {
    role = null;
  }
  if (unauthenticated) redirect("/login");
  if (role && role !== "OWNER") redirect("/kasir");

  return <OwnerShell>{children}</OwnerShell>;
}
