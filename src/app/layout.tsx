import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LinkKas — Pencatatan Transaksi & Keuntungan Multi-Gerai BRILink",
  description:
    "Aplikasi web mobile-first untuk pencatatan transaksi harian, pengeluaran operasional, persetujuan pembatalan, dan laporan keuntungan bersih multi-gerai BRILink.",
};

const themeInitScript = `try{var s=localStorage.getItem("linkkas-color-scheme");document.querySelector('meta[name="color-scheme"]').content=s==="light"||s==="dark"?s:"light dark";}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=Spline+Sans+Mono:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
