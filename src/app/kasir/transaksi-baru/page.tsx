import { redirect } from "next/navigation";

/** Route lama `/kasir/transaksi-baru` → beranda kasir dengan sheet transaksi terbuka. */
export default function KasirTransaksiBaruRedirect() {
  redirect("/kasir?catat=1");
}
