# Multi-stage hardened Dockerfile untuk produksi Next.js standalone (docs/09 bagian 1.2)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Versi build (SHA commit dari CI) untuk deteksi update PWA di klien
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Fake Code: pastikan tidak ada source map yang ikut ke image/diserve publik
RUN npm run build \
  && find .next/static .next/standalone public -name '*.map' -type f -delete \
  && node scripts/check-no-public-sourcemaps.mjs .next/static public

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Non-root user untuk meminimalkan dampak jika terjadi kompromi proses Node
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/v1/health" | grep -q '"ok"' || exit 1

CMD ["node", "server.js"]
