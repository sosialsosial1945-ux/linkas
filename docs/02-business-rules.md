# Bagian 2 — Aturan Bisnis & Status Lifecycle

> **Single Source of Truth** untuk seluruh rumus perhitungan, validasi, status entitas, dan konsistensi laporan. Semua unit test (`TC-xxx`) dan kode backend wajib merujuk langsung ke kode `BR-xx` di dokumen ini.

---

## 2.1 Katalog Aturan Bisnis

| ID | Aturan | Rumus / Logika | Contoh Angka | Pengecualian / Catatan | Sumber |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **BR-01** | **Tarif Keuntungan Otomatis (3 Mode)** | Sistem mencari aturan aktif di `profit_rules` berdasarkan `product_id`, `outlet_id` (fallback global jika `null`), dan `min_amount <= principal_amount <= max_amount`. Mendukung 3 `calc_mode`: (1) **`FLAT_TIER`**: `profit = profit_amount`; (2) **`PERCENTAGE`**: `rate_bps` (integer basis points, `2% = 200 bps`) → `raw = ceil((principal * rate_bps) / 10000)`, dibulatkan ke atas ke kelipatan `rounding_unit` (`Rp500`/`Rp1.000`), lalu dijepit `min_profit` dan `max_profit` (opsional); (3) **`SELL_MINUS_COST`**: untuk Pulsa/Voucher/Aksesoris (`harga_jual - harga_modal`); (4) **`TIER_STEP`** *(ditambahkan 29 Nov 2026, mengikuti prototype RapiUI)*: `admin = profit_amount + floor((principal - 1) / tier_step) × tier_fee`, ditambah `interbank_profit_add` bila produk berkelompok `BANK` dan provider yang dipilih kasir bukan **BRI** (*antar bank*); biaya bank efektif = `products.default_cost_amount` + `products.interbank_extra_cost` saat antar bank. Contoh Transfer Bank (dasar `Rp5.000`, `+Rp2.000`/`Rp1.000.000`, antar bank `+Rp5.000`): `Rp500.000` ke BRI → `Rp5.000`; `Rp2.500.000` ke BCA → `Rp14.000`. **Keputusan Owner 29 Nov 2026 (koreksi):** tarif bawaan sistem adalah tabel `FLAT_TIER` per layanan per rentang nominal yang ditentukan Owner (`Transfer Rp1.000.000` → `Rp10.000`, total `Rp1.010.000`) **tanpa tambahan otomatis**; `cost_amount` dan tambahan antar bank default `Rp0`, sehingga laba bersih = tarif yang dibayar pelanggan. `TIER_STEP` tetap tersedia bila Owner kelak ingin memakainya. Pegawai boleh override, namun `is_profit_overridden = true` dan dicatat ke `audit_logs`. | Tarik/Setor `Rp500.000` (`PERCENTAGE` `2%`, min `Rp5.000`, bulat `Rp1.000`) → **`Rp10.000`**; `Rp100.000` → **`Rp5.000`** (kena floor); Token PLN (`FLAT_TIER`) → **`Rp3.000`**; Pulsa modal `Rp10.200` jual `Rp12.000` (`SELL_MINUS_COST`) → **`Rp1.800`** | Perubahan tarif oleh Owner di `SCR-10` **hanya berlaku untuk transaksi baru**; data lama tidak pernah dihitung ulang (*immutable snapshot*). Seluruh perhitungan persentase memakai integer basis points (tanpa `float`). | Diskusi 28 Nov 2026 |
| **BR-02** | **Total Transaksi Pelanggan** | `total_amount = principal_amount + profit_amount` | Tarik `1.000.000` + Keuntungan `10.000` = **`Rp 1.010.000`** | Untuk produk berbasis harga jual (Pulsa/Voucher/Aksesoris): `principal_amount` = harga modal, `profit_amount` = `harga_jual - harga_modal`, `total_amount` = harga jual. | Diskusi 28 Nov 2026 |
| **BR-03** | **Laba Bersih per Transaksi** | `net_profit = profit_amount - cost_amount` | Admin `Rp 10.000` − Biaya Bank `Rp 2.500` = **`Rp 7.500`** | `cost_amount` default `Rp 0` jika tidak ada biaya bank/biller (`OQ-04`). | PDF PRD v1 + Diskusi |
| **BR-04** | **Penyimpanan Uang & Pembulatan** | Seluruh nilai uang disimpan sebagai integer Rupiah (`BIGINT`), **tidak pernah float/desimal**. Tidak ada pembulatan otomatis kecuali input nominal wajib kelipatan Rp 1 (integer). | `1010000` (disimpan), ditampilkan `Rp 1.010.000` | Batas input transaksi: `principal_amount` min `Rp 1.000`, maks `Rp 500.000.000`; `profit_amount` min `Rp 0`, maks `Rp 50.000.000`. | Template 5.3 & PDF PRD v1 |
| **BR-05** | **Kalkulasi Keuntungan Bersih Gerai / Gabungan** | `gross_profit = SUM(net_profit)` hanya untuk transaksi berstatus **`POSTED`**. `total_expense = SUM(expenses.amount)` berstatus **`ACTIVE`**. `net_business_profit = gross_profit - total_expense`. | Gross Profit `Rp 1.420.000` − Pengeluaran `Rp 150.000` = **`Rp 1.270.000`** | Transaksi `PENDING_VOID` dan `VOIDED` **dikecualikan (0)** dari seluruh total aktif. | Diskusi 28 Nov 2026 |
| **BR-06** | **Zona Waktu & Cut-Off Harian** | Semua timestamp disimpan dalam **UTC** (`timestamptz`) di database, dan dikonversi ke **`Asia/Jakarta` (WIB, UTC+7)** saat dikelompokkan per hari (`business_date`). | Transaksi pukul `23:59:50 WIB` tanggal 28 Nov masuk hari **28 Nov**; `00:00:05 WIB` masuk **29 Nov**. | Jika ada gerai luar WIB/24 jam, zona waktu dapat diatur per `outlets.timezone` (`OQ-03`). | Template 2.1 |
| **BR-07** | **Larangan Hapus Permanen (Anti-Hard-Delete)** | Transaksi (`transactions`), permintaan batal (`void_requests`), dan log audit (`audit_logs`) **tidak boleh dihapus permanen (`DELETE`)** oleh role manapun lewat aplikasi maupun API. | Endpoint `DELETE /v1/transactions/:id` **tidak ada**. | Satu-satunya cara membatalkan transaksi adalah lewat alur `PENDING_VOID` → `VOIDED`. | Diskusi 28 Nov 2026 |
| **BR-08** | **Hold Cash Saat Pengajuan Batal** | Saat pegawai mengajukan batal (`POSTED → PENDING_VOID`), sistem **segera menahan (exclude)** `total_amount`, `principal_amount`, dan `net_profit` transaksi tersebut dari **Total Cash, Total Metode Bayar, dan Total Keuntungan Aktif** sambil menampilkannya di indikator terpisah *"Tertahan Menunggu Approval"*. | Cash aktif `Rp 5.000.000`, transaksi `Rp 1.010.000` diajukan batal → Cash aktif langsung jadi **`Rp 3.990.000`**, Tertahan: `Rp 1.010.000`. | Jika Owner **Reject**, nilai `Rp 1.010.000` otomatis kembali masuk ke Cash aktif (`Rp 5.000.000`). | Diskusi 28 Nov 2026 |
| **BR-09** | **Status Akhir Permanen (`VOIDED`)** | Begitu Owner menyetujui pembatalan (`PENDING_VOID → VOIDED`), status `VOIDED` adalah **status akhir (*terminal state*)** yang tidak dapat diubah lagi ke status apapun dan permanen tampil di menu **Transaksi Dibatalkan**. | `VOIDED → POSTED` = **DILARANG** (`409 IMMUTABLE_STATUS`). | Jika ternyata transaksi memang valid, pegawai harus membuat transaksi baru dengan catatan referensi. | Diskusi 28 Nov 2026 |
| **BR-10** | **Pemisahan Tugas Pembatalan (Segregation of Duties)** | Pegawai (`STAFF`) **hanya boleh mengajukan batal**, tidak boleh menyetujui/menolak pembatalan (termasuk milik sendiri maupun pegawai lain). Hanya `OWNER` yang dapat mengeksekusi Approve/Reject. | `STAFF` memanggil `POST /v1/void-requests/:id/approve` → **`403 FORBIDDEN`**. | Owner bisa langsung membatalkan transaksi salah input jika perlu, namun tetap tercatat dengan alasan di `void_requests` & `audit_logs`. | Template 3.3 & Diskusi |
| **BR-11** | **Alokasi Pengeluaran (OpEx)** | Pengeluaran yang diinput `STAFF` otomatis terikat ke `outlet_id` gerainya. Pengeluaran yang diinput `OWNER` dapat memilih 1 gerai spesifik atau **`PUSAT` (`outlet_id = null`)**. | Gaji Kasir Gerai 1 → masuk OpEx Gerai 1; Biaya Server/Bensin Owner → masuk OpEx `PUSAT` (mengurangi Keuntungan Bersih Gabungan 6 Gerai). | Pengeluaran yang salah input hanya bisa di-void oleh Owner (`ACTIVE → VOIDED`), tidak di-hard-delete. | Diskusi 28 Nov 2026 |
| **BR-12** | **Katalog Produk Dinamis & Kategori** | Produk disimpan di tabel master `products`, dikelompokkan dalam kategori: `PERBANKAN`, `EWALLET`, `EMONEY`, `TAGIHAN_PPOB`, `ANGSURAN`, `PULSA_DATA`, `VOUCHER_ACC`, `LAINNYA`. | Menambah produk "Bayar PDAM Tirta" tidak memerlukan deploy kode baru. | Produk yang sudah pernah dipakai transaksi tidak boleh di-hard-delete, cukup set `is_active = false`. | PDF PRD v1 |
| **BR-13** | **Anti-Duplikat Transaksi (Idempotency)** | Setiap request pembuatan transaksi (`API-04`) wajib membawa header `Idempotency-Key` (UUID per klik form). Jika key yang sama masuk lagi dalam 24 jam, server mengembalikan transaksi yang sudah dibuat tanpa menggandakannya. Selain itu, UI menampilkan peringatan lembut (*soft warning*) jika nominal + produk + gerai sama persis diinput dalam 30 detik terakhir. | Double-tap tombol Simpan di jaringan 3G lambat → tetap tersimpan **1 transaksi**. | Pelanggan yang memang sengaja melakukan 2 transaksi identik berturut-turut tetap boleh lanjut setelah konfirmasi *soft warning*. | Template 2.3 & 6.1 |
| **BR-14** | **Aturan AI Business Insights & Fallback** | Engine analitik menghitung metrik deterministik (perbandingan hari ini vs rata-rata 30 hari di hari yang sama, agregasi per hari Senin–Minggu, per jam 00–23 WIB, ranking produk, dan rasio batal). LLM hanya bertugas merangkai narasi rekomendasi dari angka terverifikasi (tidak pernah mengarang angka). Jika LLM gagal/timeout (> 5 detik), tampilkan kartu statistik deterministik secara langsung. | Hari ini Gerai 2 = 68 trx vs rata-rata Jumat 48 trx → **`+41,7% (Ramai)`**. | Minimal 7 hari data untuk pola mingguan; < 7 hari hanya tampil ringkasan hari ini. | Diskusi 28 Nov 2026 |
| **BR-15** | **Keamanan Login & Lockout** | Login 1 pintu memakai `user_code` (case-insensitive, di-trim) + PIN (6 digit untuk Staff) / Password (min 8 karakter untuk Owner). Gagal login **5× berturut-turut** mengunci akun selama **15 menit** dan dicatat di `audit_logs`. | Input `peg-g1-01` disamakan dengan `PEG-G1-01`. | Owner dapat mereset kunci/PIN pegawai dari `SCR-10`. | Template 7.3 & 7.5 |
| **BR-16** | **Offboarding & Pencabutan Sesi Instan** | Saat Owner menonaktifkan akun (`is_active = false`), seluruh token/sesi aktif akun tersebut **langsung dicabut (*revoked*)** dalam ≤ 1 menit, sementara seluruh data transaksi historisnya tetap utuh. | Pegawai resign dinonaktifkan jam 14:00 → request berikutnya jam 14:01 langsung ditolak `401 UNAUTHORIZED`. | Data `created_by` tetap merujuk ke user tersebut agar jejak audit tidak putus. | Template 3.3 & 7.5 |
| **BR-17** | **Uang Belum Kembali (Kasbon, Salah TF, Dana Talangan)** | Dicatat di `receivables` (dan cicilannya di `receivable_payments`) dengan kategori `KASBON`, `SALAH_TF`, atau `DANA_TALANGAN`. **Salah TF** dapat dibuat langsung **atau ditautkan dari transaksi yang sudah tercatat (`source_transaction_id`)** ketika kesalahan baru disadari belakangan. Status: `OPEN → PARTIAL → SETTLED` (lunas) atau `WRITTEN_OFF` (hanya Owner; otomatis dicatat sebagai kerugian/pengeluaran agar Keuntungan Bersih akurat). Dilarang hard delete (`BR-07`). | Pegawai sadar transaksi Transfer `Rp1.000.000` salah rekening → klik **Catat Salah TF** → masuk daftar Uang Belum Kembali (`OPEN Rp1.000.000`). Jika penerima kembalikan `Rp1.000.000` → `SETTLED`; jika hangus → Owner klik **Jadikan Kerugian** (`WRITTEN_OFF`). | Tidak menggelembungkan keuntungan aktif; sisa uang tertahan (`remaining_amount = amount - paid_amount`) tampil terpisah per gerai & gabungan di Dashboard Owner. | Diskusi 28 Nov 2026 (`OQ-08`) |
| **BR-18** | **Pemisahan Otomatis Uang Fisik (Laci) vs Non-Tunai (TF/QRIS/Debit)** | Setiap transaksi `POSTED` otomatis dikelompokkan dampaknya ke **Arus Uang Fisik Tunai (Laci)** dan **Total Non-Tunai** per metode bayar: (1) Setor/Transfer/PPOB/Pulsa bayar `CASH` → **Tunai Fisik Masuk (`+total_amount`)**; (2) **Tarik Tunai** (pelanggan ambil uang tunai dari laci) → **Tunai Fisik Keluar (`-principal_amount`)** (admin tunai `+profit_amount`, bersih keluar `-(principal_amount - profit_amount)` bila dipotong langsung) sementara dana masuk tercatat di kanal Non-Tunai (`Transfer`/`Debit`/`QRIS`); (3) Transaksi selain Tarik Tunai dengan metode `TRANSFER`/`QRIS`/`DEBIT_EDC` → **Tunai Fisik `Rp0`**, masuk ke **Non-Tunai** sesuai kanal; (4) Pengeluaran kios tunai → **Tunai Fisik Keluar (`-amount`)**; (5) Pelunasan Kasbon/Salah TF/Talangan tunai → **Tunai Fisik Masuk (`+amount`)**. | Hari ini Setor Cash `+Rp12.000.000`, Tarik Tunai `-Rp8.000.000` (admin `+Rp160.000`), Pengeluaran Cash `-Rp45.000` → **Arus Bersih Uang Fisik Hari Ini = `+Rp4.115.000`**; terpisah dari Transfer `Rp25.000.000`, QRIS `Rp3.200.000`, dan Debit `Rp9.500.000`. | Menghindari kerumitan saldo 12 rekening bank, namun Owner dan pegawai langsung bisa membedakan berapa pergerakan uang fisik laci vs non-tunai setiap hari. | Diskusi 28 Nov 2026 (`OQ-09`) |
| **BR-19** | **Satu Akun Penjaga, Satu Perangkat** | Akun `STAFF` hanya boleh memiliki **satu sesi aktif**. Saat akun `STAFF` berhasil masuk (termasuk demo-login), seluruh sesi aktif lain milik akun itu langsung dicabut (`user_sessions.revoked_at = now()`) dan dicatat di `audit_logs` (`SESSION_REPLACED`, tanpa token). Perangkat lama yang mencoba lanjut menerima `401 SESSION_REPLACED` (`CP-023`) dan diarahkan ke halaman masuk. Akun `OWNER` tidak dibatasi (boleh laptop + HP). | Rina masuk di HP A jam 08:00, lalu masuk di HP B jam 09:00 → HP A otomatis keluar saat dibuka; hanya HP B yang aktif. | Model "login baru menggantikan sesi lama" dipilih agar pegawai yang HP-nya hilang atau lupa keluar tidak terkunci sampai sesi 12 jam kedaluwarsa. Dua tab di browser yang sama tetap dianggap satu perangkat (cookie yang sama). | Keputusan Owner 29 Nov 2026 |

