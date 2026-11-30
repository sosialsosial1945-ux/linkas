"use client";

import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { GlitchText } from "@/components/linkas/TextFx";

export interface ToastNotice {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
}

interface ToastBannerProps {
  toast: ToastNotice | null;
  onDismiss: () => void;
}

/**
 * Notifikasi status non-intrusif mengikuti modern-web-guidance (`persistent-toast-notifications`):
 * - Menggunakan `popover="manual"` agar tidak tertutup klik luar secara tidak sengaja.
 * - Menyediakan live region polite sebagai fallback `ariaNotify()` dan tombol tutup eksplisit.
 * - Menahan auto-dismiss saat fokus keyboard berada di dalam toast.
 */
export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  const popRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);

  useEffect(() => {
    const el = popRef.current;
    if (!el) return;

    if (toast) {
      if (typeof el.showPopover === "function") {
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch {
          // ignore popover state errors
        }
      }
      const timer = window.setTimeout(() => {
        if (!focusedRef.current) onDismiss();
      }, 4500);
      return () => window.clearTimeout(timer);
    } else if (typeof el.hidePopover === "function") {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
      } catch {
        // ignore
      }
    }
  }, [toast, onDismiss]);

  const palette =
    toast?.tone === "error"
      ? {
          bg: "var(--status-danger-soft)",
          border: "color-mix(in srgb, var(--status-danger) 35%, transparent)",
          text: "var(--status-danger)",
        }
      : toast?.tone === "info"
        ? {
            bg: "var(--bg-surface)",
            border: "var(--border-strong)",
            text: "var(--text-primary)",
          }
        : {
            bg: "var(--status-success-soft)",
            border: "color-mix(in srgb, var(--status-success) 35%, transparent)",
            text: "var(--status-success)",
          };

  return (
    <div role="region" aria-label="Notifikasi LinKas">
      <div aria-live="polite" className="visually-hidden">
        {toast ? toast.message : ""}
      </div>
      <div
        ref={popRef}
        {...({ popover: "manual" } as React.HTMLAttributes<HTMLDivElement>)}
        className="lk-toast-popover"
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
        }}
      >
        {toast && (
          <div
            className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg"
            style={{
              backgroundColor: palette.bg,
              borderColor: palette.border,
              color: palette.text,
            }}
          >
            {toast.tone === "success" && (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {toast.tone === "error" && (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {toast.tone === "info" && (
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 leading-snug">{toast.tone === "error" ? <GlitchText text={toast.message} /> : toast.message}</span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup notifikasi"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              style={{ color: palette.text }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
