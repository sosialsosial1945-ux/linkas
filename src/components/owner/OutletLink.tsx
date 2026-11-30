"use client";

import Link from "next/link";

/**
 * Nama/chip gerai yang membuka Detail Gerai. Klik/ketuk tidak diteruskan ke baris
 * induk (yang membuka struk), sehingga area tap nama gerai terpisah.
 */
export function OutletLink({ outletId, name, className = "" }: { outletId: string; name: string; className?: string }) {
  return (
    <Link
      href={`/owner/gerai/${outletId}`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={`relative z-[1] -my-1 inline-flex items-center rounded-md py-1 font-semibold text-[#00529C] underline-offset-2 hover:underline dark:text-[#60B2FF] ${className}`}
    >
      {name}
    </Link>
  );
}

/** Props untuk baris yang bisa diketuk tetapi memuat tautan di dalamnya. */
export function rowButtonProps(onActivate: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