---

## 2.2 Entitas & Status Lifecycle

### A. Entitas `transactions`

| Dari Status | Ke Status | Pemicu | Siapa | Syarat | Efek Samping |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `—` | `POSTED` | Simpan transaksi baru | `STAFF` / `OWNER` | Field wajib valid (`2.3`), `Idempotency-Key` unik | Masuk Total Transaksi, Total Metode Bayar, & Keuntungan Aktif; catat audit jika profit di-override |
| `POSTED` | `PENDING_VOID` | Ajukan pembatalan | `STAFF` (gerai sendiri) | Alasan wajib diisi (min 5 karakter) | Buat entri `void_requests (PENDING)`; **hold nilai uang & keuntungan dari total aktif**; kirim notifikasi/badge ke Owner; catat `audit_logs` |
| `PENDING_VOID` | `VOIDED` | Setujui pembatalan (*Approve*) | `OWNER` | `void_requests.status == PENDING` | Update `void_requests = APPROVED`; permanen masuk daftar **Transaksi Dibatalkan**; nilai tetap 0 di total aktif; catat `audit_logs` |
| `PENDING_VOID` | `POSTED` | Tolak pembatalan (*Reject*) | `OWNER` | `void_requests.status == PENDING` | Update `void_requests = REJECTED`; **nilai uang & keuntungan kembali masuk total aktif**; catat `audit_logs` |
| `POSTED` | `VOIDED` | Pembatalan langsung oleh Owner | `OWNER` | Alasan wajib diisi (min 5 karakter) | Buat `void_requests (APPROVED)` otomatis; langsung masuk **Transaksi Dibatalkan**; catat `audit_logs` |

