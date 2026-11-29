import { Suspense } from "react";
import { KasirShell } from "@/components/layout/KasirShell";

export default function KasirLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-lg px-4 py-6">
          <div
            className="h-16 animate-pulse rounded-2xl"
            style={{ backgroundColor: "var(--bg-subtle)" }}
          />
          <div
            className="mt-4 h-36 animate-pulse rounded-3xl"
            style={{ backgroundColor: "var(--bg-subtle)" }}
          />
        </div>
      }
    >
      <KasirShell>{children}</KasirShell>
    </Suspense>
  );
}
