/**
 * Sentry browser (paket gratis) — hanya error, tanpa tracing/replay supaya
 * hemat kuota & tidak merekam layar pengguna (UU PDP).
 * Aktif hanya bila `NEXT_PUBLIC_SENTRY_DSN` diisi saat build. SDK dimuat
 * lazy (chunk terpisah) agar First Load JS HP kasir tidak membengkak.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

async function initSentryBrowser(dsn: string): Promise<void> {
  const [Sentry, { scrubObjectPii, scrubStringSecrets }] = await Promise.all([
    import("@sentry/nextjs"),
    import("@/lib/observability/pii"),
  ]);
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_APP_VERSION,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    beforeBreadcrumb(crumb) {
      // URL fetch/XHR bisa membawa query sensitif; buang isi body/console.
      if (crumb.category === "console") return null;
      if (crumb.message) crumb.message = scrubStringSecrets(crumb.message);
      if (crumb.data) crumb.data = scrubObjectPii(crumb.data);
      return crumb;
    },
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        if (typeof event.request.query_string === "string") {
          event.request.query_string = scrubStringSecrets(event.request.query_string);
        }
      }
      if (event.user) event.user = { id: event.user.id };
      if (event.extra) event.extra = scrubObjectPii(event.extra);
      if (event.message) event.message = scrubStringSecrets(event.message);
      event.exception?.values?.forEach((ex) => {
        if (ex.value) ex.value = scrubStringSecrets(ex.value);
      });
      return event;
    },
  });
}

if (dsn) {
  const start = () => void initSentryBrowser(dsn);
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    window.requestIdleCallback(start, { timeout: 3000 });
  } else {
    setTimeout(start, 0);
  }
}
