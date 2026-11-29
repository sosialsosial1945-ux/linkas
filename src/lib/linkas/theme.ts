"use client";

import { useCallback, useEffect, useState } from "react";

type ColorScheme = "light" | "dark";
const STORAGE_KEY = "linkkas-color-scheme";

/** Terapkan skema ke dokumen: meta color-scheme (token `light-dark()`) + kelas `.dark` (Tailwind). */
export function applyColorScheme(scheme: ColorScheme): void {
  try {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = scheme;
    document.documentElement.classList.toggle("dark", scheme === "dark");
  } catch {
    // abaikan
  }
}

/**
 * Satu sumber state tema untuk seluruh UI. Prototype memakai kelas `.dark`,
 * sedangkan token lama memakai `light-dark()`; keduanya disinkronkan di sini.
 */
export function useColorScheme(): { isDark: boolean; toggle: () => void } {
  const [scheme, setScheme] = useState<ColorScheme>("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const initial: ColorScheme = saved === "dark" ? "dark" : "light";
      setScheme(initial);
      applyColorScheme(initial);
    } catch {
      // abaikan
    }
  }, []);

  const toggle = useCallback(() => {
    setScheme((prev) => {
      const next: ColorScheme = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // abaikan
      }
      applyColorScheme(next);
      return next;
    });
  }, []);

  return { isDark: scheme === "dark", toggle };
}
