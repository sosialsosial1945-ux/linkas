import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "LinKas — Catatan Transaksi Multi-Gerai BRILink",
    short_name: "LinKas",
    description:
      "Aplikasi pencatatan transaksi harian, pengeluaran operasional, persetujuan pembatalan, dan laporan keuntungan bersih multi-gerai BRILink.",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#F5F2EB",
    theme_color: "#166534",
    lang: "id",
    categories: ["business", "finance"],
    icons: [
      {
        src: "/brand/linkas-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/linkas-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/brand/linkas-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/linkas-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
