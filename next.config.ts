import { execSync } from "node:child_process";
import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const isProd = process.env.NODE_ENV === "production";

/**
 * Versi build yang ditanam ke bundle klien & server (`NEXT_PUBLIC_APP_VERSION`).
 * Di CI/Docker diisi dari `APP_VERSION` (= SHA commit); lokal memakai SHA git;
 * fallback stempel waktu. Dipakai `PwaRegistrar` untuk mendeteksi versi baru
 * lewat `/app-version` dan memuat ulang aplikasi yang sudah terpasang (PWA).
 */
function resolveAppVersion(): string {
  const fromEnv = process.env.APP_VERSION?.trim();
  if (fromEnv) return fromEnv;
  try {
    return execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return `local-${Date.now().toString(36)}`;
  }
}
const appVersion = resolveAppVersion();

const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js App Router membutuhkan inline hydration script; 'unsafe-eval' hanya untuk dev HMR
  isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://*.ingest.sentry.io https://*.ingest.de.sentry.io",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  // Single-VPS Node deployment (docs/09 bagian 1.2)
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
  },
  // Kunci root workspace ke folder proyek. Tanpa ini Next bisa memilih
  // lockfile lain di luar proyek (misal di home directory) sebagai root,
  // lalu output standalone bersarang salah path dan build gagal.
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  // Fake Code (level cepat): source map browser TIDAK pernah diserve publik di
  // production, jadi bundle tidak bisa dibalik ke sumber asli lewat DevTools.
  // Next 15 selalu minify + mangle bundle production (SWC); dev tidak tersentuh.
  productionBrowserSourceMaps: false,
  compiler: {
    // Buang console.log/info/debug dari bundle production (error & warn tetap).
    removeConsole: isProd ? { exclude: ["error", "warn"] } : false,
  },
  serverExternalPackages: [
    "pino",
    "ioredis",
    "pg",
    "@sentry/node",
    "@opentelemetry/api",
    "@opentelemetry/sdk-node",
    "@opentelemetry/sdk-logs",
    "@opentelemetry/sdk-metrics",
    "@opentelemetry/instrumentation-http",
    "@opentelemetry/instrumentation-pg",
    "@opentelemetry/exporter-trace-otlp-proto",
    "@opentelemetry/exporter-metrics-otlp-proto",
    "@opentelemetry/exporter-logs-otlp-proto",
  ],
  images: {
    formats: ["image/webp"],
  },
  async headers() {
    const baseHeaders = [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(self), microphone=(), geolocation=()",
      },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      ...(isProd
        ? [
            {
              key: "Strict-Transport-Security",
              value: "max-age=31536000; includeSubDomains",
            },
          ]
        : []),
    ];

    return [
      {
        source: "/(.*)",
        headers: baseHeaders,
      },
      {
        source: "/api/(.*)",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
      {
        source: "/app-version",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
    ];
  },
};

/**
 * Sentry (paket gratis): hanya dipakai untuk error browser + unggah source map
 * PRIVAT. Source map dibuat sebagai `hidden-source-map` (tanpa komentar
 * `sourceMappingURL`), diunggah ke Sentry, lalu DIHAPUS dari `.next/static`
 * sehingga tidak pernah diserve publik. Tanpa `SENTRY_AUTH_TOKEN` saat build,
 * source map tidak dibuat sama sekali. Server tetap memakai `@sentry/node`
 * (lihat `src/lib/observability/sentry.ts`), jadi auto-instrument server dimatikan.
 */
const sentryUploadEnabled = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  release: { name: appVersion },
  sourcemaps: {
    disable: !sentryUploadEnabled,
    deleteSourcemapsAfterUpload: true,
  },
  widenClientFileUpload: false,
  buildTimeInstrumentation: false,
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
  webpack: {
    autoInstrumentServerFunctions: false,
    autoInstrumentMiddleware: false,
    autoInstrumentAppDirectory: false,
  },
});
