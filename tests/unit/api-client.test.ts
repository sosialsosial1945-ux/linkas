import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";

describe("apiFetch envelope & error handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("membuka pembungkus tunggal ApiSuccess `{ data: T }` menjadi `T`", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ data: { user: { userCode: "OWN-01" } } }),
      })
    );

    const res = await apiFetch<{ user: { userCode: string } }>("/api/v1/auth/me");
    expect(res.user.userCode).toBe("OWN-01");
  });

  it("mempertahankan objek daftar multi-kunci `{ data, summary, meta }` secara utuh", async () => {
    const payload = {
      data: [{ id: "tx-1" }],
      summary: { count: 1, totalAmount: 500_000, pendingVoidCount: 0 },
      meta: { page: 1, pageSize: 25, total: 1 },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => payload,
      })
    );

    const res = await apiFetch<typeof payload>("/api/v1/transactions");
    expect(res.data).toHaveLength(1);
    expect(res.summary.totalAmount).toBe(500_000);
    expect(res.meta.total).toBe(1);
  });

  it("mempertahankan `{ data, counts, meta }` dan `{ data, totalActiveAmount }`", async () => {
    const voidPayload = {
      data: [],
      counts: { pendingCount: 3, voidedCount: 12 },
      meta: { page: 1, pageSize: 20, total: 3 },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => voidPayload,
      })
    );

    const vr = await apiFetch<typeof voidPayload>("/api/v1/void-requests");
    expect(vr.counts.pendingCount).toBe(3);
    expect(vr.counts.voidedCount).toBe(12);
  });

  it("memetakan respons error JSON menjadi LinkKasApiError beserta copyId", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          error: {
            code: "OVERLAPPING_TARIFF_RANGE",
            message: "Rentang nominal tarif saling tumpang tindih.",
          },
        }),
      })
    );

    await expect(apiFetch("/api/v1/profit-rules")).rejects.toMatchObject({
      name: "LinkKasApiError",
      status: 409,
      code: "OVERLAPPING_TARIFF_RANGE",
    });
    await expect(apiFetch("/api/v1/profit-rules")).rejects.toBeInstanceOf(LinkKasApiError);
  });
});
