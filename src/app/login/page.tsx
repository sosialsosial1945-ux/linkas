import Image from "next/image";

export default function LoginPlaceholderPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div
        className="rounded-3xl border p-7 shadow-sm"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Masuk ke LinkKas</h1>
            <p
              className="mt-1 text-sm"
              style={{ color: "var(--text-secondary)" }}
            >
              Satu pintu masuk untuk Owner dan pegawai gerai.
            </p>
          </div>
          <div
            className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border"
            style={{
              backgroundColor: "var(--bg-mascot-frame)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Image
              src="/illustrations/verifikasi-pin.webp"
              alt="Ilustrasi verifikasi PIN keamanan LinkKas"
              width={64}
              height={64}
              className="h-full w-full object-cover"
              priority
            />
          </div>
        </div>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Fondasi proyek T-001 aktif. Form autentikasi penuh akan tersambung
          pada task T-004 dan T-009.
        </p>
      </div>
    </main>
  );
}
