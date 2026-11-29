"use client";

import { useEffect } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __linkasInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

/**
 * Mendaftarkan Service Worker PWA (`/sw.js`) dan menangkap event `beforeinstallprompt`
 * agar tombol "Pasang Aplikasi (PWA)" bisa muncul saat perangkat mendukung.
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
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

  return null;
}
