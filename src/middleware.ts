import { NextResponse, type NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BLOCKED_METHODS = new Set(["TRACE", "TRACK"]);

// Endpoint observability/internal tidak boleh pernah ter-publish ke publik
const BLOCKED_INTERNAL_PREFIXES = [
  "/metrics",
  "/api/metrics",
  "/api/v1/metrics",
  "/logs",
  "/api/logs",
  "/api/v1/logs",
  "/debug",
  "/api/debug",
  "/internal",
  "/api/internal",
];

const MAX_JSON_BODY_BYTES = 1 * 1024 * 1024; // 1 MB
const MAX_UPLOAD_BODY_BYTES = 6 * 1024 * 1024; // 6 MB (upload nota <= 5 MB + multipart overhead)

function isBlockedInternalPath(pathname: string): boolean {
  const normalized = pathname.toLowerCase();
  return BLOCKED_INTERNAL_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

function getAllowedOrigins(request: NextRequest): Set<string> {
  const allowed = new Set<string>();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto =
    request.headers.get("x-forwarded-proto") ??
    (request.nextUrl.protocol.replace(":", "") || "https");

  if (host) {
    allowed.add(`${proto}://${host}`);
  }

  const configured = process.env.ALLOWED_ORIGINS;
  if (configured) {
    for (const origin of configured.split(",")) {
      const trimmed = origin.trim();
      if (trimmed) allowed.add(trimmed);
    }
  }

  return allowed;
}

export function middleware(request: NextRequest) {
  const method = request.method.toUpperCase();

  if (BLOCKED_METHODS.has(method)) {
    return NextResponse.json(
      { error: { code: "METHOD_NOT_ALLOWED", message: "Metode tidak diizinkan." } },
      { status: 405 }
    );
  }

  const pathname = request.nextUrl.pathname;

  if (isBlockedInternalPath(pathname)) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (pathname.startsWith("/api/")) {
    // 1. Tolak payload berlebihan sebelum masuk route handler
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      const isUploadRoute = pathname.includes("/upload") || pathname.includes("/receipt");
      const maxBytes = isUploadRoute ? MAX_UPLOAD_BODY_BYTES : MAX_JSON_BODY_BYTES;
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return NextResponse.json(
          { error: { code: "PAYLOAD_TOO_LARGE", message: "Ukuran permintaan melebihi batas." } },
          { status: 413 }
        );
      }
    }

    // 2. Proteksi CSRF berbasis Origin pada request mutasi API
    if (MUTATING_METHODS.has(method)) {
      const origin = request.headers.get("origin");
      if (origin) {
        const allowedOrigins = getAllowedOrigins(request);
        if (!allowedOrigins.has(origin)) {
          return NextResponse.json(
            { error: { code: "FORBIDDEN_ORIGIN", message: "Asal permintaan tidak diizinkan." } },
            { status: 403 }
          );
        }
      }
    }
  }

  const response = NextResponse.next();
  // Dokumen HTML tidak boleh disajikan dari cache lama agar deploy baru langsung
  // terpakai oleh PWA yang sudah terpasang (aset berhash tetap immutable).
  if (request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html")) {
    response.headers.set("Cache-Control", "no-cache, must-revalidate");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|apple-touch-icon.png|manifest.webmanifest|sw.js|illustrations/|brand/).*)"],
};
