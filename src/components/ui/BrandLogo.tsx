import Image from "next/image";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  priority?: boolean;
}

const SIZE_MAP = {
  sm: { width: 108, height: 45, className: "h-9 w-auto" },
  md: { width: 144, height: 60, className: "h-11 w-auto" },
  lg: { width: 204, height: 85, className: "h-16 w-auto" },
} as const;

/**
 * Logo resmi LinKas (versi horizontal bersih dengan bingkai krem hangat agar tetap tajam di Mode Gelap).
 */
export function BrandLogo({ size = "md", priority = false }: BrandLogoProps) {
  const cfg = SIZE_MAP[size];
  return (
    <span
      className="inline-flex items-center rounded-xl border px-2 py-1"
      style={{
        backgroundColor: "#F6F0E4",
        borderColor: "var(--border-subtle)",
      }}
    >
      <Image
        src="/brand/linkas-logo-banner.webp"
        alt="LinKas"
        width={cfg.width}
        height={cfg.height}
        className={`${cfg.className} object-contain`}
        priority={priority}
      />
    </span>
  );
}
