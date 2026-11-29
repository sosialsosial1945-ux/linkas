# Bagian 4 — UX, Information Architecture, UI Design System & Konten

> **Single Source of Truth** untuk struktur navigasi, desain antarmuka, komponen UI, state layar, glosarium, dan seluruh teks/copy UI (`CP-xxx`).

---

## 4.1 Information Architecture (Sitemap & Navigasi)

### Entry Point per Tipe User (1 Pintu Masuk)
- **`/login` (`SCR-01`)** → Halaman tunggal untuk semua user.
  - ID `OWNER` → auto-redirect ke **`/owner/dashboard` (`SCR-06`)**.
  - ID `STAFF` → auto-redirect ke **`/kasir` (`SCR-02`)**.

### Navigation Tree (Kedalaman Maksimal: 2 Level)
```text
/login (SCR-01) — Single-Entry Login
│
├── [Portal Pegawai — Bottom Navigation 3 Tab di HP]
│   ├── /kasir (SCR-02) ................ Beranda + 6–8 Tombol Produk Favorit + Ringkasan Hari Ini
│   │   └── /kasir/transaksi-baru (SCR-03) ... Form Input Cepat + Keypad 000 + Auto Keuntungan
│   ├── /kasir/riwayat (SCR-04) ........ Riwayat Transaksi Gerai + Ajukan Batal (+ Alasan)
│   └── /kasir/pengeluaran (SCR-05) .... Catat & Daftar Pengeluaran Operasional Kios
│
└── [Portal Owner — Sidebar di Desktop / Bottom Nav 5 Tab di HP]
    ├── /owner/dashboard (SCR-06) ...... Ringkasan: 3 Kartu KPI (Laba Bersih, Perputaran, Rincian Non-tunai/Tunai) + Tren Laba + Komposisi Produk/Provider + AI Business Insights
    ├── /owner/transaksi (SCR-07) ...... Transaksi: Kartu Per Gerai + Filter Multi-Dimensi (gerai, produk, provider, metode, status, cari) + Ekspor CSV
    ├── /owner/gerai-penjaga (SCR-11) .. Gerai & Penjaga: KPI gerai/penjaga, Daftar Penjaga (Reset PIN, Aktif/Nonaktif), Daftar Gerai (+ Tambah Gerai/Penjaga)
    ├── /owner/gerai/[id] (SCR-12) ..... Detail Gerai: alur hari ini (Buka kasir → Transaksi → Pengeluaran → Pengajuan batal → Rekap), rincian gerai, laba, komposisi layanan
    ├── /owner/pengeluaran (SCR-09) .... Pengeluaran & Piutang: Tab Pengeluaran & Laba (Gerai/Pusat, batalkan) | Tab Piutang (catat, pelunasan, jadikan kerugian)
    ├── /owner/pembatalan (SCR-08) ..... Transaksi Dibatalkan: Tab Menunggu (PENDING_VOID, Setujui/Tolak + Catatan Owner) | Tab Arsip Dibatalkan (VOIDED, read-only)
    └── /owner/pengaturan (SCR-10) ..... Pengaturan: Tarif & Simulasi (tabel tarif per rentang nominal, global/override) | Gerai | Akun Pegawai
```

### Deep Link
- `/owner/pembatalan?tab=pending` — Membuka langsung antrean approval pembatalan dari notifikasi/badge.
- `/owner/transaksi?outletId={id}&date={YYYY-MM-DD}` — Membuka detail transaksi untuk 1 gerai & tanggal spesifik saat Owner mengklik kartu gerai dari Dashboard.

---

## 4.2 User Flow & Titik Keluar Aplikasi

