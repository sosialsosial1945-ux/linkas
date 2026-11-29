import Image from "next/image";

interface LinkasBrandLogoProps {
  variant?: "banner" | "icon";
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  priority?: boolean;
}

/** Logo LinKas versi prototype RapiUI (banner horizontal atau ikon berbingkai krem). */
export function LinkasBrandLogo({
  variant = "banner",
  size = "md",
  className = "",
  priority = false,
}: LinkasBrandLogoProps) {
  if (variant === "banner") {
    const heightClass =
      size === "xl" ? "h-[88px]" : size === "lg" ? "h-14" : size === "sm" ? "h-8" : "h-11";
    return (
      <Image
        src="/assets/linkas/logo-banner.png"
        alt="LinKas — Pencatatan Transaksi Multi-Gerai BRILink"
        width={799}
        height={312}
        priority={priority}
        className={`${heightClass} w-auto select-none object-contain dark:drop-shadow-[0_2px_10px_rgba(43,140,230,0.28)] ${className}`}
      />
    );
  }

  const dimClass =
    size === "xl"
      ? "w-20 h-20 rounded-2xl p-2"
      : size === "lg"
        ? "w-14 h-14 rounded-2xl p-1.5"
        : size === "sm"
          ? "w-9 h-9 rounded-xl p-1"
          : "w-11 h-11 rounded-2xl p-1.5";

  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center overflow-hidden border border-[#00529C]/15 bg-gradient-to-br from-[#FBF9F4] to-[#ECE7DC] shadow-2xs transition-colors duration-200 dark:border-[#2B8CE6]/30 dark:from-[#182B47] dark:to-[#0F1B30] ${dimClass} ${className}`}
    >
      <Image
        src="/assets/linkas/logo-icon.png"
        alt="Ikon LinKas"
        width={362}
        height={415}
        priority={priority}
        className="h-full w-full object-contain"
      />
    </span>
  );
}

interface LinkasIllustrationProps {
  name: "verifikasi-pin" | "belum-ada-transaksi";
  alt: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** Ilustrasi maskot EDC dalam bingkai krem (teks label tetap dirender HTML). */
export function LinkasIllustration({
  name,
  alt,
  size = "md",
  className = "",
}: LinkasIllustrationProps) {
  const sizeClass =
    size === "lg"
      ? "w-32 h-28 rounded-2xl p-2.5"
      : size === "sm"
        ? "w-16 h-16 rounded-2xl p-1.5"
        : "w-24 h-22 rounded-2xl p-2";

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[#00529C]/10 bg-gradient-to-br from-[#F5F1E8] to-[#FBF9F5] transition-colors duration-200 dark:border-[#2B8CE6]/25 dark:from-[#162742] dark:to-[#0E192D] ${sizeClass} ${className}`}
    >
      <Image
        src={`/assets/linkas/${name}.png`}
        alt={alt}
        width={218}
        height={171}
        loading="lazy"
        className="h-full w-full select-none object-contain drop-shadow-[0_2px_4px_rgba(15,23,42,0.12)] dark:drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
      />
    </div>
  );
}
