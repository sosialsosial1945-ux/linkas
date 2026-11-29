import type { ProductDto } from "@/types/api";

/**
 * Pemetaan produk BRILink ke ilustrasi maskot EDC hand-drawn resmi LinKas.
 */
export function mascotForProduct(product: Pick<ProductDto, "code" | "name" | "category">): string {
  const hay = `${product.code} ${product.name} ${product.category}`.toLowerCase();
  if (hay.includes("tarik")) return "/illustrations/tarik-tunai.webp";
  if (hay.includes("setor")) return "/illustrations/setor-tunai.webp";
  if (hay.includes("transfer") || hay.includes("tf")) return "/illustrations/transfer-antar-bank.webp";
  if (hay.includes("pln") || hay.includes("listrik") || hay.includes("token")) {
    return "/illustrations/bayar-tagihan-listrik.webp";
  }
  if (hay.includes("qris") || hay.includes("wallet") || hay.includes("dana") || hay.includes("ovo") || hay.includes("gopay") || hay.includes("shopeepay")) {
    return "/illustrations/scan-qris.webp";
  }
  if (hay.includes("angsuran") || hay.includes("cicil") || hay.includes("bpjs") || hay.includes("pdam")) {
    return "/illustrations/cetak-struk.webp";
  }
  return "/illustrations/catat-transaksi.webp";
}
