"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { prefersReducedMotion } from "@/components/linkas/ScrollEffects";

/**
 * Efek teks & angka LinKas (tanpa library). Semua efek:
 * - sekali jalan dan singkat (≤ 900ms) agar angka cepat terbaca;
 * - mati di prefers-reduced-motion (lihat globals.css bagian TextFx);
 * - teks asli tetap terbaca screen reader lewat aria-label.
 */

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Slot roll: tiap digit bergulir seperti mesin slot ke angka tujuan. */
export function SlotRoll({ value, className = "" }: { value: string; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setArmed(true);
      return;
    }
    const id = window.requestAnimationFrame(() => setArmed(true));
    return () => window.cancelAnimationFrame(id);
  }, []);
  const chars = [...value];
  return (
    <span className={`lk-slot ${className}`}>
      <span className="sr-only">{value}</span>
      {chars.map((ch, i) => {
        const fromEnd = chars.length - i;
        if (!/\d/.test(ch)) {
          return (
            <span key={`s-${fromEnd}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        const d = armed ? Number(ch) : 0;
        return (
          <span key={`d-${fromEnd}`} className="lk-slot-col" aria-hidden="true">
            <span className="lk-slot-strip" style={{ transform: `translateY(-${d}em)`, transitionDelay: `${(chars.length - fromEnd) * 35}ms` }}>
              {DIGITS.map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Split-flap: karakter yang berubah membalik seperti papan jadwal bandara. */
export function SplitFlap({ value, className = "" }: { value: string; className?: string }) {
  const chars = [...value];
  return (
    <span className={`lk-flap-wrap ${className}`}>
      <span className="sr-only">{value}</span>
      {chars.map((ch, i) => (
        <span key={`${chars.length - i}-${ch}`} className="lk-flap" aria-hidden="true" style={{ "--i": i } as CSSProperties}>
          {ch}
        </span>
      ))}
    </span>
  );
}

/** Letter drop: huruf jatuh satu per satu (per kata tetap utuh agar tidak patah baris). */
export function LetterDrop({ text, className = "" }: { text: string; className?: string }) {
  let idx = 0;
  const words = text.split(" ");
  return (
    <span key={text} className={className}>
      <span className="sr-only">{text}</span>
      {words.map((word, wi) => (
        <span key={`${word}-${wi}`} aria-hidden="true">
          <span className="inline-block whitespace-nowrap">
            {[...word].map((ch) => {
              const i = idx++;
              return (
                <span key={i} className="lk-drop" style={{ "--i": i } as CSSProperties}>
                  {ch}
                </span>
              );
            })}
          </span>
          {wi < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

/** Split reveal: dua belahan teks (atas & bawah) bertemu saat masuk layar, sekali saja. */
export function SplitReveal({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    // Cadangan: jangan sampai judul tetap tersembunyi.
    const t = window.setTimeout(() => setShown(true), 2500);
    return () => {
      io.disconnect();
      window.clearTimeout(t);
    };
  }, []);
  return (
    <span ref={ref} className={`lk-split ${shown ? "is-in" : ""} ${className}`}>
      <span className="lk-split-a">{text}</span>
      <span className="lk-split-b" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}

/** Glitch: getar warna singkat (2×) untuk pesan kesalahan; diulang tiap pesan baru. */
export function GlitchText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span key={text} className={`lk-glitch ${className}`} data-text={text}>
      {text}
    </span>
  );
}