Diagram alur lengkap tersedia di [USER_FLOW.md](file:///Users/jimivisgun/Documents/BRILink/USER_FLOW.md).

### Titik Keluar dari Aplikasi (*External Touchpoints*)
1. **Saat transaksi berlangsung**: Pegawai tetap menjalankan transfer/tarik tunai di **Mesin EDC Fisik** atau **Aplikasi BRILink Mobile**, lalu segera mencatat hasilnya ke LinkKas (< 10 detik).
2. **Saat konfirmasi cepat Owner–Pegawai**: Jika Owner butuh klarifikasi alasan pembatalan yang meragukan, Owner menghubungi pegawai lewat WA/telepon sebelum menekan Approve/Reject.
3. **Saat arsip bulanan**: Owner mengunduh file `.xlsx`/`.csv` dari `SCR-07` / `SCR-09` untuk disimpan di Google Drive/laptop atau diserahkan ke akuntan.

---

## 4.3 Inventaris Layar (`SCR-01` s.d. `SCR-10`)

| ID | Nama Layar | Role | Story Terkait | Data yang Ditampilkan | Aksi Utama |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-01** | Single-Entry Login | Semua | `US-001` | Logo LinkKas, input ID User, input PIN/Password | Masuk (auto-route by role) |
| **SCR-02** | Beranda Kasir | `STAFF` | `US-002`, `US-003` | Nama gerai, ringkasan hari ini (jumlah trx, total cash, status tertahan), grid 6–8 produk favorit, tombol "Sama seperti tadi" | Tap produk favorit → `SCR-03`, cari produk lain, ulangi transaksi terakhir |
| **SCR-03** | Form Transaksi Cepat | `STAFF` | `US-002` | Produk terpilih, toggle Channel (`EDC Fisik` / `BRILink Mobile`), input nominal + keypad `000`, keuntungan auto-filled, total (`Nominal + Keuntungan`), pilihan metode bayar (`Cash`/`Transfer`/`QRIS`/`Debit`), catatan opsional | Simpan transaksi (1 klik), ubah keuntungan (jika perlu), batal kembali |
| **SCR-04** | Riwayat & Ajukan Batal | `STAFF` | `US-004` | Daftar transaksi gerai hari ini (badge status: Hijau Aktif, Kuning Menunggu Approval, Merah Dibatalkan), filter produk/status | Cari transaksi, klik **Ajukan Batal** → modal wajib isi alasan |
| **SCR-05** | Pengeluaran Kios | `STAFF` | `US-006` | Total pengeluaran kios hari ini, daftar pengeluaran | Tambah pengeluaran (kategori, nominal, catatan, foto nota opsional) |
| **SCR-06** | Dashboard Owner & AI Insights | `OWNER` | `US-007`, `US-008` | **4 Kartu Utama** (Keuntungan Bersih, Keuntungan Kotor, Total Perputaran/Cash, Pengeluaran), badge Antrean Approval, **Panel AI Business Insights** (gerai ramai/sepi, hari ramai/sepi, jam puncak, produk cuan, anomali), tabel perbandingan 6 gerai | Pilih rentang tanggal, klik gerai untuk drill-down ke `SCR-07`, klik badge approval ke `SCR-08` |
| **SCR-07** | Detail Gerai & Filter Transaksi | `OWNER` | `US-007`, `US-010` | Bar filter multi-dimensi (Gerai 1–6, Produk, Channel, Metode Bayar, Pegawai, Status, Tanggal), ringkasan subtotal terfilter, tabel transaksi terpaginasi | Terapkan/reset filter, klik baris untuk detail/audit, **Ekspor Excel/CSV** |
| **SCR-08** | Approval & Arsip Dibatalkan | `OWNER` | `US-005` | Tab **Menunggu Approval** (`PENDING_VOID`: alasan pegawai, nominal, untung, waktu) & Tab **Transaksi Dibatalkan** (`VOIDED` permanen anti-hapus) | **Approve Batal**, **Tolak Batal (+ catatan)**, filter & ekspor arsip batal |
| **SCR-09** | Pengeluaran & Laba Bersih (P&L) | `OWNER` | `US-006`, `US-010` | Rekap Keuntungan Kotor vs Pengeluaran per gerai & Pusat = Keuntungan Bersih, daftar pengeluaran + preview nota | Tambah pengeluaran gerai/pusat, void pengeluaran salah, ekspor P&L |
| **SCR-10** | Pengaturan Master & Audit | `OWNER` | `US-009` | Sub-tab: 6 Gerai, Akun Pegawai (ID & status), Katalog Produk, Tabel Tarif Keuntungan per rentang nominal, & Audit Log | Tambah/edit/nonaktifkan gerai, buat/reset PIN/nonaktifkan pegawai, atur tarif, lihat audit log |

---

## 4.4 UI Design System, Prototipe Interaktif & Paket Ilustrasi

### A. Prototipe UI/UX Interaktif & Arsitektur 4 Pilar (Anti-Slop)
Referensi visual utama LinkKas adalah **prototipe HTML/CSS/JS interaktif penuh** (bukan gambar statis generik) yang mengadopsi disiplin tata letak **APIMA** (adaptif penuh mobile + desktop, bebas tumpukan badge pill, ritme spasi 8px, mode Terang & Gelap), dengan **warna dan tipografi 100% khas LinkKas** serta **pola interaksi cepat ala ColabSpace**:

- **Prototipe Interaktif (Klik Langsung di Browser)**: [index.html](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/prototype/index.html) ([styles.css](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/prototype/styles.css), [app.js](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/prototype/app.js))
- **Mencakup seluruh 10 layar (`SCR-01`–`SCR-10`)**:
  1. **Single-Entry Login (`SCR-01`)** + tombol simulasi cepat `Pegawai · Gerai 1` & `Owner · 6 Gerai`.
  2. **Portal Pegawai Mobile (`SCR-02`–`05`)** dengan keypad `000`, auto-keuntungan, metode bayar 2×2, dan simulasi **Ajukan Batal → Hold Cash live** yang langsung masuk ke antrean Owner.
  3. **Portal Owner Desktop & Mobile (`SCR-06`–`10`)** dengan floating sidebar, Bento grid, 4 KPI tanpa pemotongan angka, AI Business Insights bergaya editorial, tabel responsif, Approval Batal + Arsip Permanen, P&L Pengeluaran, dan Audit Log live.
  4. **Mode Terang & Mode Gelap** berbasis `color-scheme: light dark` dan CSS `light-dark()`.

#### Interaksi Khas Ala ColabSpace
1. **Command Palette (`⌘K` / `Ctrl+K`)**: Lompat instan ke gerai 1–6, halaman Owner/Pegawai, ekspor CSV, atau ganti tema dengan navigasi panah dan `Enter`.
2. **Slide-Over Detail Inspector**: Klik baris transaksi mana pun untuk membuka panel rincian audit dari sisi kanan tanpa meninggalkan posisi scroll tabel.
3. **Sliding Pill Indicator**: Segmented control (`EDC Fisik | BRILink Mobile`, `Harian | Mingguan | Bulanan`, filter riwayat) memakai indikator pil bergeser halus (`cubic-bezier(0.22, 1, 0.36, 1)`).
4. **Same-Document View Transitions & Swipeable Mobile Drawer**: Perpindahan layar halus dengan fokus aksesibel dan drawer navigasi geser berbasis `scroll-snap` di layar HP Owner.

### B. Aset Ilustrasi Resmi — Maskot EDC Hand-Drawn (`docs/design-assets/illustrations/`)
Gaya ilustrasi utama LinkKas menggunakan **karakter maskot mesin EDC biru & pegawai gerai bergaya ilustrasi hangat (*warm hand-drawn editorial*)** yang ramah, membumi, dan selaras dengan persona *The Empowering Partner* (`4.7`).

- **Lembar master (`mascot-sheets/`)**:
  - [sheet-01-onboarding-notifikasi.jpg](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/illustrations/mascot-sheets/sheet-01-onboarding-notifikasi.jpg)
  - [sheet-02-transaksi-edc.jpg](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/illustrations/mascot-sheets/sheet-02-transaksi-edc.jpg)
  - [sheet-03-keuntungan-laporan.jpg](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/illustrations/mascot-sheets/sheet-03-keuntungan-laporan.jpg)
  - [sheet-04-error-pembatalan-empty.jpg](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/illustrations/mascot-sheets/sheet-04-error-pembatalan-empty.jpg)
  - [sheet-05-tarif-sistem-logout.jpg](file:///Users/jimivisgun/Documents/BRILink/docs/design-assets/illustrations/mascot-sheets/sheet-05-tarif-sistem-logout.jpg)
- **29 Aset Siap Pakai v1 (`mascot-sliced/*.webp`)**: Sudah dipotong bersih tanpa label teks bawaan dan mengecualikan ilustrasi v2 maupun panel yang memiliki simbol `€`/`₹` atau typo `"GUTUP"`.

#### Pemetaan Ilustrasi ke Layar v1 vs v2
| Layar / Kondisi | Ilustrasi yang Dipakai (v1) | Sumber Sheet |
| :--- | :--- | :--- |
| `SCR-01` Login, Verifikasi PIN, Syarat & Ketentuan, Logout | *Verifikasi pin keamanan*, *Syarat ketentuan*, *Logout* | Sheet 4, Sheet 5 |
| `SCR-02` / `SCR-03` Transaksi & Layanan | *Catat transaksi*, *Tarik tunai*, *Setor tunai*, *Transfer antar bank*, *Bayar tagihan listrik*, *Scan QRIS pembayaran*, *Transaksi berhasil*, *Transaksi gagal* | Sheet 2, Sheet 3 |
| `SCR-04` / `SCR-08` Pembatalan & Approval | *Menunggu konfirmasi* (`PENDING_VOID`), *Transaksi dibatalkan* (`VOIDED`), *Pengembalian dana* | Sheet 1, Sheet 2, Sheet 4 |
| `SCR-06` / `SCR-07` / `SCR-09` Dashboard & Laporan | *Keuntungan hari ini*, *Laporan keuangan bulanan*, *Unduh laporan keuangan*, *Target transaksi tercapai* | Sheet 3, Sheet 4, Sheet 5 |
| `SCR-10` Pengaturan & Bantuan | *Atur tarif fee admin*, *Tambah kasir baru*, *Pencadangan data berhasil*, *Hubungi layanan bantuan* | Sheet 3, Sheet 4, Sheet 5 |
| Empty State & Error State (`4.5`) | *Belum ada transaksi*, *Data tidak ditemukan*, *Tidak ada koneksi internet*, *Pemeliharaan sistem* | Sheet 4, Sheet 5 |
| **Ditunda untuk v2** *(tidak dipakai di v1)* | *Catat modal awal*, *Saldo laci kas*, *Saldo rekening kurang*, *Uang tunai laci habis*, *Tutup kas harian*, *Selisih kas ditemukan*, *Catat kasbon pelanggan*, *Mutasi rekening masuk/keluar*, *Tambah rekening bank*, *Kirim struk lewat whatsapp*, *Unggah foto ktp* (dilarang UU PDP v1) | Sheet 1, 2, 3, 5 |

#### Checklist QC Lanjutan Sebelum Produksi (`public/illustrations/`)
1. **Teks label sudah dipotong bersih** di `mascot-sliced/*.webp`; seluruh teks di bawah ilustrasi wajib dirender HTML/React mengikuti aturan `4.7`.
2. **Bingkai warna hangat**: Bungkus ilustrasi dalam container `--bg-mascot-frame` (`#FAF6EF` terang / `#262A24` gelap) agar latar kertas krem maskot menyatu alami.
3. **Koreksi simbol mata uang asing** *(jika ingin memakai 2 panel tambahan ini)*: *Top up e-wallet* (Sheet 2, simbol `€`) dan *Komisi agen hari ini* (Sheet 5, simbol `₹`) wajib diedit menjadi **`Rp`** sebelum masuk ke `public/illustrations/`.
4. **Koreksi typo gambar** *(jika ingin memakai panel Gerai tutup)*: *Gerai sedang tutup* (Sheet 3) memiliki typo papan **`"GUTUP"`** → wajib diperbaiki menjadi **`"TUTUP"`**.

### C. Prinsip Visual (4 Pilar LinkKas)
1. **Tata Letak Adaptif Penuh**: Mobile satu tangan di Portal Pegawai; desktop 1280px–1440px dengan floating sidebar & Bento grid lega di Portal Owner, plus drawer geser di mobile Owner.
2. **Bebas Sampah Visual**: Satu aksi primer tegas per layar/kartu; metadata memakai pemisah titik tengah (`·`); tanpa tumpukan badge pill hiasan atau titik berdenyut.
3. **Ritme Spasi 8px & Anti-Potong Rupiah**: Padding kartu `20px–26px`, jarak antar bagian `18px–24px`, tinggi baris daftar minimal `58px`, touch target minimal `48px`, serta `clamp()` agar nominal `Rp148.620.000` tidak pernah terpotong `...`.
4. **Angka Uang Wajib Tabular (`font-variant-numeric: tabular-nums`)**: Seluruh nilai Rupiah memakai `Spline Sans Mono` agar digit sejajar vertikal dan cepat dipindai.

### Palet Warna LinkKas (Warm Alabaster, Forest Pine & Terracotta — 100% Berbeda dari APIMA)
| Token | Mode Terang | Mode Gelap | Kegunaan |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F5F2EB` (Warm Alabaster) | `#111412` (Espresso Charcoal) | Latar utama 60% yang hangat, menyatu dengan maskot, tidak silau |
| `--bg-surface` | `#FFFFFF` (Crisp Ivory) | `#191D1A` (Slate Obsidian) | Kartu angka, sidebar melayang, form, tabel |
| `--bg-elevated` | `#FAF8F3` | `#212622` | Input form, panel sub-item, hover baris |
| `--bg-mascot-frame` | `#FAF6EF` | `#262A24` | Bingkai ilustrasi maskot EDC hand-drawn |
| `--accent-primary` | `#166534` (Deep Forest Green) | `#1F7A46` (Forest Emerald) | CTA primer blok solid (teks putih, kontras 7,1:1), navigasi aktif, grafik tren |
| `--accent-warm` | `#C96A2B` (Burnt Terracotta) | `#E8965A` (Warm Ochre) | Aksen 10%, garis atas panel AI Brief, badge antrean approval |
| `--text-primary` | `#1A1E1B` | `#F3F0E9` | Teks utama & angka Rupiah (kontras > 14:1) |
| `--text-secondary` | `#4D554F` | `#B3B9B0` | Deskripsi & metadata sekunder |
| `--status-success` | `#15803D` / bg `#E8F5EC` | `#4ADE9B` / bg `#143224` | Status `POSTED` (Aktif / Selesai) — ikon centang + teks, non-klik |
| `--status-warning` | `#B45309` / bg `#FEF3E2` | `#F2B14E` / bg `#332510` | Status `PENDING_VOID` (Menunggu Persetujuan / Ditahan) — ikon jam + teks, non-klik |
| `--status-danger` | `#B91C1C` / bg `#FDECEC` | `#F0736A` / bg `#361B1A` | Status `VOIDED` (Dibatalkan / Dinonaktifkan) — ikon X + teks, non-klik |
| `--hero-bg` | `#153B2E → #225440` | `#16372B → #0F261E` | Kartu editorial Owner & panduan (aksen kuningan `#F0B462`, tanpa ungu generik) |

### Tipografi & Ukuran Sentuh (100% Berbeda dari APIMA)
- **Display / Judul**: **`Bricolage Grotesque`** (`500`, `600`, `700`) — berkarakter editorial hangat, menyatu dengan ilustrasi hand-drawn.
- **Body & Kontrol UI**: **`Be Vietnam Pro`** (`400`, `500`, `600`, `700`) — sangat jernih dan nyaman dibaca dalam Bahasa Indonesia di layar HP maupun desktop.
- **Angka Rupiah & Kode**: **`Spline Sans Mono`** (`500`, `600`, `700`, `tabular-nums`) — digit Rupiah dan ID transaksi sejajar rapi.
- **Skala Teks**:
  - Angka KPI Utama: `clamp(18px, 1.8vw, 22px)` Bold (`700`), `tabular-nums`, `white-space: nowrap`.
  - Nominal Form Kasir (`SCR-03`): `28px`, Bold (`700`), `tabular-nums`.
  - Judul Halaman: `22px`, Bold (`700`).
  - Body / Tabel: `13.5px–14px` (dilarang teks angka penting < `12px`).
- **Area Sentuh Minimum (*Touch Target*)**: Minimal **`48px–50px`** untuk tombol produk favorit, keypad nominal (`0–9`, `000`, `Hapus`), dan tombol Simpan/Approve.

### Komponen Kunci Khusus Lapangan
1. **Grid 8 Produk Favorit (`SCR-02`)**: 2 kolom di HP, kartu besar (`min-height: 70px`) berlabel jelas (*Tarik Tunai*, *Setor Tunai*, *Transfer BRI*, *Transfer Bank Lain*, *Token PLN*, *Top Up e-Wallet*, *Bayar Angsuran*, *Pulsa & Paket Data*).
2. **Keypad Nominal Cepat (`SCR-03`)**: Tombol besar angka `0–9`, **`000`** (input `1.000.000` cukup `1` + `000` + `000`), dan 4 chip nominal populer (`Rp50 rb`, `Rp100 rb`, `Rp500 rb`, `Rp1 jt`).
3. **Kartu Preview Otomatis (`SCR-03`)**: Ringkasan langsung di atas CTA `Simpan Transaksi`: `Nominal Rp1.000.000 + Keuntungan Rp10.000 = Total Rp1.010.000.`
4. **Banner Transaksi Tertahan (`SCR-02`, `SCR-06`)**: Banner amber lembut sesuai `CP-004` yang langsung menyala saat ada transaksi `PENDING_VOID`.

---

## 4.5 State Wajib per Layar

Setiap layar (`SCR-01` s.d. `SCR-10`) wajib mengimplementasikan seluruh 10 state berikut:
- [ ] **Loading pertama**: Skeleton UI berbentuk kartu/baris (bukan layar putih kosong).
- [ ] **Kosong (*Empty State*)**: Ilustrasi/ikon sederhana + copy jelas + tombol aksi pertama (contoh: *"Belum ada transaksi hari ini. Tap produk di atas untuk mulai mencatat."*).
- [ ] **Normal**: Tampilan standar sesuai wireframe.
- [ ] **Data sangat banyak**: Pagination server-side (25–50 baris/halaman), pencarian dengan debounce 300ms, dan filter multi-dimensi.
- [ ] **Teks sangat panjang**: Truncation (`text-overflow: ellipsis`) + tooltip/detail modal untuk nama gerai, alasan batal, atau catatan panjang.
- [ ] **Error jaringan / offline**: Banner kuning di atas (*"Koneksi terputus"*) + tombol Coba Lagi; di layar kasir menjaga input form tidak hilang.
- [ ] **Error server (5xx)**: Pesan ramah (`CP-020`) tanpa membocorkan stack trace + tombol muat ulang.
- [ ] **Tidak punya akses (403)**: Halaman ramah + tombol kembali ke portal sesuai role.
- [ ] **Sukses / konfirmasi**: Toast hijau singkat (3 detik) untuk aksi rutin; modal konfirmasi eksplisit untuk aksi sensitif (Ajukan Batal, Approve/Reject, Nonaktifkan Pegawai).
- [ ] **Proses lama**: Spinner di tombol (tombol *disabled* mencegah double-submit) + progres untuk Ekspor Excel atau generate AI Insight.

---

## 4.6 Glosarium Istilah (Konsistensi UI vs Kode/Database)

| Istilah di UI | Arti | Nama di Database / Kode | Istilah yang **Tidak Dipakai** |
| :--- | :--- | :--- | :--- |
| **Gerai** | Lokasi cabang BRILink (1–6) | `outlets` / `outlet_id` | toko, warung, cabang *(seragamkan: Gerai)* |
| **Pegawai** | Penjaga/kasir konter gerai | `role = 'STAFF'` | karyawan, operator, user biasa |
| **Owner** | Pemilik 6 gerai | `role = 'OWNER'` | bos, superadmin |
| **Nominal** | Nilai pokok transaksi pelanggan | `principal_amount` | jumlah uang, subtotal |
| **Keuntungan** | Biaya admin / margin toko per transaksi | `profit_amount` | komisi, pungutan, cas |
| **Biaya Bank** | Potongan biaya sistem bank/biller | `cost_amount` | potongan admin |
| **Total Transaksi** | Nominal + Keuntungan yang dibayar/didebit pelanggan | `total_amount` | grand total, tagihan |
| **Keuntungan Bersih** | Total Keuntungan Kotor dikurangi Pengeluaran | `net_business_profit` | cuan bersih, sisa uang |
| **Menunggu Approval** | Transaksi diajukan batal, uang sedang di-hold | `status = 'PENDING_VOID'` | pending hapus, ditunda |
| **Transaksi Dibatalkan** | Transaksi sah dibatalkan Owner (arsip permanen) | `status = 'VOIDED'` | terhapus, deleted |

---

## 4.7 Panduan Penulisan UX Copy (Adaptasi Amartha UX Copy Style Guide)

Seluruh teks antarmuka LinkKas wajib mematuhi panduan ini agar suara produk konsisten, ramah, jelas, dan tepercaya.

### A. Persona & Prinsip Suara (*The Empowering Partner*)
1. **Approachable**: Luwes, natural, tidak kaku, tidak menggurui, dan tidak terlalu santai/slang (`jangan "udah", "aja", "gak"`).
2. **Straightforward**: Langsung ke inti tanpa kalimat berulang/bertele-tele.
3. **Empowering**: Positif dan menenangkan saat terjadi kendala; **dilarang mengancam** pengguna.
4. **Smart**: Informatif dalam bahasa sehari-hari; hindari jargon teknis yang tidak dikenal pegawai.

### B. Aturan Wajib (*Overarching Traits & Mechanics*)
| Aspek | Wajib (`Do`) | Dilarang (`Don't`) |
| :--- | :--- | :--- |
| **Kata ganti pengguna** | **`Anda`** (huruf `A` selalu kapital di mana pun posisinya) | `kamu`, `Ibu`, `Bapak`, `Saudara` |
| **Kata ganti aplikasi** | **`kami`** (atau **`LinKas`** saat menyebut nama aplikasi secara khusus) | `linkas`, `LINKAS`, `Linkas`, `LinkKas`, `aplikasi kita` |
| **Negasi** | **`tidak`** | `gak`, `nggak`, `ga` |
| **Partikel / kata seru** | Boleh terbatas: `Asyik`, `Aduh` *(khusus error sistem berulang, bukan salah user)*, `Hore`, `lho`, `Wah`, `ya`, `Yah`, `Yuk`. Selalu diberi koma (`Cek lagi, ya.`) | `deh`, `sih`, `dong`, `hmmm`, `kan`, `nih`, `waduh`, `wadaw` |
| **Emoji** | **Tidak ada emoji di seluruh UI copy produk** | Emoji di toast, alert, dialog, label, atau tombol |
| **Kapitalisasi** | **Sentence case** untuk header, judul halaman, section title, dialog, toast, kalimat lengkap, dan hyperlink (`Riwayat transaksi`, `Ajukan pembatalan`). **Title Case** hanya untuk **tombol CTA container** (`Simpan Transaksi`, `Setujui Batal`, `Oke, Mengerti`), **label fragment / badge** (`Menunggu Persetujuan`), proper noun (`LinkKas`, `GoPay`, `OVO`, `DANA`, `BRILink`), dan `Syarat & Ketentuan` | Title Case untuk header atau kalimat lengkap; sentence case pada tombol CTA container |
| **Kata benda umum & serapan** | Huruf kecil di tengah kalimat (`pegawai`, `gerai`, `pulsa`, `voucher`, `download`). **Tidak dicetak miring (*no italics*)**. Pakai tanda hubung untuk imbuhan kata asing/singkatan (`di-download`, `KTP-nya`). Khusus: **`E-Wallet`** (awal kalimat) / **`e-Wallet`** (tengah kalimat) | *download* (miring), `didownload`, `Beli Pulsa`, `E-wallet` |
| **Mata uang** | **`Rp` tanpa spasi** + titik ribuan, tanpa `,00`: **`Rp1.000`**, **`Rp10.000`**, **`Rp1.010.000`**. Di paragraf boleh `Rp10 ribu` / `Rp10 rb`, `Rp1 juta` / `Rp1 jt` | `Rp 1.000` (pakai spasi), `Rp1,000`, `IDR 1.000` |
| **Desimal, persen, rentang** | Desimal koma maks 2 angka (`14,2%`), persen simbol `%` (`50%`), rentang pakai **en-dash berspasi** (`Rp1.000.000 – Rp2.000.000`, `Data 1 – 20 dari 100`) | `14.2%`, `50 percent`, hyphen `Rp1.000.000 - Rp2.000.000` |
| **Tanggal & waktu** | Tanggal selalu singkatan bulan 3 huruf + 4 digit tahun (**`28 Nov 2026`**, **`25 Agu 2025`**); bulan berdiri sendiri ditulis lengkap (`November`). Waktu 24 jam dengan titik dua + `WIB` (**`14:35 WIB`**). Durasi > 24 jam dibulatkan ke hari (`2 hari kerja`) | `28 November 2026` di UI/teks, `14.35`, `2:35 PM`, `GMT+7`, `1x24 jam`, `48 jam` |
| **Singkatan & nomor HP** | `KTP`, `NIK`, `HP`, `Nomor HP`, `No. rekening` (`r` kecil). Nomor HP tanpa spasi/strip (`081298765432`), masking `0812******74`. Gunakan **`Kode`** untuk kode internal (`Kode pengguna`), kecuali istilah resmi mitra (`ID pelanggan` PLN) | `Handphone`, `No. HP`, `No. Rekening`, `0812-9876-5432` |
| **Tanda baca** | **Titik** wajib di akhir kalimat lengkap (deskripsi, inline error, toast, daftar), **tanpa titik** di label/judul. **Tanpa tanda seru (`!`)** di pesan error/gagal (maks 1 `!` di pesan sukses). **Hindari kata "Yakin"** pada dialog konfirmasi (`Keluar sekarang?`, `Nonaktifkan akun {nama}?`). Ampersand (`&`) hanya di nama produk (`Pulsa & Paket Data`), CTA kata benda, dan `Syarat & Ketentuan` (di kalimat pakai `dan`). **Oxford comma** wajib di daftar ≥ 3 item (`cepat, lengkap, dan akurat`). **Elipsis (`…`)** untuk proses loading (`Memproses transaksi Anda…`) | `Yakin mau keluar?`, error pakai `!`, `&` di dalam kalimat, toast tanpa titik |
| **Batas panjang** | Inline error **maks 1 baris**; dialog & deskripsi **maks 2 baris** | Paragraf panjang di error/dialog |

---

## 4.8 Inventaris Copy (`CP-001` s.d. `CP-023`) — Sesuai Panduan `4.7`

> Seluruh teks di bawah sudah lulus aturan: `Rp` tanpa spasi, kata ganti `Anda`, sentence case, tanpa emoji, tanpa kata *"Yakin"*, tanpa `!` pada error, koma pada partikel `ya`, dan titik pada kalimat lengkap.

| ID | Layar | Komponen | Copy | Kondisi Tampil | Variabel |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CP-001` | `SCR-01` | Error alert | `Kode pengguna atau PIN/kata sandi belum sesuai. Cek lagi, ya.` | Login gagal (401) | — |
| `CP-002` | `SCR-01` | Error alert | `Akun Anda sedang dinonaktifkan. Hubungi Owner untuk bantuan.` | User `is_active = false` | — |
| `CP-003` | `SCR-01` | Error alert | `Terlalu banyak percobaan gagal. Coba lagi dalam {menit} menit, ya.` | Lockout aktif (`BR-15`) | `{menit}` |
| `CP-004` | `SCR-02` | Banner info | `{jumlah} transaksi ({nominal}) sedang ditahan menunggu persetujuan Owner.` | Ada `PENDING_VOID` hari ini | `{jumlah}`, `{nominal}` |
| `CP-005` | `SCR-03` | Success toast | `Transaksi {produk} sebesar {total} berhasil dicatat.` | Simpan sukses (201) | `{produk}`, `{total}` |
| `CP-006` | `SCR-03` | Error inline | `Nominal minimal Rp1.000 dan tidak boleh kosong.` | Validasi nominal gagal | — |
| `CP-007` | `SCR-03` | Warning modal | **Catat transaksi serupa?** / `Transaksi serupa baru saja dicatat kurang dari 30 detik lalu. Lanjutkan pencatatan?` | Deteksi soft-duplicate (`BR-13`) | — |
| `CP-008` | `SCR-04` | Error inline | `Alasan pembatalan wajib diisi minimal 5 karakter.` | Alasan terlalu pendek | — |
| `CP-009` | `SCR-04` | Error toast | `Transaksi ini sudah diajukan batal atau sudah dibatalkan.` | 409 state conflict | — |
| `CP-010` | `SCR-04` | Success toast | `Pembatalan diajukan. Nilai transaksi ditahan hingga Owner menyetujui.` | Ajuan batal sukses | — |
| `CP-011` | `SCR-08` | Success toast | `Transaksi dibatalkan dan tersimpan permanen di arsip transaksi dibatalkan.` | Owner Approve sukses | — |
| `CP-012` | `SCR-05` | Error inline | `Format foto harus JPG, PNG, atau WebP dengan ukuran maksimal 5 MB.` | Upload nota tidak valid | — |
| `CP-013` | `SCR-07` | Error inline | `Tanggal selesai tidak boleh lebih awal dari tanggal mulai.` | Filter tanggal invalid | — |
| `CP-014` | `SCR-08` | Success toast | `Pengajuan batal ditolak. Transaksi kembali aktif dan masuk ke total kas.` | Owner Reject sukses | — |
| `CP-015` | `SCR-07` | Empty state | **Belum ada transaksi** / `Belum ada transaksi pada filter yang Anda pilih.` | Hasil filter 0 baris | — |
| `CP-016` | `SCR-06` | Info badge | `Pola hari ramai dan sepi otomatis muncul setelah 7 hari data terkumpul.` | Data historis < 7 hari | — |
| `CP-017` | `SCR-10` | Error inline | `Kode pengguna "{userCode}" sudah dipakai. Gunakan kode lain, ya.` | 409 duplicate user_code | `{userCode}` |
| `CP-018` | `SCR-07` | Info toast | `Belum ada data yang bisa di-download pada filter saat ini.` | Ekspor 0 baris | — |
| `CP-019` | `SCR-08` | Error toast | `Transaksi yang sudah dibatalkan bersifat permanen dan tidak bisa diubah lagi.` | 409 immutable status | — |
| `CP-020` | Semua | Error banner | `Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya.` | HTTP 5xx | — |
| `CP-021` | Semua | Warning banner | `Koneksi internet Anda terputus. Cek sinyal dulu sebelum menyimpan, ya.` | Offline terdeteksi | — |
| `CP-022` | `SCR-10` | Confirm modal | **Nonaktifkan akun {nama}?** / `Pegawai akan langsung keluar dari LinkKas, tetapi data transaksinya tetap tersimpan.` | Sebelum nonaktifkan user | `{nama}` |
| `CP-023` | `SCR-01` | Info banner | `Akun Anda baru saja masuk di perangkat lain, jadi perangkat ini keluar otomatis. Satu akun penjaga hanya bisa aktif di satu HP.` | HP lama menerima `401 SESSION_REPLACED` (`BR-19`) | — |

---

## 4.9 Aksesibilitas, Konteks Lapangan & 6 Standar Ketahanan UX

- **Kondisi Kios Terang / Pencahayaan Layar**: Menggunakan mode terang kontras tinggi (WCAG AA minimal rasio 4.5:1; angka uang > 10:1) agar tetap terbaca di bawah lampu neon terang atau dekat pintu kios.
- **Tangan Sibuk Pegang Uang / Mesin EDC**: Seluruh alur input transaksi (`SCR-02` → `SCR-03`) dirancang **one-handed mobile friendly** dengan tombol utama berada di separuh bawah layar dan tinggi minimal `48px`.
- **Anti-Typo Angka Nol**: Formatter otomatis menampilkan pemisah titik secara real-time saat mengetik (`1.000.000`) + tombol cepat `000` agar pegawai tidak salah nol saat terburu-buru.
- **Keyboard & Scroll Aman (HP)**: Seluruh layar dan modal ber-input teks (`SCR-01`, `SCR-03`, `SCR-04`, `SCR-05`, `SCR-07`) wajib mengikuti `visualViewport` (`--kb-inset`) dan `scroll-padding-bottom` agar konten tetap bisa di-scroll sampai tombol aksi utama paling bawah saat keyboard HP terbuka (tersedia tombol *Simulasi Keyboard HP* di prototipe).
- **Ketahanan Nama Panjang**: Seluruh layar diuji dengan nama panjang realistis (contoh: *Siti Nurhaliza Rahmawati Putri*, *Muhammad Abdurrahman Syahputra*). Layar detail/kartu approval/pengaturan wajib mengizinkan turun hingga 2 baris tanpa terpotong `...`; baris daftar/tabel boleh truncate 1 baris sambil menjaga kode pengguna (`PEG-G1-01`, `OWN-01`) selalu utuh (`flex-shrink: 0`).
- **Radio Tile Tunggal Anti-Geser**: Pilihan tunggal (Metode Pembayaran di `SCR-03` dan Preset Alasan Batal di `SCR-04`) memakai native `<input type="radio">` dengan indikator bulat di kiri dan ketebalan border konstan `2px` (hanya berubah warna border + latar tipis) sehingga ukuran dan posisi tile tidak pernah bergeser.
- **Pembedaan Tegas Tombol vs Status Badge**:
  - **Tombol aksi**: blok solid hijau gelap `#166534` teks putih (kontras 7,1:1) atau sekunder outline latar putih, teks kata kerja, tinggi ≥ `48px`, sudut membulat.
  - **Status badge**: pill kecil non-interaktif (`pointer-events: none`, tanpa shadow, tanpa bentuk tombol) yang **selalu menggabungkan ikon + teks**: Aktif/Selesai (ikon centang, `#15803D` / `#E8F5EC`), Menunggu Persetujuan (ikon jam, `#B45309` / `#FEF3E2`), Dibatalkan/Dinonaktifkan (ikon X, `#B91C1C` / `#FDECEC`).
- **Feedback Instan pada Aksi ("Tandai Selesai" / Approval)**: Menekan `Tandai Selesai` pada pengeluaran (`SCR-09`) atau `Setujui/Tolak Batal` (`SCR-08`) langsung mengubah kontrol menjadi status badge `Selesai` berikon centang hijau, memperbarui daftar & angka KPI, menampilkan bagian *"Baru saja diproses"* agar perubahan sebelum vs sesudah terlihat jelas, dan memunculkan toast konfirmasi.
