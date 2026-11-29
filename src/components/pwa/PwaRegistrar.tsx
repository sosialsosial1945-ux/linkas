"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __linkasInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

/** Versi build yang tertanam di bundle ini (lihat `next.config.ts`). */
const BUILD_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
/** Interval cek versi saat aplikasi aktif. */
const CHECK_INTERVAL_MS = 5 * 60_000;
/** Jeda minimal antar pengecekan agar event visible/focus tidak memborbardir server. */
const MIN_GAP_MS = 15_000;
/** Bila aplikasi di latar belakang lebih lama dari ini, muat ulang langsung tanpa tanya. */
const LONG_HIDDEN_MS = 10 * 60_000;
const RELOADED_KEY = "linkas-reloaded-for";

async function fetchServerVersion(): Promise<string | null> {
  try {
    const res = await fetch(`/app-version?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: string };
    return typeof data.version === "string" && data.version ? data.version : null;
  } catch {
    return null;
  }
}

function hardReload(serverVersion: string) {
  try {
    sessionStorage.setItem(RELOADED_KEY, serverVersion);
  } catch {
    // sessionStorage bisa diblokir; tetap lanjut
  }
  window.location.reload();
}

/**
 * Mendaftarkan Service Worker PWA (`/sw.js`), menangkap `beforeinstallprompt`
 * untuk tombol "Download LinKas", dan menjaga aplikasi yang sudah terpasang
 * selalu memakai versi terbaru: tiap dibuka, kembali aktif, dan tiap 5 menit
 * versi server (`/app-version`) dibandingkan dengan versi bundle. Bila berbeda:
 * - saat baru dibuka atau lama di latar belakang: muat ulang langsung;
 * - saat sedang dipakai: tampilkan bilah "Muat ulang" agar transaksi yang
 *   sedang diketik tidak hilang, dan muat ulang otomatis begitu aplikasi ditinggal.
 */
export function PwaRegistrar() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
        // Abaikan jika browser/mode incognito memblokir SW
      });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__linkasInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent("linkas:pwa-installable"));
    };

    const onInstalled = () => {
      window.__linkasInstallPrompt = null;
      window.dispatchEvent(new CustomEvent("linkas:pwa-installed"));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let stopped = false;
    let lastCheck = 0;
    let hiddenAt: number | null = null;
    let pendingVersion: string | null = null;

    const alreadyReloadedFor = (): string | null => {
      try {
        return sessionStorage.getItem(RELOADED_KEY);
      } catch {
        return null;
      }
    };

    const check = async (reason: "mount" | "visible" | "interval") => {
      const now = Date.now();
      if (stopped || now - lastCheck < MIN_GAP_MS) return;
      lastCheck = now;
      const serverVersion = await fetchServerVersion();
      if (stopped || !serverVersion || serverVersion === BUILD_VERSION) return;

      // Ada versi baru di server.
      pendingVersion = serverVersion;
      navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});

      // Hindari muat ulang berulang bila server (atau cache) masih menyajikan bundle lama.
      if (alreadyReloadedFor() === serverVersion) {
        setUpdateReady(true);
        return;
      }

      const hiddenFor = hiddenAt ? now - hiddenAt : 0;
      if (reason === "mount" || (reason === "visible" && hiddenFor >= LONG_HIDDEN_MS)) {
        hardReload(serverVersion);
        return;
      }
      setUpdateReady(true);
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        // Pengguna meninggalkan aplikasi: saat aman untuk memuat versi baru.
        if (pendingVersion && alreadyReloadedFor() !== pendingVersion) hardReload(pendingVersion);
        return;
      }
      void check("visible");
      hiddenAt = null;
    };

    void check("mount");
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => void check("interval"), CHECK_INTERVAL_MS);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, []);

  if (!updateReady) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 sm:bottom-6"
    >
      <div className="flex w-full max-w-[400px] items-center justify-between gap-3 rounded-2xl border border-[#00529C]/20 bg-white/95 px-4 py-3 shadow-[0_14px_36px_-10px_rgba(0,82,156,0.35)] backdrop-blur-md dark:border-white/15 dark:bg-[#111C2E]/95">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#14253B] dark:text-white">Versi baru LinKas sudah siap</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Muat ulang sekarang atau nanti otomatis saat aplikasi ditinggal.</p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-9 shrink-0 cursor-pointer rounded-xl bg-[#00529C] px-3.5 text-xs font-semibold text-white hover:bg-[#003E78] dark:bg-[#0066C0]"
        >
          Muat Ulang
        </button>
      </div>
    </div>
  );
}
