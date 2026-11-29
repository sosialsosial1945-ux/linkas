# Bagian 1 — Product Requirements Document (PRD)
## LinKas — Aplikasi Pencatatan Transaksi & Keuntungan Multi-Gerai BRILink

> **Single Source of Truth**: Dokumen ini menjawab *kenapa* aplikasi dibuat, *untuk siapa*, *apa saja batasannya*, dan *kapan dianggap berhasil*. Aturan rumus merujuk ke [02-business-rules.md](file:///Users/jimivisgun/Documents/BRILink/docs/02-business-rules.md), hak akses ke [03-roles-permissions.md](file:///Users/jimivisgun/Documents/BRILink/docs/03-roles-permissions.md), layar ke [04-ux-ui-design-spec.md](file:///Users/jimivisgun/Documents/BRILink/docs/04-ux-ui-design-spec.md), dan teknis ke [05-system-design-build-spec.md](file:///Users/jimivisgun/Documents/BRILink/docs/05-system-design-build-spec.md).

---

## 1.1 Masalah & Konteks

- **Masalah inti (1–2 kalimat)**: Owner memiliki 6 gerai BRILink (campuran EDC Fisik & BRILink Mobile) tanpa aplikasi pencatatan terpusat sehingga kesulitan melihat transaksi harian, total cash, pengeluaran, dan keuntungan bersih tiap gerai maupun gabungan secara real-time.
- **Kondisi saat ini**: Pegawai mencatat rekap saldo belasan bank, cash, fee, salah transfer, dana talangan, dan utang secara manual di buku tulis dengan coret-coretan per halaman. Dampaknya: laporan sulit dibaca (bahkan oleh owner sendiri), rawan salah hitung, tidak bisa difilter per produk/gerai, tidak terlihat pola hari ramai/sepi, dan tidak ada kontrol atas transaksi yang dihapus/dibatalkan.
- **Bukti masalah nyata**:
  - Foto buku catatan lapangan menunjukkan >12 kantong bank/dompet ditulis manual dalam ribuan dengan coretan koreksi (`43.150 + 500 = 43.650`), pos `Salah TF` Rp 14,1 juta dan `Saldo kurang` Rp 6 juta tercatat tanpa histori penyebab, serta pemilik sendiri menyatakan *"bingung baca reportnya"*.
- **Kenapa harus sekarang**: Mengelola 6 gerai sekaligus tanpa visibilitas keuntungan bersih harian membuat kebocoran kecil (salah input / pembatalan tanpa izin / pengeluaran tak tercatat) menumpuk cepat dan menghambat keputusan operasional maupun ekspansi gerai berikutnya.

---

## 1.2 Pengguna

| Tipe | Role | Perangkat | Literasi Digital | Kondisi Jaringan | Frekuensi Pakai |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primer** | Pegawai / Kasir Gerai (1 per gerai: 6 orang sekarang, bertambah sampai belasan) | HP Android (milik gerai/pribadi, asumsi RAM ≥ 2 GB) | Menengah (terbiasa WA & BRILink Mobile) | 4G/WiFi kios, sesekali putus/lambat | Sepanjang jam buka kios (puluhan–ratusan kali/hari) |
| **Admin / Pengambil Keputusan** | Owner (1 orang) | HP (Android/iPhone) + Laptop | Menengah–Tinggi | 4G/WiFi stabil | Setiap hari (pantau real-time, approve batal, cek laporan & AI insights) |
| **Sekunder (v2)** | Supervisor / Koordinator Area *(opsional)* | HP Android | Menengah | 4G | Harian (jika diaktifkan di v2) |

- **Yang membayar**: Owner (pemilik 6 gerai).
- **Yang memakai sehari-hari**: Pegawai gerai (input transaksi & pengeluaran) dan Owner (dashboard, approval, pengaturan, analitik).
- **Yang memutuskan scope & rilis**: Owner (`@Jemmi`).

---

## 1.3 Tujuan & Metrik Keberhasilan

| Metrik | Definisi Persis | Baseline Sekarang | Target v1 | Kapan Diukur |
| :--- | :--- | :--- | :--- | :--- |
| **Waktu input transaksi** | Detik dari buka form hingga klik Simpan untuk produk favorit | ~30–60 detik (tulis buku) | **≤ 10 detik** | 2 minggu setelah pilot |
| **Waktu baca laporan Owner** | Waktu yang dibutuhkan Owner untuk mengetahui keuntungan bersih 6 gerai kemarin/hari ini | > 30 menit (baca & jumlah buku 6 gerai) | **< 1 menit** | 2 minggu setelah rilis penuh |
| **Kepatuhan pencatatan** | Jumlah hari kerja gerai aktif menginput transaksi ÷ total hari buka | 0% di sistem digital | **≥ 95%** | 1 bulan setelah rilis penuh |
| **Integritas pembatalan** | Persentase pembatalan transaksi yang melewati approval Owner & tercatat di arsip permanen | 0% (bisa dicoret di buku) | **100%** | Sejak hari pertama rilis |
| **Waktu respons approval batal** | Rata-rata waktu dari status `PENDING_VOID` sampai `VOIDED`/`POSTED` | Tidak ada alur | **< 2 jam** di jam operasional | 1 bulan setelah rilis |

### Guardrail Metrics (Angka yang Tidak Boleh Memburuk)
- **Rasio salah input / ajuan batal**: Tidak melebihi **3%** dari total transaksi per gerai per minggu (jika naik, UI input harus dievaluasi).
- **Kecepatan layanan antrean**: Antrean pelanggan di konter tidak boleh melambat karena pencatatan aplikasi.
- **Zero data-loss & zero rounding error**: 0 transaksi hilang dan 0 selisih pembulatan angka Rupiah.

---

## 1.4 Scope

### In Scope v1 (MVP)
1. **Single-Entry Login (1 Pintu Masuk by ID)**: 1 layar login → auto-redirect ke Portal Owner atau Portal Pegawai sesuai ID (`SCR-01`).
2. **Master Katalog Produk & Tarif Keuntungan Otomatis**: Perbankan (Tarik, Setor, Transfer BRI/Antar Bank, KJP), E-Wallet, E-Money, PPOB (PLN, BPJS, PDAM, Telekomunikasi, Angsuran FIF/Adira/BAF/WOM), Pulsa/Data, serta Voucher & Aksesoris (`BR-01` s.d. `BR-04`).
3. **Input Transaksi Super Cepat Pegawai**: 6–8 tombol favorit, keypad nominal besar + tombol `000`, tombol *"Sama seperti tadi"*, pilih channel (`EDC Fisik` / `BRILink Mobile` / `Lainnya`), auto hitung keuntungan & total (contoh: `1.000.000 + 10.000 = 1.010.000`), dan pilih metode bayar pelanggan (`Cash`, `Transfer`, `QRIS`, `Debit`).
4. **Pembatalan Transaksi Wajib Approval Owner + Hold Cash + Arsip Permanen**: Pegawai tidak bisa hapus transaksi langsung; saat `PENDING_VOID` uang & keuntungan langsung di-hold (tidak dihitung di total cash & keuntungan aktif); setelah Owner Approve pindah permanen ke **Transaksi Dibatalkan** (`VOIDED`) dan tidak bisa dihapus permanen oleh siapapun (`BR-07` s.d. `BR-10`).
5. **Pencatatan Pengeluaran Operasional (OpEx)**: Pengeluaran harian kios oleh pegawai + pengeluaran tetap per gerai/pusat (gaji, sewa, dll) oleh Owner untuk menghitung **Keuntungan Bersih**.
6. **Dashboard Owner Keseluruhan 6 Gerai & Per Gerai + Filter Lengkap**: 4 kartu angka bersih (Keuntungan Bersih, Keuntungan Kotor, Total Perputaran/Cash, Pengeluaran), perbandingan 6 gerai, filter per gerai/produk/channel/metode bayar/pegawai/status/tanggal, dan **Ekspor Excel/CSV**.
7. **AI Business Insights**: Ringkasan otomatis kondisi gerai lagi ramai/sepi, pola hari paling ramai vs sepi, jam puncak (*peak hours*), produk paling menguntungkan per gerai, dan peringatan anomali (penurunan omzet / lonjakan batal).

### Out of Scope v1 (Sengaja Ditunda + Alasannya)
- **Modal Awal, Buka/Tutup Shift & Saldo Multi-Bank (12+ Rekening)** — *Alasan*: Terlalu berat di adopsi awal dan membuat laporan membingungkan seperti buku tulis. Fokus v1 memvalidasi kedisiplinan input transaksi & kejelasan laporan keuntungan dulu.
- **Modul Kasus Khusus (`Salah TF`, `Dana Talangan`, `Saldo Kurang`, `Utang Modal`)** — *Alasan*: Bagian dari akuntansi neraca/modal (v2), bukan pencatatan keuntungan transaksi harian v1.
- **Integrasi Otomatis API BRI / EDC** — *Alasan*: Tidak ada API publik resmi untuk EDC/BRILink Mobile skala agen perorangan; scraping tidak aman & melanggar ketentuan bank.
- **Impor Mutasi Bank & OCR Struk EDC** — *Alasan*: Kandidat v2 setelah pencatatan manual cepat stabil.
- **Aplikasi menjalankan transaksi finansial / memegang dana** — *Alasan*: Aplikasi ini murni pencatatan (*record-keeping*), bukan payment gateway, sehingga tidak masuk kewajiban izin penyaluran dana BI/OJK.

### Nanti / Mungkin (Kandidat v2+)
- Buka/Tutup Shift & Rekap Saldo 12+ Dompet Bank + Selisih Kas.
- Tiket pelacakan `Salah TF`, `Dana Talangan`, `Utang Modal`.
- Impor mutasi BRI (PDF/CSV) untuk auto-rekonsiliasi + OCR struk EDC/screenshot BRILink Mobile.
- Notifikasi WhatsApp otomatis (rekap harian & alert approval batal).
- Role Supervisor Area & mode offline-sync penuh (IndexedDB background sync).

### Ketergantungan
- Daftar final nama 6 gerai, nama & ID pegawai awal, dan daftar tarif keuntungan default dari Owner.
- HP Android dengan koneksi internet minimal 3G/4G di tiap gerai.

---

## 1.5 User Story & Acceptance Criteria

### US-001 — Single-Entry Login Berdasarkan ID
**Sebagai** Owner atau Pegawai, **saya ingin** masuk lewat 1 halaman login memakai ID User dan PIN/Password, **supaya** langsung diarahkan ke tampilan sesuai peran saya tanpa memilih menu login berbeda.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses (Owner)**: Given ID `OWN-01` aktif ber-role `OWNER`, When memasukkan ID & password benar di `SCR-01`, Then diarahkan ke Dashboard Owner (`SCR-05`) dengan akses seluruh 6 gerai.
- **Sukses (Pegawai)**: Given ID `PEG-G1-01` aktif ber-role `STAFF` terdaftar di Gerai 1, When memasukkan ID & PIN benar di `SCR-01`, Then diarahkan langsung ke Beranda Kasir Gerai 1 (`SCR-02`) dan hanya bisa melihat data Gerai 1.
- **Gagal**: Given ID salah, PIN salah, atau akun dinonaktifkan (`is_active = false`), When menekan Masuk, Then login ditolak dengan pesan `CP-001` atau `CP-002` tanpa membocorkan apakah ID terdaftar, dan percobaan gagal > 5× dalam 15 menit dikunci sementara (`BR-15`).
- **Batas**: Given pegawai mencoba membuka URL `/owner/dashboard` secara langsung setelah login, When halaman diminta, Then server menolak dengan `403 FORBIDDEN` dan mengarahkan balik ke `SCR-02`.
*Rujukan*: `BR-15`, `SCR-01`, `API-01`

### US-002 — Catat Transaksi Cepat dengan Auto Keuntungan & Total
**Sebagai** Pegawai Gerai, **saya ingin** mencatat transaksi (Tarik, Setor, Transfer, PPOB, Voucher, dll) dengan nominal, keuntungan otomatis, dan metode bayar apa saja, **supaya** selesai dalam ≤ 10 detik dan total transaksi akurat.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses**: Given pegawai di `SCR-02` memilih produk *Tarik Tunai*, channel `EDC Fisik`, memasukkan nominal `1.000.000`, metode bayar `Debit/EDC`, When tarif default mengisi keuntungan `10.000` sehingga total `1.010.000` lalu menekan Simpan, Then transaksi tersimpan dengan status `POSTED`, muncul toast `CP-005`, dan Total Transaksi + Keuntungan Hari Ini di gerai langsung bertambah `Rp 10.000`.
- **Gagal**: Given nominal kosong, `≤ 0`, atau produk belum dipilih, When menekan Simpan, Then ditolak dengan pesan `CP-006` dan data tidak tersimpan.
- **Batas**: Given pegawai mengubah keuntungan dari tarif default `10.000` menjadi `15.000`, When disimpan, Then transaksi tetap tersimpan dengan flag `is_profit_overridden = true` dan tercatat di `audit_logs` (`BR-01`). Given klik tombol Simpan ditekan 2× cepat dalam 2 detik, When dikirim dengan `Idempotency-Key` sama, Then hanya tercipta 1 transaksi (`BR-13`).
*Rujukan*: `BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-13`, `SCR-02`, `SCR-03`, `API-04`

### US-003 — Ulangi Transaksi Terakhir ("Sama Seperti Tadi")
**Sebagai** Pegawai Gerai, **saya ingin** mengulang template transaksi terakhir dalam 1 klik, **supaya** pelanggan berturut-turut dengan layanan serupa bisa dicatat lebih cepat.
**Prioritas**: Should
**Acceptance Criteria**:
- **Sukses**: Given ada minimal 1 transaksi terakhir di gerai hari ini, When pegawai menekan *"Sama seperti tadi"* di `SCR-02`, Then form `SCR-03` terbuka dengan produk, channel, dan metode bayar terisi sama (nominal & catatan kosong siap ketik).
- **Gagal**: Given belum ada transaksi hari ini, When membuka `SCR-02`, Then tombol *"Sama seperti tadi"* dalam kondisi nonaktif/tersembunyi.
- **Batas**: Given transaksi terakhir berstatus `VOIDED`, When tombol ditekan, Then tetap menggunakan template produk terakhir yang `POSTED` (bukan yang dibatalkan).
*Rujukan*: `SCR-02`, `SCR-03`

### US-004 — Pengajuan Pembatalan Transaksi oleh Pegawai (Hold Cash)
**Sebagai** Pegawai Gerai, **saya ingin** mengajukan pembatalan transaksi yang salah input beserta alasannya, **supaya** transaksi tersebut segera dikeluarkan dari hitungan kas/keuntungan hari ini sambil menunggu persetujuan Owner.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses**: Given transaksi `TX-101` berstatus `POSTED` dengan nominal `1.000.000` dan untung `10.000`, When pegawai memilih *Ajukan Batal* dan mengisi alasan `"Salah ketik 0 kelebihan"` (≥ 5 karakter) lalu konfirmasi, Then status berubah menjadi `PENDING_VOID`, tercipta entri `void_requests`, Total Cash & Total Keuntungan aktif gerai **langsung berkurang** sebesar nilai `TX-101` (di-hold), dan badge antrean approval Owner bertambah +1.
- **Gagal**: Given pegawai mengosongkan alasan (< 5 karakter), When mengirim ajuan batal, Then ditolak dengan `CP-008`. Given pegawai mencoba menghapus transaksi secara permanen via API, Then server mengembalikan `403 FORBIDDEN` (`BR-07`).
- **Batas**: Given `TX-101` sudah berstatus `PENDING_VOID` atau `VOIDED`, When diajukan batal lagi, Then ditolak dengan `409 INVALID_STATE_TRANSITION` (`CP-009`).
*Rujukan*: `BR-07`, `BR-08`, `BR-09`, `SCR-04`, `API-06`

### US-005 — Persetujuan / Penolakan Pembatalan oleh Owner & Arsip Permanen
**Sebagai** Owner, **saya ingin** menyetujui (*Approve*) atau menolak (*Reject*) pengajuan batal pegawai dan selalu bisa melacak seluruh transaksi yang dibatalkan, **supaya** tidak ada kecurangan dan riwayat pembatalan tidak pernah hilang.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses (Approve)**: Given `TX-101` berstatus `PENDING_VOID`, When Owner menekan **Approve Batal** di `SCR-08`, Then status berubah permanen menjadi `VOIDED`, masuk ke daftar **Transaksi Dibatalkan**, tetap tidak dihitung ke Total Cash & Keuntungan, dan tidak tersedia tombol hapus permanen.
- **Sukses (Reject)**: Given `TX-101` berstatus `PENDING_VOID`, When Owner menekan **Tolak Batal** dengan catatan opsional, Then status kembali menjadi `POSTED` dan nilai cash + keuntungan `TX-101` otomatis masuk kembali ke total aktif.
- **Gagal**: Given Pegawai mencoba memanggil endpoint approve/reject (`API-07`), Then server menolak dengan `403 FORBIDDEN` (`BR-10`).
- **Batas**: Given `TX-101` sudah `VOIDED`, When Owner atau siapapun mencoba mengubah statusnya kembali ke `POSTED` atau menghapus barisnya, Then ditolak dengan `409 IMMUTABLE_STATUS` (`BR-09`).
*Rujukan*: `BR-08`, `BR-09`, `BR-10`, `SCR-08`, `API-07`, `API-08`

### US-006 — Pencatatan Pengeluaran Operasional (OpEx)
**Sebagai** Pegawai atau Owner, **saya ingin** mencatat pengeluaran operasional kios (kertas struk, listrik, air) maupun pengeluaran tetap (gaji, sewa), **supaya** Keuntungan Bersih tiap gerai terhitung akurat.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses**: Given pegawai di Gerai 2 mencatat pengeluaran `Kertas Thermal` sebesar `Rp 45.000` di `SCR-05b`, When disimpan, Then pengeluaran tercatat di Gerai 2 dan Keuntungan Bersih Gerai 2 otomatis berkurang `Rp 45.000`. Given Owner mencatat pengeluaran `Sewa Kios` untuk Gerai 1 atau `Pusat`, Then masuk ke laporan P&L sesuai alokasi.
- **Gagal**: Given nominal `≤ 0` atau kategori kosong, When disimpan, Then ditolak dengan `CP-006`.
- **Batas**: Given foto nota > 5 MB atau bukan JPG/PNG/WebP, When diunggah, Then ditolak dengan `CP-012` (atau dikompresi otomatis di klien sebelum upload jika valid).
*Rujukan*: `BR-05`, `BR-11`, `SCR-05b`, `SCR-09`, `API-09`

### US-007 — Dashboard Owner Keseluruhan 6 Gerai & Drill-Down Per Gerai
**Sebagai** Owner, **saya ingin** melihat ringkasan 6 gerai sekaligus dan bisa klik masing-masing gerai dengan filter produk, channel, metode bayar, pegawai, status, dan tanggal, **supaya** langsung paham performa bisnis tanpa pusing baca buku.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses**: Given Owner membuka `SCR-06`, Then tampil 4 kartu angka utama (**Keuntungan Bersih**, **Keuntungan Kotor**, **Total Perputaran & Cash**, **Total Pengeluaran**), tabel perbandingan 6 gerai, dan filter aktif default **Hari Ini (WIB)**. When memilih Gerai 3 dan produk *Tarik Tunai*, Then seluruh angka dan daftar transaksi terfilter akurat < 1 detik.
- **Gagal**: Given rentang tanggal custom di mana `startDate > endDate`, When filter diterapkan, Then ditolak dengan `CP-013`.
- **Batas**: Given gerai belum memiliki transaksi pada rentang filter, Then tampil *empty state* `CP-015` dengan angka `Rp 0` (bukan error/NaN).
*Rujukan*: `BR-05`, `BR-06`, `BR-11`, `SCR-06`, `SCR-07`, `API-10`, `API-11`

### US-008 — Panel AI Business Insights untuk Owner
**Sebagai** Owner, **saya ingin** melihat ringkasan AI tentang gerai mana yang lagi ramai/sepi, pola hari paling ramai vs sepi, jam puncak, produk paling cuan, dan alert anomali, **supaya** bisa ambil keputusan operasional lebih cepat.
**Prioritas**: Should
**Acceptance Criteria**:
- **Sukses**: Given data transaksi historis ≥ 7 hari tersedia, When Owner membuka panel AI di `SCR-06`, Then tampil kartu insight terstruktur: (1) Status Keramaian Hari Ini per gerai vs rata-rata, (2) Hari Paling Ramai & Paling Sepi + Jam Puncak, (3) Top 3 Produk Penyumbang Keuntungan, dan (4) Peringatan Anomali (jika ada gerai turun > 30% atau rasio batal > 5%).
- **Gagal**: Given layanan AI eksternal (LLM) timeout/down, Then sistem tetap menampilkan insight berbasis aturan statistik deterministik (fallback) dengan keterangan singkat, tidak membuat dashboard crash (`BR-14`).
- **Batas**: Given aplikasi baru dipakai < 7 hari (data historis minim), Then panel menampilkan insight hari ini saja plus pesan `CP-016` (*"Pola mingguan aktif setelah 7 hari data terkumpul"*).
*Rujukan*: `BR-14`, `SCR-06`, `API-12`

### US-009 — Manajemen Gerai, Pegawai, Katalog Produk & Tarif Keuntungan
**Sebagai** Owner, **saya ingin** mengelola 6 gerai, ID/PIN pegawai, daftar produk layanan, dan tabel tarif keuntungan otomatis, **supaya** sistem fleksibel mengikuti perubahan operasional tanpa perlu coding ulang.
**Prioritas**: Must
**Acceptance Criteria**:
- **Sukses**: Given Owner di `SCR-10` menambah produk baru *"Bayar PDAM"* dengan keuntungan default `Rp 3.500`, When disimpan, Then produk langsung muncul di daftar layanan pegawai. Given Owner menonaktifkan akun pegawai keluar, Then sesi pegawai tersebut langsung terputus (`BR-16`) sementara data transaksi lamanya tetap tersimpan.
- **Gagal**: Given Owner membuat ID User yang sudah dipakai, Then ditolak dengan `409 DUPLICATE_USER_CODE` (`CP-017`).
- **Batas**: Given Owner mengubah tarif keuntungan *Tarik Tunai 1 Juta* dari `10.000` menjadi `12.000`, Then hanya transaksi baru setelah perubahan yang memakai `12.000`; transaksi lama **tidak berubah** (`BR-01`).
*Rujukan*: `BR-01`, `BR-16`, `SCR-10`, `API-13`, `API-14`, `API-15`

### US-010 — Ekspor Laporan ke Excel / CSV
**Sebagai** Owner, **saya ingin** mengekspor data transaksi, transaksi dibatalkan, dan rekap keuntungan sesuai filter ke file Excel/CSV, **supaya** mudah diarsipkan atau dikirim ke akuntan/partner.
**Prioritas**: Should
**Acceptance Criteria**:
- **Sukses**: Given filter aktif di `SCR-07` atau `SCR-09`, When Owner klik **Ekspor Excel/CSV**, Then terunduh file `.xlsx`/`.csv` dengan angka bulat Rupiah, tanggal format WIB, dan kolom total yang cocok 100% dengan layar.
- **Gagal**: Given tidak ada data pada filter yang dipilih, Then tombol ekspor nonaktif atau muncul toast `CP-018`.
- **Batas**: Given jumlah baris > 10.000 transaksi (misal ekspor 1 tahun), Then sistem menampilkan indikator progres atau membatasi ekspor per maksimal 90 hari agar server tidak kehabisan memori.
*Rujukan*: `BR-11`, `SCR-07`, `SCR-09`, `API-16`

---

## 1.6 Asumsi, Risiko & Pertanyaan Terbuka

> Sesuai aturan template: poin yang belum dikonfirmasi Owner ditulis sebagai **pertanyaan terbuka dengan pemilik & tenggat**, bukan tebakan permanen.

| ID | Asumsi / Pertanyaan Terbuka | Status | Keputusan / Cara Validasi | Pemilik | Tenggat |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **OQ-01** | Daftar final **6 nama gerai** & pola penugasan pegawai | **Sebagian Terjawab** | Pegawai tetap di 1 gerai (bisa dipindah Owner jika perlu). Nama resmi 6 gerai dapat diinput/diedit Owner langsung dari `SCR-10` (seed awal: Gerai 1–6). | `@Jemmi` | Sebelum Pilot |
| **OQ-02** | **Tabel tarif keuntungan default** per produk & rentang nominal | **Terjawab** | Tarif keuntungan **sama di seluruh 6 gerai** (aturan global; override per gerai tetap didukung opsional di schema). | `@Jemmi` | Selesai |
| **OQ-03** | **Zona waktu & jam tutup harian** | **Terjawab** | Semua gerai di **WIB (`Asia/Jakarta`)**, jam operasional bebas (tanpa kunci jam tutup), cut-off laporan mengikuti tanggal kalender WIB `00:00–23:59`. | `@Jemmi` | Selesai |
| **OQ-04** | **Biaya bank/biller (`cost_amount`)** di form transaksi v1 | **Terjawab** | **Langsung ditampilkan di v1** dengan nilai default otomatis per produk (misal Transfer Antarbank `Rp 2.500`, sesama BRI `Rp 0`, bisa diubah pegawai sesuai struk) agar Keuntungan Bersih akurat sejak hari pertama. | `@Jemmi` | Selesai |
| **OQ-05** | **Budget hosting & pemegang akun production** | Terbuka | Konfirmasi paket hosting saat akan naik ke Pilot/Produksi (rujuk `08-team-estimation-roadmap.md`). | `@Jemmi` | Sebelum Pilot |
| **OQ-06** | **2 Gerai Pilot pertama** | Terbuka | Pilih 2 gerai dengan pegawai paling siap untuk uji coba 2 minggu. | `@Jemmi` | Sebelum UAT |
| **OQ-07** | **Volume transaksi per gerai per hari** (dasar hitung kapasitas DB & biaya) | Terbuka | Minta riwayat transaksi 1 hari dari EDC/BRILink Mobile di 2 gerai. Angka 120/gerai di `09` masih tebakan. | `@Jemmi` | Sebelum Pilot |
| **OQ-08** | **Kasbon pelanggan, Salah TF & Dana Talangan di v1?** | **Terjawab (Masuk v1)** | **Masuk v1** lewat modul ringan *Uang Belum Kembali* (`receivables` + `receivable_payments`): mendukung kategori `KASBON`, `SALAH_TF` (bisa ditautkan ke transaksi yang baru disadari belakangan), dan `DANA_TALANGAN`, lengkap dengan cicilan, `Tandai Lunas`, dan `Jadikan Kerugian` (Owner). | `@Jemmi` | Selesai |
| **OQ-09** | **Pemisahan uang fisik laci vs non-tunai (TF/QRIS/Debit) & hitung kas laci** | **Terjawab (Masuk v1)** | **Otomatis dihitung sistem di v1 (`BR-18`)**: setiap transaksi langsung memisahkan **Arus Uang Fisik Tunai (Masuk/Keluar laci)** vs **Non-Tunai (Transfer, QRIS, Debit)** berdasarkan arah transaksi & metode bayar. Input manual 1 angka kas laci akhir hari tetap opsional/ringan di v2 bila dibutuhkan. | `@Jemmi` | Selesai |

---

## 1.7 Stakeholder & Log Keputusan

### Penyetuju
- **Scope, Desain, & Rilis**: Owner (`@Jemmi`).

### Log Keputusan
| Tanggal | Keputusan | Pengambil Keputusan | Alasan |
| :--- | :--- | :--- | :--- |
| 28 Nov 2026 | **v1 fokus ke Catatan Transaksi, Pengeluaran & Keuntungan Bersih (tanpa Modal Awal & Saldo Multi-Bank)** | Owner (`@Jemmi`) | Buku catatan saat ini terlalu kompleks & membingungkan dibaca; v1 harus cepat diadopsi 6 gerai dan langsung memperlihatkan keuntungan bersih. |
| 28 Nov 2026 | **Single-Entry Login 1 pintu berdasarkan ID User** | Owner (`@Jemmi`) | Meniru alur simpel multi-gerai (seperti You Wash Coin Laundry): 1 pintu masuk, auto-redirect sesuai role ID. |
| 28 Nov 2026 | **Pembatalan wajib Approval Owner, duit di-hold saat pending, dan arsip `Transaksi Dibatalkan` permanen anti-hapus** | Owner (`@Jemmi`) | Mencegah manipulasi pegawai sekaligus mencegah kas aktif menggelembung oleh salah input yang belum di-approve. |
| 28 Nov 2026 | **Menyertakan Panel AI Business Insights di Dashboard Owner** | Owner (`@Jemmi`) | Memudahkan Owner membaca kondisi gerai ramai/sepi, pola hari ramai/sepi, dan produk cuan tanpa analisis manual. |
| 28 Nov 2026 | **Mendukung input campuran EDC Fisik & BRILink Mobile** | Owner (`@Jemmi`) | Seluruh 6 gerai menggunakan kedua perangkat tersebut secara bersamaan di lapangan. |
| 28 Nov 2026 | **Tarif global sama untuk 6 gerai, jam tutup fleksibel (cut-off kalender WIB), dan kolom biaya bank (`cost_amount`) aktif sejak v1** | Owner (`@Jemmi`) | Menjawab `OQ-01`–`04` sehingga seluruh gerbang pra-coding terpenuhi dan Keuntungan Bersih akurat sejak hari pertama. |
| 28 Nov 2026 | **Skala: 6 gerai sekarang, target belasan; semua desain harus aman sampai 20 gerai. 1 pegawai per gerai** | Owner (`@Jemmi`) | Rencana ekspansi gerai. |
| 28 Nov 2026 | **Hosting produksi di 1 VPS (app + Postgres + Redis), observability ke Grafana Cloud Free + Sentry Developer, backup harian ke R2; bukan Vercel** | Review pra-coding (perlu konfirmasi `@Jemmi`, `OQ-05`) | Vercel Hobby tidak boleh dipakai komersial; Supabase/Neon Free tidak punya backup harian yang cukup untuk data uang. Detail di `09`. |
| 28 Nov 2026 | **Tarif keuntungan 3 mode (`FLAT_TIER`, `PERCENTAGE` dalam basis points — default Tarik/Setor `2%` min `Rp5.000`, dan `SELL_MINUS_COST` untuk PPOB/Konter), sepenuhnya bisa diubah Owner** | Owner (`@Jemmi`) | Memudahkan tarif Tarik/Setor nominal besar (`Rp500.000 → Rp10.000`) sekaligus fleksibel untuk PPOB admin flat & pulsa/voucher. |
| 28 Nov 2026 | **`OQ-08` & `OQ-09` terkunci: Kasbon, Salah TF (termasuk pasca-transaksi), Dana Talangan, dan Pemisahan Otomatis Uang Fisik vs Non-Tunai masuk v1** | Owner (`@Jemmi`) | Menutup celah uang tertahan di luar laci dan langsung membedakan arus kas fisik vs transfer/QRIS/debit tanpa kerumitan modul saldo 12 bank. |
| 29 Nov 2026 | **Tarif mengikuti prototype RapiUI: mode ke-4 `TIER_STEP`** (`admin = admin dasar + biaya per kelipatan nominal + tambahan antar bank bila provider bukan BRI`) ditambahkan ke `BR-01`; kasir memilih bank/e-wallet/biller/operator spesifik (`transactions.provider`) | Owner (`@Jemmi`) | UI & fitur portal kasir disamakan 1:1 dengan prototype `docs/design-assets/prototype`; tiga mode lama tetap didukung |
| 29 Nov 2026 | **Saldo kas fisik & non-tunai per gerai (`cashBalance`/`nonCashBalance` di prototype) TIDAK masuk v1** | Owner (`@Jemmi`) | Konsisten dengan scope 1.4 (tanpa modul modal awal/saldo); kartu kasir menampilkan **arus hari ini** per `BR-18`, bukan saldo berjalan |
| 29 Nov 2026 | **Koreksi tarif (sore): Owner menentukan sendiri berapa pelanggan bayar per rentang nominal** (`Transfer Rp1.000.000` → tarif `Rp10.000`, total `Rp1.010.000`), **tanpa tambahan otomatis**. Tarif bawaan = tabel `FLAT_TIER` per layanan per rentang; biaya bank (`cost_amount`) dan tambahan antar bank **default Rp0** dan baris "Potongan biaya bank" disembunyikan saat Rp0. Mode `TIER_STEP` tetap tersedia tetapi tidak dipakai sebagai bawaan | Owner (`@Jemmi`) | Menggantikan keputusan pagi "ikut rumus bertingkat prototype"; laba bersih = tarif yang dibayar pelanggan |
| 29 Nov 2026 | **Satu akun penjaga hanya aktif di satu HP (`BR-19`)**: login `STAFF` di perangkat baru mencabut sesi di perangkat lama (HP lama keluar otomatis dengan pesan `CP-023`); Owner tidak dibatasi | Owner (`@Jemmi`) | Mencegah satu akun dipakai bergantian di banyak HP tanpa mengunci pegawai yang HP-nya hilang/lupa keluar |
