import { formatRupiah, formatWibDate, formatWibTime } from "@/lib/utils";
import type { PaymentMethod, TransactionDto, TxChannel } from "@/types/api";

const CHANNEL_LABEL: Record<TxChannel, string> = {
  EDC_FISIK: "EDC Fisik BRI",
  BRILINK_MOBILE: "BRILink Mobile",
  LAINNYA: "Lainnya",
};

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer Bank",
  QRIS: "QRIS",
  DEBIT_EDC: "Debit EDC",
};

/**
 * Normalisasi nomor WhatsApp Indonesia murni di sisi browser (TIDAK pernah dikirim ke server/DB — UU PDP).
 * Contoh: `0812-3456-7890` -> `6281234567890`, `+62 812...` -> `62812...`.
 */
export function normalizeIndonesianWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("8")) return `62${digits}`;
  return digits;
}

/**
 * Membangun teks bukti transaksi digital yang rapi, ramah, dan patuh UX Copy (`Rp` tanpa spasi, WIB)
 * serta bebas nomor rekening/kartu penuh pelanggan.
 */
export function buildReceiptText(tx: TransactionDto): string {
  const lines = [
    `*BUKTI TRANSAKSI — ${tx.outletName}*`,
    `Dicatat via LinKas`,
    `--------------------------------`,
    `No. Struk   : ${tx.txNumber}`,
    `Tanggal     : ${formatWibDate(tx.businessDate)}, ${formatWibTime(tx.createdAt)}`,
    `Layanan     : ${tx.productName}`,
    `Kanal       : ${CHANNEL_LABEL[tx.channel]}`,
    `Pembayaran  : ${PAYMENT_LABEL[tx.paymentMethod]}`,
    `Nominal     : ${formatRupiah(tx.principalAmount)}`,
    `Biaya Admin : ${formatRupiah(tx.profitAmount)}`,
    `*Total      : ${formatRupiah(tx.totalAmount)}*`,
  ];

  if (tx.referenceNo) {
    lines.push(`No. Ref     : ${tx.referenceNo}`);
  }
  if (tx.note) {
    lines.push(`Catatan     : ${tx.note}`);
  }

  lines.push(
    `--------------------------------`,
    `Terima kasih telah bertransaksi di ${tx.outletName}.`,
    `Simpan bukti ini sebagai referensi transaksi Anda.`
  );

  return lines.join("\n");
}

/**
 * Membentuk URL `https://wa.me/...` untuk mengirim struk ke WhatsApp pelanggan.
 * Jika nomor dikosongkan, membuka pemilih kontak WhatsApp langsung.
 */
export function buildWhatsAppShareUrl(tx: TransactionDto, rawPhone?: string): string {
  const phone = rawPhone ? normalizeIndonesianWhatsAppPhone(rawPhone) : "";
  const encodedText = encodeURIComponent(buildReceiptText(tx));
  return phone
    ? `https://wa.me/${phone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}