- **Transisi yang DILARANG**:
  - `VOIDED → POSTED` (dilarang — status akhir permanen)
  - `VOIDED → PENDING_VOID` (dilarang)
  - `PENDING_VOID → PENDING_VOID` (dilarang — tidak boleh ajukan dobel)
  - Penghapusan baris (`DELETE`) pada status apapun (dilarang total)
- **Status Akhir (*Terminal State*)**: `VOIDED`.

### B. Entitas `void_requests`
- Lifecycle: `PENDING` → `APPROVED` *(final)* atau `REJECTED` *(final)*.
- Transisi terlarang: `APPROVED → PENDING/REJECTED`, `REJECTED → APPROVED/PENDING`. Jika transaksi yang sempat ditolak batalnya ingin diajukan lagi, sistem membuat baris `void_requests` baru sehingga histori penolakan sebelumnya tetap terjaga.

### C. Entitas `expenses`
- Lifecycle: `ACTIVE` → `VOIDED` *(final, hanya oleh `OWNER` dengan alasan wajib)*.

### D. Entitas `users`
- Lifecycle: `ACTIVE` ↔ `INACTIVE` (oleh `OWNER`; saat `INACTIVE`, seluruh sesi aktif langsung dicabut per `BR-16`).

### E. Entitas `user_sessions`
- Lifecycle: `AKTIF` → `DICABUT` (`revoked_at` terisi) lewat logout (`API-02`), offboarding (`BR-16`), atau login akun `STAFF` di perangkat lain (`BR-19`); atau `KEDALUWARSA` (`expires_at` lewat). Tidak ada transisi balik; login selalu membuat baris sesi baru.

