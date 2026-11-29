import type { ApiErrorPayload } from "@/types/api";

export class LinkKasApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly copyId?: string;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = "LinkKasApiError";
    this.status = status;
    this.code = payload.code;
    this.copyId = payload.copyId;
  }
}

interface FetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  idempotencyKey?: string;
}

/**
 * Helper panggilan REST API `/api/v1/*` (diteruskan Next.js rewrite ke Rust Axum `:8080`).
 * Selalu mengirim cookie sesi HttpOnly (`credentials: "include"`) dan memetakan error katalog `CP-xxx`.
 */
export async function apiFetch<T>(
  path: string,
  options: FetchOptions = {}
): Promise<T> {
  const { body, idempotencyKey, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  reqHeaders.set("Accept", "application/json");
  if (body !== undefined) {
    reqHeaders.set("Content-Type", "application/json");
  }
  if (idempotencyKey) {
    reqHeaders.set("Idempotency-Key", idempotencyKey);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      headers: reqHeaders,
      credentials: "include",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new LinkKasApiError(0, {
      code: "NETWORK_OFFLINE",
      message:
        "Koneksi internet Anda terputus. Cek sinyal dulu sebelum menyimpan, ya.",
      copyId: "CP-021",
    });
  }

  const json = await response.json().catch(() => null);

  if (!response.ok) {
    const errPayload: ApiErrorPayload = json?.error ?? {
      code: response.status >= 500 ? "INTERNAL_ERROR" : "REQUEST_FAILED",
      message:
        "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya.",
      copyId: "CP-020",
    };
    throw new LinkKasApiError(response.status, errPayload);
  }

  // `ApiSuccess<T>` membungkus payload tunggal sebagai `{ data: T }` (tepat 1 kunci).
  // Endpoint daftar kaya (`transactions`, `void-requests`, `expenses`, `receivables`, `audit-logs`)
  // mengembalikan objek multi-kunci `{ data, summary/counts/meta/totalActiveAmount }` secara utuh.
  if (
    json &&
    typeof json === "object" &&
    !Array.isArray(json) &&
    "data" in json &&
    Object.keys(json).length === 1
  ) {
    return (json as { data: T }).data;
  }

  return json as T;
}

/**
 * Mengunduh berkas laporan CSV terautentikasi dari endpoint `/api/v1/exports/report`
 * sambil meneruskan cookie sesi dan memetakan pesan error katalog (misal `CP-018` data kosong).
 */
export async function downloadCsvExport(
  path: string,
  fallbackFilename: string
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "text/csv, application/json" },
    });
  } catch {
    throw new LinkKasApiError(0, {
      code: "NETWORK_OFFLINE",
      message:
        "Koneksi internet Anda terputus. Cek sinyal dulu sebelum mengunduh laporan, ya.",
      copyId: "CP-021",
    });
  }

  if (!response.ok) {
    const json = await response.json().catch(() => null);
    const errPayload: ApiErrorPayload = json?.error ?? {
      code: response.status >= 500 ? "INTERNAL_ERROR" : "EXPORT_FAILED",
      message:
        "Gagal mengunduh laporan CSV. Muat ulang halaman atau coba lagi nanti, ya.",
      copyId: "CP-020",
    };
    throw new LinkKasApiError(response.status, errPayload);
  }

  const disp = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/i.exec(disp);
  const filename = match?.[1] ?? fallbackFilename;

  const blob = await response.blob();
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

  return filename;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `lk-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}
