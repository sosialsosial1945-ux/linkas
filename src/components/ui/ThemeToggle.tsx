"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type ColorScheme = "light" | "dark";

export function ThemeToggle() {
  const [scheme, setScheme] = useState<ColorScheme>("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("linkkas-color-scheme");
      if (saved === "light" || saved === "dark") {
        setScheme(saved);
        return;
      }
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      setScheme(prefersDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggle = () => {
    const next: ColorScheme = scheme === "dark" ? "light" : "dark";
    setScheme(next);
    try {
      localStorage.setItem("linkkas-color-scheme", next);
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (meta) meta.content = next;
    } catch {
      // ignore storage errors
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={scheme === "dark" ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      {scheme === "dark" ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}
