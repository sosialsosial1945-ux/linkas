export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const [{ initOtelServer }, { initSentryServer }] = await Promise.all([
      import("./lib/observability/otel"),
      import("./lib/observability/sentry"),
    ]);
    initOtelServer();
    initSentryServer();
  }
}
