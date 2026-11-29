import Link from "next/link";
import { ArrowLeft, Database, Lock, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export const metadata = {
  title: "Kebijakan Privasi Internal — LinKas",
  description:
    "Ketentuan privasi internal dan kepatuhan UU PDP (UU No. 27/2022) untuk pengguna LinKas.",
};

export default function PrivasiPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <BrandLogo size="sm" priority />
        <ThemeToggle />
      </div>

      <article
        className="space-y-6 rounded-3xl border p-6 sm:p-8"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
            style={{ color: "var(--accent-primary)" }}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kembali ke Halaman Masuk</span>
          </Link>
          <h1 className="mt-3 text-2xl font-bold leading-tight">
            Kebijakan privasi dan ketentuan penggunaan internal
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Berlaku untuk seluruh Owner dan pegawai gerai BRILink pengguna LinKas sesuai prinsip
            minimalisasi data UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).
          </p>
        </div>

        <section
          className="space-y-2 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            <span>Status aplikasi pencatatan internal</span>
          </h2>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            LinKas adalah alat pembukuan transaksi dan keuntungan internal gerai. Aplikasi ini tidak
            menampung, memegang, maupun menyalurkan dana nasabah, serta tidak terhubung langsung ke
            rekening bank atau jaringan pembayaran.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Database className="h-4 w-4" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            <span>Larangan penyimpanan data sensitif pelanggan</span>
          </h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            <li>
              Pegawai <strong>dilarang</strong> mencatat NIK, foto KTP, nomor kartu ATM penuh,
              nomor rekening penuh, atau PIN pelanggan di kolom catatan maupun referensi.
            </li>
            <li>
              Untuk kebutuhan verifikasi struk, cukup catat nomor referensi EDC atau maksimal{" "}
              <strong>4 digit terakhir</strong> rekening tujuan.
            </li>
            <li>
              Seluruh data transaksi, pengeluaran, dan jejak audit adalah milik Owner dan tidak
              pernah dibagikan kepada pihak ketiga untuk iklan atau pemasaran.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Lock className="h-4 w-4" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            <span>Keamanan akun dan retensi audit</span>
          </h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            <li>
              PIN dan kata sandi disimpan dalam bentuk hash satu arah (Argon2id/scrypt) dan tidak
              pernah dicatat pada log sistem.
            </li>
            <li>
              Akses pegawai dibatasi ketat hanya untuk gerai tempat bertugas. Saat akun dinonaktifkan
              oleh Owner, seluruh sesi login pada perangkat lama langsung terputus seketika.
            </li>
            <li>
              Riwayat transaksi, pengajuan pembatalan, dan jejak audit disimpan permanen tanpa
              penghapusan fisik untuk menjaga akurasi pembukuan.
            </li>
          </ul>
        </section>
      </article>
    </main>
  );
}
