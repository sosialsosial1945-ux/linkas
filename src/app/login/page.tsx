"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  X,
} from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { useColorScheme } from "@/lib/linkas/theme";
import type { DemoStatusResponse, LoginResponseData, UserRole } from "@/types/api";
import { LinkasBrandLogo, LinkasIllustration } from "@/components/linkas/LinkasBrand";
import { GlitchText } from "@/components/linkas/TextFx";

const ROLE_SHORTCUTS: { role: UserRole; label: string; userCode: string }[] = [
  { role: "STAFF", label: "Pegawai", userCode: "PEG-G1-01" },
  { role: "OWNER", label: "Owner", userCode: "OWN-01" },
];

/**
 * SCR-01 Login — port 1:1 `LinkasLoginView` prototype RapiUI, terhubung ke
 * `POST /api/v1/auth/login` (BR-15 lockout di server) dan demo-login bila aktif.
 */
export default function LoginPage() {
  const router = useRouter();
  const { isDark, toggle: toggleTheme } = useColorScheme();
  const secretRef = useRef<HTMLInputElement>(null);

  const [userCode, setUserCode] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // BR-19: HP lama diarahkan ke sini dengan ?info=perangkat-lain saat akun masuk di HP lain.
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  // PWA: tombol "Download LinKas" (prompt pasang di Android/Chrome, panduan manual di iPhone)
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);
    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onInstalled = () => setIsStandalone(true);
    window.addEventListener("linkas:pwa-installed", onInstalled);
    return () => window.removeEventListener("linkas:pwa-installed", onInstalled);
  }, []);

  const handleInstallClick = async () => {
    const prompt = window.__linkasInstallPrompt;
    if (prompt) {
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === "accepted") {
          window.__linkasInstallPrompt = null;
          return;
        }
      } catch {
        // prompt sudah pernah dipakai / ditolak browser: jatuh ke panduan manual
      }
    }
    setInstallGuideOpen(true);
  };
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [demoBusyRole, setDemoBusyRole] = useState<UserRole | null>(null);

  useEffect(() => {
    apiFetch<DemoStatusResponse>("/api/v1/auth/demo-status")
      .then((res) => setDemoEnabled(res.enabled && res.accounts.length > 0))
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    if (params.get("info") === "perangkat-lain") {
      setInfoMsg(
        "Akun Anda baru saja masuk di perangkat lain, jadi perangkat ini keluar otomatis. Satu akun penjaga hanya bisa aktif di satu HP."
      );
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Viewport aman untuk keyboard HP (docs/04 §4.9 #1)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty("--kb-inset", `${inset}px`);
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      document.documentElement.style.setProperty("--kb-inset", "0px");
    };
  }, []);

  const isPinMode = userCode.trim().toUpperCase().startsWith("PEG-");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = userCode.trim().toUpperCase();
    if (!cleaned || secret.trim().length < 6) {
      setErrorMsg("Masukkan ID Pengguna dan Password Anda.");
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await apiFetch<LoginResponseData>("/api/v1/auth/login", {
        method: "POST",
        body: { userCode: cleaned, secret },
      });
      router.replace(result.redirectTo);
    } catch (err) {
      setErrorMsg(
        err instanceof LinkKasApiError
          ? err.message
          : "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
      );
      setSubmitting(false);
    }
  };

  /**
   * Tombol peran di bawah: saat mode demo aktif langsung masuk (seperti prototype);
   * di produksi hanya mengisi ID lalu fokus ke kolom Password.
   */
  const handleRoleShortcut = async (shortcut: (typeof ROLE_SHORTCUTS)[number]) => {
    setErrorMsg(null);
    if (!demoEnabled) {
      setUserCode(shortcut.userCode);
      secretRef.current?.focus();
      return;
    }
    setDemoBusyRole(shortcut.role);
    try {
      const result = await apiFetch<LoginResponseData>("/api/v1/auth/demo-login", {
        method: "POST",
        body: { role: shortcut.role },
      });
      router.replace(result.redirectTo);
    } catch (err) {
      setErrorMsg(
        err instanceof LinkKasApiError ? err.message : "Gagal masuk ke akun demo. Coba lagi nanti, ya."
      );
      setDemoBusyRole(null);
    }
  };

  return (
    <div className="linkas-mobile-backdrop flex min-h-screen justify-center text-[#14253B] dark:text-slate-100 sm:items-center sm:px-4 sm:py-6">
      <div className="linkas-login-surface flex min-h-screen w-full flex-col overflow-hidden sm:min-h-[790px] sm:max-w-[420px] sm:rounded-[30px] sm:border sm:border-white/75 sm:shadow-[0_24px_60px_-15px_rgba(0,82,156,0.22)] sm:dark:border-white/12 dark:sm:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)]">
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 px-5">
          {isStandalone ? (
            <span />
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/80 bg-white/75 px-3.5 text-xs font-semibold text-[#00529C] shadow-2xs backdrop-blur-md transition-colors hover:bg-white dark:border-white/12 dark:bg-white/[0.07] dark:text-[#60B2FF] dark:hover:bg-white/12"
            >
              <Download className="h-4 w-4" />
              <span>Download LinKas</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-white/80 bg-white/75 text-[#00529C] shadow-2xs backdrop-blur-md transition-colors hover:bg-white dark:border-white/12 dark:bg-white/[0.07] dark:text-[#60B2FF] dark:hover:bg-white/12"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex flex-1 flex-col justify-between gap-6 px-6 pt-4 pb-7">
          <div className="flex flex-1 flex-col justify-center space-y-7 py-4">
            <div className="flex flex-col items-center text-center">
              <LinkasBrandLogo variant="banner" size="xl" priority />
            </div>

            <form
              onSubmit={handleSubmit}
              noValidate
              aria-label="Formulir masuk LinKas"
              className="space-y-4 rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_14px_36px_-10px_rgba(0,82,156,0.16)] backdrop-blur-xl dark:border-white/12 dark:bg-[#0F1C31]/80 dark:shadow-none"
            >
              {infoMsg && (
                <p
                  role="status"
                  className="rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed font-medium text-amber-800 dark:border-amber-500/25 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  {infoMsg}
                </p>
              )}

              <div>
                <label
                  htmlFor="linkas-user-code"
                  className="mb-1.5 block text-sm font-semibold text-[#14253B] dark:text-slate-100"
                >
                  ID Pengguna
                </label>
                <input
                  id="linkas-user-code"
                  name="username"
                  type="text"
                  autoCapitalize="characters"
                  autoComplete="username"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={20}
                  enterKeyHint="next"
                  value={userCode}
                  onChange={(e) => setUserCode(e.target.value)}
                  placeholder="Masukkan ID Pengguna"
                  className="h-12 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] px-4 font-mono text-sm uppercase text-[#14253B] tabular-nums transition-colors placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#0066C0] focus:bg-white dark:border-white/15 dark:bg-[#16243A] dark:text-white dark:focus:border-[#3898F0] dark:focus:bg-[#111C2E]"
                />
              </div>

              <div>
                <label
                  htmlFor="linkas-secret"
                  className="mb-1.5 block text-sm font-semibold text-[#14253B] dark:text-slate-100"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    ref={secretRef}
                    id="linkas-secret"
                    name="password"
                    type={showSecret ? "text" : "password"}
                    inputMode={isPinMode ? "numeric" : "text"}
                    autoComplete="current-password"
                    maxLength={64}
                    enterKeyHint="done"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder="Masukkan Password"
                    className="h-12 w-full rounded-xl border border-[#00529C]/15 bg-[#F8F6F1] pr-12 pl-4 text-sm text-[#14253B] transition-colors placeholder:text-slate-400 focus:border-[#0066C0] focus:bg-white dark:border-white/15 dark:bg-[#16243A] dark:text-white dark:focus:border-[#3898F0] dark:focus:bg-[#111C2E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    aria-label={showSecret ? "Sembunyikan Password" : "Tampilkan Password"}
                    aria-pressed={showSecret}
                    className="absolute top-1/2 right-1 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:text-[#00529C] dark:text-slate-400 dark:hover:text-[#60B2FF]"
                  >
                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  <GlitchText text={errorMsg} />
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || demoBusyRole !== null}
                className="linkas-bri-gradient lk-shine mt-1 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white shadow-[0_10px_24px_-6px_rgba(0,82,156,0.45)] transition-all disabled:opacity-70"
              >
                <KeyRound className="h-4 w-4" />
                <span>{submitting ? "Memeriksa…" : "Masuk"}</span>
              </button>

              <p className="pt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                Lupa Password atau ID?{" "}
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  className="cursor-pointer font-semibold text-[#00529C] hover:underline dark:text-[#60B2FF]"
                >
                  Hubungi Owner
                </button>
              </p>
            </form>
          </div>

          <div className="space-y-4">
            <section
              aria-label={demoEnabled ? "Masuk cepat mode demo" : "Pilih peran masuk"}
              className="border-t border-[#00529C]/10 pt-4 dark:border-white/10"
            >
              <div className="grid grid-cols-2 gap-3">
                {ROLE_SHORTCUTS.map((shortcut) => {
                  const isOwner = shortcut.role === "OWNER";
                  const busy = demoBusyRole === shortcut.role;
                  return (
                    <button
                      key={shortcut.role}
                      type="button"
                      disabled={submitting || demoBusyRole !== null}
                      onClick={() => handleRoleShortcut(shortcut)}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border border-white/90 bg-white/85 p-3 text-left shadow-[0_6px_18px_-8px_rgba(0,82,156,0.16)] backdrop-blur-md transition-all disabled:opacity-60 dark:border-white/12 dark:bg-[#0F1C31]/80 ${
                        isOwner
                          ? "hover:border-[#15803D] dark:hover:border-emerald-400"
                          : "hover:border-[#0066C0] dark:hover:border-[#3898F0]"
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isOwner
                            ? "bg-emerald-50 text-[#15803D] dark:bg-emerald-950/50 dark:text-emerald-400"
                            : "bg-[#EBF4FC] text-[#00529C] dark:bg-[#18314D] dark:text-[#60B2FF]"
                        }`}
                      >
                        {isOwner ? <Monitor className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold leading-tight text-[#14253B] dark:text-white">
                          {busy ? "Membuka…" : shortcut.label}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {shortcut.userCode}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </main>
      </div>

      {installGuideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="linkas-install-title"
          onClick={() => setInstallGuideOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full space-y-4 rounded-t-3xl border border-[#00529C]/12 bg-white p-6 dark:border-white/10 dark:bg-[#111C2E] sm:max-w-[440px] sm:rounded-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Download className="h-5 w-5 text-[#00529C] dark:text-[#60B2FF]" />
                <h2 id="linkas-install-title" className="font-display text-base font-bold text-[#14253B] dark:text-white">
                  Pasang LinKas di layar utama
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                aria-label="Tutup panduan pasang"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              LinKas tidak perlu diunduh dari Play Store atau App Store. Tambahkan ke layar utama HP Anda agar terbuka seperti aplikasi biasa.
            </p>
            {isIos ? (
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[#14253B] dark:text-slate-100">
                <li>Buka halaman ini di <strong>Safari</strong>.</li>
                <li>Klik tombol <strong>Bagikan</strong> (kotak dengan panah ke atas) di bagian bawah layar.</li>
                <li>Pilih <strong>Tambah ke Layar Utama</strong>, lalu klik <strong>Tambah</strong>.</li>
              </ol>
            ) : (
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[#14253B] dark:text-slate-100">
                <li>Buka halaman ini di <strong>Chrome</strong>.</li>
                <li>Klik menu titik tiga di pojok kanan atas.</li>
                <li>Pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Instal aplikasi</strong>, lalu konfirmasi.</li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setInstallGuideOpen(false)}
              className="h-11 w-full cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0]"
            >
              Oke, Mengerti
            </button>
          </div>
        </div>
      )}

      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="linkas-help-title"
          onClick={() => setHelpOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full space-y-5 rounded-t-3xl border border-[#00529C]/12 bg-white p-6 dark:border-white/10 dark:bg-[#111C2E] sm:max-w-[390px] sm:rounded-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-[#00529C] dark:text-[#60B2FF]" />
                <h2 id="linkas-help-title" className="font-display text-base font-bold text-[#14253B] dark:text-white">
                  Reset PIN atau ID Pengguna
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Tutup bantuan"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3.5 text-center">
              <LinkasIllustration name="verifikasi-pin" alt="Ilustrasi verifikasi keamanan LinKas" size="lg" />
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Minta PIN dan ID yang baru ke Owner, ya.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="h-11 w-full cursor-pointer rounded-xl bg-[#00529C] text-sm font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0]"
            >
              Oke, Mengerti
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
