"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Store,
  UserCheck,
} from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import type { DemoAccountInfo, DemoStatusResponse, LoginResponseData, UserRole } from "@/types/api";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function LoginPage() {
  const router = useRouter();
  const [userCode, setUserCode] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // BR-19: HP lama diarahkan ke sini dengan ?info=perangkat-lain saat akun masuk di HP lain.
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isPinMode, setIsPinMode] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountInfo[]>([]);
  const [demoBusyRole, setDemoBusyRole] = useState<UserRole | null>(null);
  const [installable, setInstallable] = useState(false);

  // Cek ketersediaan tombol Demo Cepat (otomatis tersembunyi di produksi) & status instalasi PWA
  useEffect(() => {
    apiFetch<DemoStatusResponse>("/api/v1/auth/demo-status")
      .then((res) => {
        if (res.enabled && res.accounts.length > 0) {
          setDemoAccounts(res.accounts);
        }
      })
      .catch(() => {});

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("info") === "perangkat-lain") {
        setInfoMessage(
          "Akun Anda baru saja masuk di perangkat lain, jadi perangkat ini keluar otomatis. Satu akun penjaga hanya bisa aktif di satu HP."
        );
        window.history.replaceState(null, "", window.location.pathname);
      }
      if (window.__linkasInstallPrompt) setInstallable(true);
      const onInstallable = () => setInstallable(true);
      const onInstalled = () => setInstallable(false);
      window.addEventListener("linkas:pwa-installable", onInstallable);
      window.addEventListener("linkas:pwa-installed", onInstalled);
      return () => {
        window.removeEventListener("linkas:pwa-installable", onInstallable);
        window.removeEventListener("linkas:pwa-installed", onInstalled);
      };
    }
  }, []);

  const handleDemoLogin = async (role: UserRole) => {
    setErrorMessage(null);
    setDemoBusyRole(role);
    try {
      const result = await apiFetch<LoginResponseData>("/api/v1/auth/demo-login", {
        method: "POST",
        body: { role },
      });
      router.replace(result.redirectTo);
    } catch (err) {
      setErrorMessage(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal masuk ke akun demo. Coba lagi nanti, ya."
      );
      setDemoBusyRole(null);
    }
  };

  const handleInstallPwa = async () => {
    const promptEvt = window.__linkasInstallPrompt;
    if (!promptEvt) return;
    await promptEvt.prompt();
    await promptEvt.userChoice.catch(() => null);
    window.__linkasInstallPrompt = null;
    setInstallable(false);
  };

  // Mobile keyboard safe viewport inset (docs/04 §4.9 #1)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncKeyboardInset = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty("--kb-inset", `${inset}px`);
    };
    vv.addEventListener("resize", syncKeyboardInset);
    vv.addEventListener("scroll", syncKeyboardInset);
    return () => {
      vv.removeEventListener("resize", syncKeyboardInset);
      vv.removeEventListener("scroll", syncKeyboardInset);
      document.documentElement.style.setProperty("--kb-inset", "0px");
    };
  }, []);

  // Auto-detect numeric keyboard for STAFF IDs (PEG-...) while still allowing Owner password
  useEffect(() => {
    const normalized = userCode.trim().toUpperCase();
    setIsPinMode(normalized.startsWith("PEG-"));
  }, [userCode]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedCode = userCode.trim().toUpperCase();
    if (!normalizedCode || !secret) {
      setErrorMessage("Kode pengguna dan PIN/kata sandi wajib diisi.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiFetch<LoginResponseData>("/api/v1/auth/login", {
        method: "POST",
        body: { userCode: normalizedCode, secret },
      });
      router.replace(result.redirectTo);
    } catch (err) {
      if (err instanceof LinkKasApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
          "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
        );
      }
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-6 sm:justify-center sm:py-10">
      <div className="mb-4 flex items-center justify-between gap-3">
        <BrandLogo size="md" priority />
        <ThemeToggle />
      </div>

      <section
        className="rounded-3xl border p-6 shadow-sm sm:p-7"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight">Masuk</h1>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              Owner &amp; pegawai gerai
            </p>
          </div>
          <div
            className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border"
            style={{
              backgroundColor: "var(--bg-mascot-frame)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Image
              src="/illustrations/verifikasi-pin.webp"
              alt="Verifikasi keamanan LinKas"
              width={56}
              height={56}
              className="h-full w-full object-cover"
              priority
            />
          </div>
        </div>

        {infoMessage && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm leading-snug"
            style={{
              backgroundColor: "var(--status-warning-soft)",
              borderColor: "color-mix(in srgb, var(--status-warning) 30%, transparent)",
              color: "var(--status-warning)",
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{infoMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm leading-snug"
            style={{
              backgroundColor: "var(--status-danger-soft)",
              borderColor: "color-mix(in srgb, var(--status-danger) 30%, transparent)",
              color: "var(--status-danger)",
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="user-code" className="mb-1.5 block text-xs font-semibold">
              ID Pengguna
            </label>
            <input
              id="user-code"
              name="username"
              type="text"
              required
              minLength={3}
              maxLength={20}
              autoComplete="username"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="characters"
              enterKeyHint="next"
              placeholder="PEG-G1-01 atau OWN-01"
              value={userCode}
              onChange={(e) => setUserCode(e.target.value)}
              className="lk-input tabular-rupiah uppercase"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="current-password" className="block text-xs font-semibold">
                {isPinMode ? "PIN 6 digit" : "PIN / Kata sandi"}
              </label>
              <button
                type="button"
                onClick={() => setIsPinMode((v) => !v)}
                className="text-xs font-medium underline-offset-2 hover:underline"
                style={{ color: "var(--text-secondary)" }}
              >
                {isPinMode ? "Huruf & angka" : "Mode PIN"}
              </button>
            </div>
            <div className="relative">
              <input
                id="current-password"
                name="password"
                type={showSecret ? "text" : "password"}
                required
                minLength={6}
                maxLength={64}
                inputMode={isPinMode ? "numeric" : "text"}
                autoComplete="current-password"
                enterKeyHint="done"
                placeholder={isPinMode ? "••••••" : "PIN atau kata sandi"}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                className="lk-input pr-12"
              />
              <button
                type="button"
                onClick={() => setShowSecret((prev) => !prev)}
                aria-label={showSecret ? "Sembunyikan sandi" : "Tampilkan sandi"}
                aria-pressed={showSecret}
                className="absolute top-1/2 right-2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg"
                style={{ color: "var(--text-secondary)" }}
              >
                {showSecret ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="lk-btn-primary mt-1 w-full"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? "Memeriksa…" : "Masuk"}</span>
          </button>
        </form>

        <p className="mt-4 text-center text-xs" style={{ color: "var(--text-muted)" }}>
          Lupa PIN atau ID? Hubungi Owner.
        </p>
      </section>

      {/* Tombol Demo Cepat gaya APIMA (otomatis aktif pada mode Demo PWA, nonaktif di produksi) */}
      {demoAccounts.length > 0 && (
        <section
          aria-label="Masuk cepat mode demo"
          className="mt-3.5 rounded-3xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold">Masuk cepat</h2>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Demo 6 gerai
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {demoAccounts.map((acc) => {
              const isOwner = acc.role === "OWNER";
              const busy = demoBusyRole === acc.role;
              return (
                <button
                  key={acc.role}
                  type="button"
                  disabled={submitting || demoBusyRole !== null}
                  onClick={() => handleDemoLogin(acc.role)}
                  className="flex min-h-[54px] items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60"
                  style={{
                    backgroundColor: isOwner ? "var(--accent-primary-soft)" : "var(--accent-warm-soft)",
                    borderColor: isOwner ? "var(--accent-primary)" : "var(--accent-warm)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: isOwner ? "var(--accent-primary)" : "var(--accent-warm)",
                      color: "#ffffff",
                    }}
                  >
                    {isOwner ? (
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Store className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold leading-tight">
                      {busy ? "Membuka…" : isOwner ? "Owner" : "Penjaga"}
                    </span>
                    <span
                      className="tabular-rupiah block truncate text-[11px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {acc.userCode}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {installable && (
        <button
          type="button"
          onClick={handleInstallPwa}
          className="lk-btn-secondary mt-3 w-full text-xs"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Pasang Aplikasi</span>
        </button>
      )}

      <footer className="mt-5 text-center text-xs" style={{ color: "var(--text-muted)" }}>
        LinKas ·{" "}
        <Link href="/privasi" className="underline underline-offset-2 hover:opacity-80">
          Kebijakan Privasi
        </Link>
      </footer>
    </main>
  );
}