---

## 2.3 Validasi Data

### Validasi per Field
| Field | Format & Tipe | Panjang / Range | Wajib? | Unik? | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `users.user_code` | Alfanumerik + `-`, uppercase | 3–20 karakter (misal `OWN-01`, `PEG-G1-01`) | Ya | Ya | Disimpan uppercase, input di-trim |
| `users.pin_or_password` | Staff: 6 digit angka; Owner: min 8 karakter alfanumerik | Staff: 6; Owner: 8–64 | Ya | Tidak | Disimpan sebagai hash Argon2id / bcrypt |
| `transactions.principal_amount` | `BIGINT` (Rupiah) | `1.000` s.d. `500.000.000` | Ya | Tidak | Harus integer positif |
| `transactions.profit_amount` | `BIGINT` (Rupiah) | `0` s.d. `50.000.000` | Ya | Tidak | Diisi otomatis dari `BR-01`, boleh override |
| `transactions.cost_amount` | `BIGINT` (Rupiah) | `0` s.d. `50.000.000` | Ya (default `0`) | Tidak | Tidak boleh negatif |
| `transactions.channel` | Enum | `EDC_FISIK`, `BRILINK_MOBILE`, `LAINNYA` | Ya | Tidak | — |
| `transactions.payment_method` | Enum | `CASH`, `TRANSFER`, `QRIS`, `DEBIT_EDC` | Ya | Tidak | — |
| `transactions.reference_no` | String alfanumerik | Maks 40 karakter | Opsional | Tidak | No referensi struk (maks 4 digit akhir jika no rekening/kartu pelanggan per UU PDP) |
| `transactions.note` | String bebas | Maks 200 karakter | Opsional | Tidak | Sanitasi XSS di server |
| `void_requests.reason` | String bebas | 5–300 karakter | Ya | Tidak | Tidak boleh spasi kosong |
| `expenses.amount` | `BIGINT` (Rupiah) | `500` s.d. `500.000.000` | Ya | Tidak | Integer positif |
| `expenses.receipt_url` | File JPG/PNG/WebP | Maks 5 MB (dikompresi ke ≤ 500 KB) | Opsional | Tidak | Disimpan di private object storage |

