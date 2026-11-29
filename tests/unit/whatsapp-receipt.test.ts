import { describe, expect, it } from "vitest";
import {
  buildReceiptText,
  buildWhatsAppShareUrl,
  normalizeIndonesianWhatsAppPhone,
} from "@/lib/whatsapp-receipt";
import type { TransactionDto } from "@/types/api";

const SAMPLE_TX: TransactionDto = {
  id: "tx-1",
  txNumber: "LK-20261129-DEMO01",
  outletId: "out-1",
  outletName: "BRILink Pasar Baru",
  userId: "usr-1",
  userCode: "PEG-G1-01",
  userName: "Siti Aminah",
  productId: "prod-1",
  productCode: "TARIK_TUNAI",
  productName: "Tarik Tunai",
  productCategory: "PERBANKAN",
  cashFlowDirection: "OUTFLOW",
  channel: "EDC_FISIK",
  paymentMethod: "DEBIT_EDC",
  principalAmount: 500_000,
  profitAmount: 10_000,
  costAmount: 0,
  totalAmount: 510_000,
  netProfit: 10_000,
  isProfitOverridden: false,
  provider: "BRI",
  referenceNo: "REF8821",
  note: "Struk EDC BRI",
  status: "POSTED",
  businessDate: "2026-11-29",
  createdAt: "2026-11-29T02:35:00.000Z",
  updatedAt: "2026-11-29T02:35:00.000Z",
};

describe("WhatsApp digital receipt helper", () => {
  it("menormalisasi nomor HP Indonesia menjadi format 62...", () => {
    expect(normalizeIndonesianWhatsAppPhone("0812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsAppPhone("+62 812 9999 0000")).toBe("6281299990000");
    expect(normalizeIndonesianWhatsAppPhone("81311223344")).toBe("6281311223344");
    expect(normalizeIndonesianWhatsAppPhone("")).toBe("");
  });

  it("memformat struk digital dengan Rp tanpa spasi, tanggal/jam WIB, dan tanpa PII sensitif", () => {
    const text = buildReceiptText(SAMPLE_TX);
    expect(text).toContain("BRILink Pasar Baru");
    expect(text).toContain("LK-20261129-DEMO01");
    expect(text).toContain("Rp500.000");
    expect(text).toContain("Rp10.000");
    expect(text).toContain("Rp510.000");
    expect(text).toContain("29 Nov 2026, 09:35 WIB");
    expect(text).toContain("REF8821");
    expect(text).not.toMatch(/Rp\s\d/);
  });

  it("membentuk tautan wa.me dengan atau tanpa nomor tujuan", () => {
    const withPhone = buildWhatsAppShareUrl(SAMPLE_TX, "0812-0000-1111");
    expect(withPhone.startsWith("https://wa.me/6281200001111?text=")).toBe(true);

    const withoutPhone = buildWhatsAppShareUrl(SAMPLE_TX);
    expect(withoutPhone.startsWith("https://wa.me/?text=")).toBe(true);
  });
});
