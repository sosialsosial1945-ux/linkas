import { describe, expect, it } from "vitest";

const E2E_ENABLED = process.env.RUN_E2E_TESTS === "1";
const BASE_URL = (process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000").replace(
  /\/$/,
  ""
);

interface ApiResponse<T = Record<string, unknown>> {
  status: number;
  headers: Headers;
  json: T | null;
  text: string;
}

async function req<T = Record<string, unknown>>(
  path: string,
  opts: RequestInit = {}
): Promise<ApiResponse<T>> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      origin: BASE_URL,
      ...(opts.body ? { "content-type": "application/json" } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: T | null = null;
  try {
    json = JSON.parse(text) as T;
  } catch {
    // Non-JSON response (HTML / CSV)
  }
  return { status: res.status, headers: res.headers, json, text };
}

function extractSessionCookie(headers: Headers): string {
  const raw = headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}

describe.runIf(E2E_ENABLED)(
  "LinkKas Full-Stack E2E Critical Flows (Next.js -> Rust API -> Neon DB)",
  () => {
    it("verifies all 10 end-to-end flows: UI, security lockdown, login, tx+idempotency, anti-IDOR, void approval, dashboard, AI insights, CSV export, logout", async () => {
      // 1. UI pages & minimal hardened health endpoint
      for (const page of ["/login", "/kasir", "/owner/dashboard"]) {
        const res = await req(page);
        expect(res.status, `UI page ${page} harus 200`).toBe(200);
      }

      const health = await req<{
        status: string;
        timestamp: string;
        database?: unknown;
        runtime?: unknown;
      }>("/api/v1/health");
      expect(health.status).toBe(200);
      expect(health.json?.status).toBe("ok");
      expect(typeof health.json?.timestamp).toBe("string");
      expect(health.json?.database).toBeUndefined();
      expect(health.json?.runtime).toBeUndefined();

      // 2. Internal metrics/log endpoints blocked 404
      for (const blocked of [
        "/metrics",
        "/api/metrics",
        "/api/v1/metrics",
        "/logs",
        "/api/logs",
        "/api/v1/logs",
      ]) {
        const res = await req(blocked);
        expect(res.status, `Endpoint internal ${blocked} harus 404`).toBe(404);
      }

      // 3. Login Pegawai (lowercase auto-uppercase TC-002)
      const staffLogin = await req<{
        data: {
          user: { userCode: string; outletId: string; role: string };
          redirectTo: string;
        };
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ userCode: "peg-g1-01", secret: "123456" }),
      });
      expect(staffLogin.status).toBe(200);
      const staffCookie = extractSessionCookie(staffLogin.headers);
      expect(staffCookie.startsWith("linkkas_session=")).toBe(true);
      expect(staffLogin.json?.data.user.userCode).toBe("PEG-G1-01");
      expect(staffLogin.json?.data.redirectTo).toBe("/kasir");
      const staffOutletId = staffLogin.json?.data.user.outletId;
      expect(staffOutletId).toBeTruthy();

      // 4. Katalog & Quote tarif otomatis (BR-01)
      const products = await req<{
        data: Array<{ id: string; code: string }>;
      }>("/api/v1/products", {
        headers: { cookie: staffCookie },
      });
      expect(products.status).toBe(200);
      expect((products.json?.data.length ?? 0) >= 15).toBe(true);
      const tarik = products.json?.data.find((p) => p.code === "TARIK_TUNAI");
      expect(tarik).toBeDefined();
      if (!tarik) return;

      const quote = await req<{ data: { profitAmount: number } }>(
        `/api/v1/profit-rules/quote?productId=${tarik.id}&amount=1000000`,
        { headers: { cookie: staffCookie } }
      );
      expect(quote.status).toBe(200);
      expect((quote.json?.data.profitAmount ?? 0) > 0).toBe(true);

      // 5. Catat Transaksi + Idempotency-Key anti-dobel (BR-02, BR-13)
      const idemKey = `e2e-vitest-${Date.now()}`;
      const txPayload = JSON.stringify({
        productId: tarik.id,
        channel: "EDC_FISIK",
        paymentMethod: "DEBIT_EDC",
        principalAmount: 1_000_000,
        referenceNo: "E2E9901",
        note: "Uji E2E Vitest full-stack",
      });
      const tx1 = await req<{
        data: { id: string; txNumber: string; status: string; totalAmount: number };
      }>("/api/v1/transactions", {
        method: "POST",
        headers: { cookie: staffCookie, "idempotency-key": idemKey },
        body: txPayload,
      });
      expect([200, 201]).toContain(tx1.status);
      expect(tx1.json?.data.status).toBe("POSTED");
      const txId = tx1.json?.data.id;
      expect(txId).toBeTruthy();

      const tx2 = await req<{ data: { id: string } }>("/api/v1/transactions", {
        method: "POST",
        headers: { cookie: staffCookie, "idempotency-key": idemKey },
        body: txPayload,
      });
      expect(tx2.json?.data.id).toBe(txId);

      // 6. RBAC & Anti-IDOR (BR-10, US-007)
      const staffOwnerDash = await req("/api/v1/reports/dashboard", {
        headers: { cookie: staffCookie },
      });
      expect(staffOwnerDash.status).toBe(403);

      const staffCrossOutlet = await req<{
        data: Array<{ outletId: string }>;
      }>(
        "/api/v1/transactions?outletId=00000000-0000-0000-0000-000000000000",
        { headers: { cookie: staffCookie } }
      );
      expect(staffCrossOutlet.status).toBe(200);
      expect(
        staffCrossOutlet.json?.data.every((t) => t.outletId === staffOutletId)
      ).toBe(true);

      // 7. Ajukan Batal (PENDING_VOID) & Pegawai ditolak approve sendiri (BR-08, BR-10)
      const voidReq = await req<{
        data: { status: string; voidRequestId: string };
      }>(`/api/v1/transactions/${txId}/request-void`, {
        method: "POST",
        headers: { cookie: staffCookie },
        body: JSON.stringify({ reason: "Uji E2E salah ketik nominal" }),
      });
      expect([200, 201]).toContain(voidReq.status);
      expect(voidReq.json?.data.status).toBe("PENDING_VOID");
      const voidRequestId = voidReq.json?.data.voidRequestId;
      expect(voidRequestId).toBeTruthy();

      const selfApprove = await req(
        `/api/v1/void-requests/${voidRequestId}/decision`,
        {
          method: "POST",
          headers: { cookie: staffCookie },
          body: JSON.stringify({ decision: "APPROVE" }),
        }
      );
      expect(selfApprove.status).toBe(403);

      // 8. Login Owner -> Approve Batal (VOIDED permanen) + Tolak ubah ulang (409)
      const ownerLogin = await req<{
        data: { redirectTo: string };
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({
          userCode: "OWN-01",
          secret: "ownerlinkkas2026",
        }),
      });
      expect(ownerLogin.status).toBe(200);
      const ownerCookie = extractSessionCookie(ownerLogin.headers);
      expect(ownerCookie.startsWith("linkkas_session=")).toBe(true);
      expect(ownerLogin.json?.data.redirectTo).toBe("/owner/dashboard");

      const approve = await req<{ data: { newTransactionStatus: string } }>(
        `/api/v1/void-requests/${voidRequestId}/decision`,
        {
          method: "POST",
          headers: { cookie: ownerCookie },
          body: JSON.stringify({
            decision: "APPROVE",
            ownerNote: "Disetujui uji E2E",
          }),
        }
      );
      expect(approve.status).toBe(200);
      expect(approve.json?.data.newTransactionStatus).toBe("VOIDED");

      const immutableCheck = await req(
        `/api/v1/void-requests/${voidRequestId}/decision`,
        {
          method: "POST",
          headers: { cookie: ownerCookie },
          body: JSON.stringify({ decision: "REJECT" }),
        }
      );
      expect(immutableCheck.status).toBe(409);

      // 9. Dashboard Owner, AI Insights (BR-14), Audit Logs, & CSV Export
      const dashboard = await req<{ data: Record<string, unknown> }>(
        "/api/v1/reports/dashboard",
        { headers: { cookie: ownerCookie } }
      );
      expect(dashboard.status).toBe(200);
      expect(dashboard.json?.data).toBeDefined();

      const ai = await req<{ data: { source: string } }>("/api/v1/ai/insights", {
        headers: { cookie: ownerCookie },
      });
      expect(ai.status).toBe(200);
      expect(["AI_ENHANCED", "DETERMINISTIC_FALLBACK"]).toContain(
        ai.json?.data.source
      );

      const audit = await req<{ data: unknown[] }>(
        "/api/v1/audit-logs?pageSize=5",
        { headers: { cookie: ownerCookie } }
      );
      expect(audit.status).toBe(200);
      expect((audit.json?.data.length ?? 0) > 0).toBe(true);

      const csv = await req("/api/v1/exports/report?type=transactions", {
        headers: { cookie: ownerCookie },
      });
      expect(csv.status).toBe(200);
      expect(csv.headers.get("content-type")).toContain("text/csv");
      expect(csv.text).toContain("No Transaksi,Tanggal Bisnis");
      expect(csv.text).toContain(tx1.json?.data.txNumber ?? "");

      // 10. Logout & verifikasi sesi tercabut (401)
      const logout = await req("/api/v1/auth/logout", {
        method: "POST",
        headers: { cookie: ownerCookie },
      });
      expect(logout.status).toBe(200);

      const afterLogout = await req("/api/v1/auth/me", {
        headers: { cookie: ownerCookie },
      });
      expect(afterLogout.status).toBe(401);
    }, 30_000);
  }
);
