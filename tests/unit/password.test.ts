import { describe, expect, it } from "vitest";
import {
  hashPassword,
  normalizeUserCode,
  verifyPassword,
} from "@/lib/auth/password";

describe("Hash PIN & password (BR-15)", () => {
  it("membuat hash berformat scrypt dan tidak menyimpan nilai asli", async () => {
    const hash = await hashPassword("123456");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("123456");
    expect(hash.split("$")).toHaveLength(6);
  });

  it("menghasilkan salt berbeda untuk input yang sama", async () => {
    const a = await hashPassword("123456");
    const b = await hashPassword("123456");
    expect(a).not.toBe(b);
  });

  it("memverifikasi PIN yang benar dan menolak yang salah", async () => {
    const hash = await hashPassword("123456");
    await expect(verifyPassword("123456", hash)).resolves.toBe(true);
    await expect(verifyPassword("123457", hash)).resolves.toBe(false);
    await expect(verifyPassword("", hash)).resolves.toBe(false);
  });

  it("menolak hash yang rusak tanpa melempar error", async () => {
    await expect(verifyPassword("123456", "bukan-hash")).resolves.toBe(false);
    await expect(verifyPassword("123456", "scrypt$a$b$c$d$e")).resolves.toBe(
      false
    );
  });

  it("menormalkan kode login jadi uppercase dan ter-trim", () => {
    expect(normalizeUserCode("  peg-g1-01 ")).toBe("PEG-G1-01");
    expect(normalizeUserCode("own-01")).toBe("OWN-01");
  });
});