### Validasi Antar-Field
- Filter tanggal laporan: `end_date >= start_date`, dan rentang maksimal ekspor adalah `90 hari` per unduhan.
- `profit_rules`: `max_amount >= min_amount`, dan rentang nominal untuk pasangan `(outlet_id, product_id)` yang sama **tidak boleh tumpang tindih (*overlap*)**. Jika `calc_mode = 'PERCENTAGE'`, maka `rate_bps` wajib `1` s.d. `2500` (`0,01%` s.d. `25%`), `rounding_unit` salah satu dari `1`, `500`, atau `1000`, dan jika `max_profit` terisi maka `max_profit >= min_profit`.
- Jika `users.role == STAFF`, maka `outlet_id` wajib terisi dan merujuk ke gerai aktif.

---

## 2.4 Kalkulasi, Konsistensi Laporan & Rekonsiliasi

### Daftar Laporan Utama (Default Filter: **Hari Ini WIB**, Semua Gerai untuk Owner)
1. **Ringkasan Dashboard Owner (`SCR-06`)**:
   - `Keuntungan Bersih` = `SUM(net_profit [POSTED]) - SUM(expenses [ACTIVE])`
   - `Keuntungan Kotor` = `SUM(net_profit [POSTED])`
   - `Total Perputaran` = `SUM(total_amount [POSTED])`, dirinci per `payment_method` (`Cash`, `Transfer`, `QRIS`, `Debit/EDC`)
   - `Total Pengeluaran` = `SUM(expenses [ACTIVE])`
   - `Transaksi Tertahan` = `COUNT & SUM(total_amount [PENDING_VOID])` *(badge terpisah, tidak masuk angka aktif)*
