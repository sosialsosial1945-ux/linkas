export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const [{ initOtelServer }, { initSentryServer }, { startBackupStatusWatcher }] =
      await Promise.all([
        import("./lib/observability/otel"),
        import("./lib/observability/sentry"),
        import("./lib/observability/backup-status"),
      ]);
    initOtelServer();
    initSentryServer();
    // Laporkan bukti backup harian ke metrik (docs/09 bagian 1.4).
    startBackupStatusWatcher();
  }
}
