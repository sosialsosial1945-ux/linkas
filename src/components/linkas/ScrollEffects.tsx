"use client";

import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";

/**
 * Efek scroll ringan untuk dashboard LinKas (Kasir & Owner).
 *
 * Prinsip: hanya membantu orientasi, tidak pernah menahan scroll native.
 * - Semua deteksi memakai IntersectionObserver (state berubah hanya saat
 *   melewati ambang, bukan tiap frame).
 * - Tanpa library animasi; transisi CSS dimatikan oleh `motion-reduce:` /
 *   `prefers-reduced-motion: reduce`.
 * - Jangan membungkus navbar bawah dengan komponen yang memberi transform.
 */

/** Ringkasan kecil yang tampil di header sticky setelah kartu saldo terlewati. */
export interface HeaderPin {
  /** true = header solid + border + shadow + ringkasan tampil. */
  solid: boolean;
  summaryLabel?: string;
  summaryValue?: string;
}

/** Parallax dekorasi kartu saldo; default mati, aktifkan dengan NEXT_PUBLIC_ENABLE_PARALLAX=true. */
export const ENABLE_PARALLAX = process.env.NEXT_PUBLIC_ENABLE_PARALLAX === "true";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * `true` setelah elemen sentinel tergulir melewati tepi atas viewport
 * (dikurangi `topOffset`, mis. tinggi header sticky). Satu IntersectionObserver,
 * setState hanya saat status berubah.
 */
export function usePastTop(topOffset = 0): [(el: Element | null) => void, boolean] {
  const [past, setPast] = useState(false);
  // Callback ref: observer dipasang begitu elemen benar-benar ada di DOM
  // (shell bisa merender layar loading lebih dulu).
  const [el, setEl] = useState<Element | null>(null);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    // Area root diperluas jauh ke bawah: elemen di bawah layar tetap dihitung
    // "berpotongan", sehingga satu-satunya status tidak berpotongan adalah
    // "sudah lewat ke atas". Lompatan scroll (mis. bawah → atas) tetap memicu
    // perubahan status karena melintasi batas atas.
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        // Elemen yang tidak dirender (display:none, mis. tampilan desktop saat di HP)
        // melaporkan kotak nol; jangan anggap "sudah lewat".
        const r = entry.boundingClientRect;
        const rendered = r.width > 0 || r.height > 0 || r.top !== 0 || r.left !== 0;
        const next = rendered && !entry.isIntersecting;
        setPast((prev) => (prev === next ? prev : next));
      },
      { rootMargin: `-${topOffset}px 0px 1000000px 0px`, threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, topOffset]);
  return [setEl, past];
}

/**
 * Daftarkan status header sticky dari halaman (mis. setelah kartu saldo terlewati).
 * Mengembalikan ref sentinel yang diletakkan tepat di bawah kartu saldo.
 */
export function useHeaderPinSentinel(
  setHeaderPin: (pin: HeaderPin | null) => void,
  summaryLabel: string,
  summaryValue: string,
  topOffset = 64
): (el: Element | null) => void {
  const [ref, past] = usePastTop(topOffset);
  useEffect(() => {
    setHeaderPin({ solid: past, summaryLabel, summaryValue });
  }, [past, setHeaderPin, summaryLabel, summaryValue]);
  useEffect(() => () => setHeaderPin(null), [setHeaderPin]);
  return ref;
}

/**
 * Fade-in ringan (opacity 0→1, translateY 8px→0, 250ms) untuk section di bawah
 * lipatan, sekali saja. Konten yang sudah terlihat saat dibuka tidak dianimasikan.
 */
export function Reveal({
  as: Tag = "div",
  className = "",
  children,
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [phase, setPhase] = useState<"static" | "pending" | "shown">("static");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined" || prefersReducedMotion()) return;
    // Sudah terlihat saat halaman dibuka: biarkan apa adanya.
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setPhase("pending");
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPhase("shown");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const phaseClass = phase === "pending" ? "lk-reveal" : phase === "shown" ? "lk-reveal lk-reveal-in" : "";
  return (
    <Tag ref={ref} className={`${className} ${phaseClass}`.trim()}>
      {children}
    </Tag>
  );
}

/**
 * Dekorasi latar kartu saldo dengan parallax (≤ 0,2× kecepatan scroll, hanya
 * translate3d). Hanya aktif bila ENABLE_PARALLAX, tidak reduced motion, dan
 * lebar layar ≥ 360px. Teks & angka tidak pernah ikut bergerak.
 * Induknya wajib `relative isolate overflow-hidden`.
 */
export function ParallaxDecor({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !ENABLE_PARALLAX || prefersReducedMotion() || window.innerWidth < 360) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = Math.min(window.scrollY, 400) * 0.2;
      el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!ENABLE_PARALLAX) return null;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none absolute -top-16 -right-12 -z-10 h-48 w-48 rounded-full bg-white/12 blur-2xl ${className}`}
    />
  );
}