2. **Perbandingan 6 Gerai (`SCR-06`)**: Kolom: Nama Gerai, Jumlah Transaksi (`POSTED`), Total Cash, Total Non-Cash, Keuntungan Kotor, Pengeluaran Gerai, Keuntungan Bersih, Jumlah Batal (`VOIDED`), Status Pending Batal.
3. **Laporan Transaksi & Filter (`SCR-07`)**: Daftar transaksi rinci dengan subtotal dinamis sesuai filter aktif.
4. **Laporan Transaksi Dibatalkan (`SCR-08`)**: Daftar permanen transaksi `VOIDED` (total nominal dibatalkan, total potensi untung dibatalkan, alasan, pegawai, approver).

### Invarian Konsistensi (Angka yang Wajib Selalu Cocok)
1. `SUM(Keuntungan Kotor per 6 Gerai) == Keuntungan Kotor Gabungan`.
2. `SUM(Pengeluaran per 6 Gerai) + Pengeluaran Pusat == Total Pengeluaran Gabungan`.
3. `Keuntungan Kotor Gabungan - Total Pengeluaran Gabungan == Keuntungan Bersih Gabungan`.
4. `Total Perputaran == Cash + Transfer + QRIS + Debit/EDC` (khusus status `POSTED`).
5. `Total Semua Baris Transaksi == Jumlah POSTED + Jumlah PENDING_VOID + Jumlah VOIDED`.

### Rekonsiliasi v1
- Karena v1 belum menggunakan modul saldo bank, rekonsiliasi ringan dilakukan harian oleh Owner dengan membandingkan **Total Keuntungan & Jumlah Transaksi di Aplikasi** terhadap **Total Settlement Harian EDC & Riwayat BRILink Mobile** (rekonsiliasi otomatis via impor mutasi bank masuk backlog v2).
