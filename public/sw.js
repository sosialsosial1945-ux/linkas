// LinKas PWA Service Worker
// Hanya men-cache aset statis ringan (ikon/logo/manifest).
// DILARANG keras men-cache respons `/api/` agar angka kas & sesi tidak pernah usang atau bocor.
const CACHE_NAME = "linkas-shell-v1";
const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/brand/linkas-icon-192.png",
  "/brand/linkas-icon-512.png",
  "/brand/linkas-logo-banner.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Jangan pernah intercept atau cache endpoint API transaksi / auth / laporan
  if (url.pathname.startsWith("/api/")) return;

  // Cache-first untuk aset statis brand & ilustrasi
  if (
    url.pathname.startsWith("/brand/") ||
    url.pathname.startsWith("/illustrations/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/apple-touch-icon.png"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // Network-first untuk halaman navigasi agar selalu sinkron dengan server
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match(request).then((c) => c || Response.error()))
    );
  }
});
