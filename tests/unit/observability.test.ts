import { describe, expect, it } from "vitest";
import {
  buildLogPayload,
  isForbiddenPiiKey,
  sanitizeAttributes,
  scrubObjectPii,
  withDomainSpan,
} from "@/lib/observability";

describe("Observability & PII Protection (T-019)", () => {
  it("detects and strips forbidden PII span attributes (UU PDP)", () => {
    expect(isForbiddenPiiKey("user.pin")).toBe(true);
    expect(isForbiddenPiiKey("customer.card_number")).toBe(true);
    expect(isForbiddenPiiKey("http.request.header.authorization")).toBe(true);
    expect(isForbiddenPiiKey("outlet.id")).toBe(false);

    const safe = sanitizeAttributes({
      "outlet.id": "G1",
      "product.code": "TARIK_TUNAI",
      "user.pin": "123456",
      "customer.account_number": "123456789012345",
      "http.request.header.cookie": "sid=abc",
      emptyVal: undefined,
    });

    expect(safe).toEqual({
      "outlet.id": "G1",
      "product.code": "TARIK_TUNAI",
    });
  });

  it("redacts nested PII keys before structured logging", () => {
    const payload = buildLogPayload({
      outlet_id: "G1",
      domain: "order",
      pin: "654321",
      nested: {
        password: "secret-password",
        cardNumber: "4111-1111-1111-1111",
        safeField: "ok",
      },
    });

    expect(payload).toEqual({
      outlet_id: "G1",
      domain: "order",
      pin: "[REDACTED]",
      nested: {
        password: "[REDACTED]",
        cardNumber: "[REDACTED]",
        safeField: "ok",
      },
    });
  });

  it("scrubs arrays safely without mutating primitives", () => {
    expect(scrubObjectPii([{ secret: "abc", ok: 1 }])).toEqual([
      { secret: "[REDACTED]", ok: 1 },
    ]);
  });

  it("executes domain span helper and returns result or rethrows error", async () => {
    const val = await withDomainSpan(
      {
        domain: "order",
        name: "tx.create",
        attributes: { "outlet.id": "G1", "user.pin": "999999" },
      },
      async () => 42
    );
    expect(val).toBe(42);

    await expect(
      withDomainSpan({ domain: "payment", name: "void.decide" }, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
  });
});
