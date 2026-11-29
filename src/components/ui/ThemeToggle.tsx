"use client";

import { Moon, Sun } from "lucide-react";
import { useColorScheme } from "@/lib/linkas/theme";

export function ThemeToggle() {
  const { isDark, toggle } = useColorScheme();

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}
