# Bagian 7, 8 & 9 — Keamanan, Privasi, Testing/UAT & Rilis Operasional

---

# Bagian 7 — Keamanan, Privasi & Legal

## 7.1 Inventaris Data Pribadi (Prinsip Minimalisasi UU PDP)

> Prinsip utama: **Data yang tidak benar-benar dibutuhkan tidak dikumpulkan.** Nama lengkap pelanggan, NIK, dan nomor rekening/kartu pelanggan **tidak disimpan penuh**.

| Data | Contoh | Kenapa Perlu | Disimpan Di | Dienkripsi? | Siapa Bisa Lihat | Retensi |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| Nama & ID Pegawai | `Budi`, `PEG-G1-01` | Identifikasi pencatat & audit | PostgreSQL (`users`) | TLS + At-Rest | Owner & diri sendiri | Selama aktif + arsip audit 5 tahun |
| PIN / Password | `******` | Autentikasi login | PostgreSQL (`password_hash`) | **Hash Argon2id/bcrypt** | Tidak ada (one-way hash) | Selama akun aktif |
| Nomor referensi / 4 digit akhir tujuan | `REF8821` / `**4912` | Penelusuran bila ada sengketa struk | PostgreSQL (`transactions`) | TLS + At-Rest | Owner & Pegawai gerai | 5 tahun |
| Foto nota pengeluaran | `nota-kertas.webp` | Bukti pengeluaran operasional | Private Object Storage | TLS + At-Rest + Signed URL | Owner & Pegawai gerai | 2 tahun |
| IP Address | `103.x.x.x` | Investigasi keamanan & lockout | PostgreSQL (`audit_logs`) | TLS + At-Rest | Owner / Admin Teknis | 2 tahun |

---

## 7.2 Threat Model Sederhana

| Ancaman | Pelaku Potensial | Dampak | Pencegahan | Deteksi | Respons |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Pegawai hapus transaksi untuk menggelapkan cash** | Pegawai internal | Kebocoran uang tunai & laporan palsu | Tidak ada endpoint `DELETE`; wajib `PENDING_VOID` → Approval Owner; `VOIDED` permanen (`BR-07`–`BR-10`) | Badge approval & AI anomaly alert jika rasio batal > 5% | Owner tolak batal / audit gerai |
| **Pegawai mengintip omzet/profit gerai lain (IDOR)** | Pegawai internal | Kebocoran rahasia bisnis | Server selalu memaksa `WHERE outlet_id = session.outlet_id` untuk role `STAFF` (`3.3`) | Log `403 FORBIDDEN` berulang | Investigasi & nonaktifkan akun |
| **Brute-force ID & PIN 6 digit** | Pihak luar / mantan pegawai | Akses tidak sah | Rate limit 10 req/15 menit/IP + lockout akun 5× gagal selama 15 menit (`BR-15`) | Log `LOGIN_LOCKED` | Reset PIN & cabut sesi |
| **Mantan pegawai masih login setelah resign** | Mantan pegawai | Sabotase input palsu | Offboarding set `is_active = false` + revoke semua `user_sessions` instan (`BR-16`) | Log percobaan akses `ACCOUNT_INACTIVE` | Pastikan PIN gerai lain aman |
| **Manipulasi tarif/keuntungan diam-diam** | Pegawai internal | Margin berkurang | Flag `is_profit_overridden = true` + catat nilai lama/baru di `audit_logs` (`BR-01`) | Filter & review transaksi override di Owner | Teguran / kunci hak override jika perlu |

---

## 7.3 Security Checklist (Berbasis OWASP Top 10)

- [x] Otorisasi dicek di server untuk setiap request API (`API-01`–`API-16`); menyembunyikan tombol di UI tidak dianggap proteksi (terverifikasi `AuthUser`/`OwnerUser` Rust + live OWASP audit 7/7).
- [x] Pencegahan IDOR: `STAFF` tidak bisa mengakses data gerai lain dengan mengubah `outletId` atau `transactionId` di URL/body (`TC-016` lolos live).
- [x] Validasi dan sanitasi semua input menggunakan validator ketat di server (Rust typed DTO + domain validators + Zod).
- [x] Seluruh query database menggunakan parameterized query SQLx/Drizzle (aman dari SQL Injection).
- [x] PIN/Password di-hash memakai Argon2id/scrypt; rate limit 10 req/15 menit/IP & lockout 5× gagal aktif pada `API-01`.
- [x] HTTPS otomatis di Caddy produksi (`TLS 1.2+`); cookie `HttpOnly`, `Secure` (prod), `SameSite=Lax`.
- [x] Zero secret di repo Git atau kode client (`NEXT_PUBLIC_*` bersih; CI gate memblokir `.env`).
- [x] Security headers aktif (`CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`) & CSRF Origin guard ketat (`403 FORBIDDEN_ORIGIN`).
- [ ] Upload nota dicek MIME type, ekstensi, & batas ukuran (≤ 5 MB), disimpan di private bucket (menunggu aktivasi Cloudflare R2).
- [x] Pemindaian dependensi rutin (`npm audit --omit=dev --audit-level=high` = **0 kerentanan** + CI GitHub Actions).
- [x] Pesan error 5xx tidak pernah membocorkan stack trace, query SQL, atau struktur internal ke user (`CP-020`).
- [x] Audit log aktif untuk seluruh aksi sensitif (`siapa`, `apa`, `kapan`, `old_value`, `new_value`) dan tampil di `SCR-10`.
- [x] Observability terkunci (`docs/09` bagian 6): konfigurasi Grafana menonaktifkan anonymous access, public dashboard, dan embedding (`docker-compose.yml`).
- [x] Metrik & log internal tidak publik: Prometheus, Loki, dan Jaeger hanya di jaringan internal; endpoint `/metrics*`, `/logs*`, `/debug*`, `/internal*` diblokir `404` di Next.js middleware & Caddy; metrik bebas PII/secret.
- [x] Log terstruktur masking data sensitif (nomor WA/HP, PIN, OTP, token, payload QRIS EMV, kredensial) — lolos unit test Rust & Node + OTel Collector `attributes/drop_pii`.

---

## 7.4 Privasi & Regulasi

- **Status Regulasi BI/OJK**: Aplikasi LinkKas **tidak menampung, memegang, maupun menyalurkan dana** dan tidak memproses pembayaran; aplikasi ini 100% alat pencatatan internal (*internal bookkeeping*), sehingga tidak memerlukan izin PJP/payment gateway BI/OJK.
- **Kepatuhan UU PDP (UU No. 27/2022)**:
  - Tidak menyimpan NIK, foto KTP, nomor kartu ATM penuh, atau nomor rekening penuh pelanggan (cukup 4 digit terakhir jika dibutuhkan untuk referensi struk).
  - Menyediakan halaman ringkas **Kebijakan Privasi & Ketentuan Penggunaan Internal** bagi pegawai.
  - Lokasi server database diutamakan region Asia Tenggara (`ap-southeast-1` Singapura / `ap-southeast-3` Jakarta) dengan enkripsi at-rest.
- **Kepemilikan Data**: Seluruh data transaksi milik **Owner (`@Jemmi`)** dan dapat diekspor penuh kapan saja (`API-16`).

---

## 7.5 Akun & Akses

- **Metode Login**: `user_code` + PIN 6 digit (Pegawai) atau Password ≥ 8 karakter (Owner). Reset PIN/Password pegawai hanya dilakukan oleh Owner lewat `SCR-10`.
- **Durasi Sesi**: Pegawai **12 jam** (auto-logout setelah melewati jam operasional); Owner **7 hari** (sliding session).
- **Multi-Perangkat**: Owner boleh login di HP + Laptop bersamaan; Pegawai disarankan 1 perangkat aktif (sesi lama otomatis dicabut saat login di perangkat baru jika diaktifkan di pengaturan).
- **Prosedur Offboarding**: Owner klik *Nonaktifkan Akun* di `SCR-10` → sesi terputus seketika (`BR-16`), data transaksi lama tetap utuh.

---

# Bagian 8 — Testing & UAT

## 8.1 Strategi Test

| Lapisan | Yang Dites | Tool | Otomatis? | Target Cakupan |
| :--- | :--- | :--- | :---: | :--- |
| **Unit Test** | Seluruh rumus aturan bisnis (`BR-01` s.d. `BR-16`), formatter Rupiah, cut-off WIB | Vitest | Ya | **100% untuk `src/lib/domain/`** |
| **Integrasi** | API endpoint + PostgreSQL test DB (RBAC, isolasi gerai, transaksi atomik approval batal, idempotency) | Vitest + Supertest/Next test | Ya | **100% endpoint kritis (`API-01`–`12`)** |
| **End-to-End (E2E)** | Alur penuh: Login 1 pintu → Input transaksi → Ajukan batal (hold cash) → Login Owner → Approve/Reject → Cek arsip permanen | Playwright | Sebagian | Semua *Must-have* stories (`US-001`–`007`) |
| **Manual / Eksploratif** | Kecepatan keypad `000` di HP Android murah, tampilan terang, jaringan 3G/offline, & **audit kepatuhan UX Copy Style Guide (`4.7`)** | Perangkat nyata | Tidak | Checklist 10 state (`4.5`) & UX Copy (`4.7`–`4.8`) |

---

## 8.2 Daftar Test Case Inti (`TC-001` s.d. `TC-021`)

| ID | Story / BR | Kondisi Awal | Langkah | Hasil yang Diharapkan | Tipe |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-001` | `US-001`, `BR-15` | Akun `OWN-01` aktif | Login `OWN-01` + kata sandi benar | Redirect ke `/owner/dashboard`, cookie `HttpOnly` terpasang | Positif |
| `TC-002` | `US-001`, `BR-15` | Akun `PEG-G1-01` aktif (Gerai 1) | Login `peg-g1-01` (lowercase) + PIN benar | Auto-uppercase, redirect ke `/kasir` (Gerai 1) | Batas |
| `TC-003` | `US-001`, `BR-15` | Akun aktif | Input PIN salah 5× berturut-turut | Percobaan ke-5 mengembalikan `423 ACCOUNT_LOCKED` (`CP-003`) selama 15 menit | Negatif |
| `TC-004` | `US-001`, `BR-16` | `PEG-G1-01` sedang login | Owner nonaktifkan akun → pegawai akses `API-05` | Ditolak `401/403 ACCOUNT_INACTIVE` (`CP-002`), sesi tercabut | Negatif |
| `TC-005` | `US-002`, `BR-01`, `BR-02` | Tarif tarik tunai `Rp500.001 – Rp1.000.000` = `Rp10.000` | Input Tarik Tunai `Rp1.000.000`, metode `DEBIT_EDC` | `profitAmount = 10000`, `totalAmount = 1010000`, tampil `Rp1.010.000`, status `POSTED` | Positif |
| `TC-006` | `US-002`, `BR-01` | Tarif default `Rp10.000` | Pegawai ubah profit jadi `Rp15.000` lalu simpan | Tersimpan dengan `isProfitOverridden = true` + tercatat di `audit_logs` | Batas |
| `TC-007` | `US-002`, `BR-04` | Form kosong | Input nominal `0`, `-5000`, atau `500` (< min `Rp1.000`) | Ditolak `400 VALIDATION_ERROR` (`CP-006`) | Negatif |
| `TC-008` | `US-002`, `BR-13` | Jaringan lambat | Kirim `API-04` 2× dengan `Idempotency-Key` sama | Hanya 1 baris tersimpan di DB, response ke-2 mengembalikan transaksi yang sama | Batas |
| `TC-009` | `US-004`, `BR-08` | Cash aktif Gerai 1 = `Rp5.000.000`, ada `TX-1` (`Rp1.010.000`, untung `Rp10.000`) | Pegawai ajukan batal `TX-1` dengan alasan `"Salah ketik"` | Status jadi `PENDING_VOID`; Cash aktif langsung turun ke `Rp3.990.000`; banner tertahan `Rp1.010.000` muncul (`CP-004`) | Positif |
| `TC-010` | `US-004`, `BR-07` | `TX-1` berstatus `POSTED` | Pegawai ajukan batal dengan alasan `"abc"` (< 5 karakter) | Ditolak `400 INVALID_REASON` (`CP-008`) | Negatif |
| `TC-011` | `US-005`, `BR-10` | `TX-1` berstatus `PENDING_VOID` | Pegawai mencoba memanggil `API-07` (Approve) | Ditolak `403 FORBIDDEN` | Negatif |
| `TC-012` | `US-005`, `BR-09` | `TX-1` berstatus `PENDING_VOID` | Owner klik **Setujui Batal** | Status jadi permanen `VOIDED`, muncul di tab transaksi dibatalkan, cash dan profit tetap tidak memasukkan `TX-1` | Positif |
| `TC-013` | `US-005`, `BR-08` | `TX-2` berstatus `PENDING_VOID` | Owner klik **Tolak Batal** | Status kembali `POSTED`, cash dan profit aktif otomatis naik kembali sebesar `TX-2` | Positif |
| `TC-014` | `US-005`, `BR-09` | `TX-1` sudah `VOIDED` | Owner/API mencoba ubah kembali ke `POSTED` atau hapus | Ditolak `409 IMMUTABLE_STATUS` (`CP-019`) | Negatif |
| `TC-015` | `US-006`, `BR-05`, `BR-11` | Gross profit Gerai 1 = `Rp500.000` | Input pengeluaran kertas struk `Rp50.000` | `netBusinessProfit` Gerai 1 = `Rp450.000` | Positif |
| `TC-016` | `US-007`, `3.3` | Login sebagai `PEG-G1-01` (Gerai 1) | Panggil `GET /api/v1/transactions?outletId=<G2>` | Server mengabaikan param `outletId` dan hanya mengembalikan data Gerai 1 (zero leak) | Negatif |
| `TC-017` | `US-007`, `BR-06` | Transaksi pukul `23:58 WIB` (16:58 UTC) | Cek laporan hari tersebut vs besok | Masuk `business_date` hari WIB yang benar, bukan hari UTC | Batas |
| `TC-018` | `US-008`, `BR-14` | `GEMINI_API_KEY` invalid / timeout | Owner buka `API-12` (AI Insights) | Tetap HTTP 200 dengan `source: "DETERMINISTIC_FALLBACK"`, dashboard tidak crash | Negatif |
| `TC-019` | `US-009`, `BR-01` | Ada transaksi lama dengan profit `Rp10.000` | Owner ubah tarif produk tersebut jadi `Rp12.000` | Transaksi lama tetap `Rp10.000`; transaksi baru memakai `Rp12.000` | Batas |
| `TC-020` | `US-010`, `2.4` | Filter 1 minggu, 6 gerai | Klik **Download Excel** (`.xlsx`) | Jumlah baris dan total keuntungan di Excel cocok 100% dengan angka di `SCR-06` | Positif |
| `TC-022` | `BR-19` | Akun `PEG-G1-01` sudah masuk di HP A | Masuk dengan akun yang sama di HP B, lalu buka kembali HP A | HP B aktif normal; HP A menerima `401 SESSION_REPLACED`, diarahkan ke `SCR-01` dengan banner `CP-023`; `audit_logs` berisi `SESSION_REPLACED`; akun `OWN-01` tetap bisa aktif di 2 perangkat | Positif |
| `TC-021` | `4.7`, `4.8` | Seluruh layar `SCR-01`–`10` | Audit teks UI, formatter mata uang, tanggal, waktu, & dialog konfirmasi | 100% patuh UX Copy Style Guide: `Rp1.000` tanpa spasi, `Anda` (bukan `kamu`), `tidak` (bukan `gak`), sentence case untuk header/dialog, Title Case untuk CTA container, format `28 Nov 2026` & `14:35 WIB`, en-dash ` – ` untuk rentang, 0 emoji di product copy, 0 kata `"Yakin"` di konfirmasi, 0 `!` di pesan error | Positif |

---

## 8.3 Test Matrix Perangkat & Kondisi
- **Perangkat**: HP Android entry-level (RAM 2–3 GB, layar 360px), HP Android mid-range, iPhone Safari, Laptop Chrome 1366×768.
- **Jaringan**: 4G normal, 3G lambat (throttled Chrome DevTools), putus sinyal di tengah pengisian form.
- **Skala Data**: Akun kosong (0 transaksi), akun uji dengan 10.000+ transaksi di 6 gerai (uji kecepatan filter dan pagination).

## 8.4 Data Uji (Seed)
- Seed otomatis menyediakan: 6 gerai (`G1`–`G6`), 1 akun Owner (`OWN-01`), 6 akun Pegawai (`PEG-G1-01`–`PEG-G6-01`), 15+ produk master lengkap (Perbankan, e-Wallet, PPOB, Angsuran, Pulsa & Paket Data, Voucher), tabel tarif contoh, dan 30 hari data transaksi sintetis realistis agar pola hari ramai dan sepi AI Insights langsung bisa diuji.
- **Aturan Keras**: Data transaksi asli production tidak pernah disalin ke environment dev.

## 8.5 UAT Bersama Pengguna Asli
- **Peserta**: Owner (`@Jemmi`) + 2 pegawai dari 2 gerai pilot.
- **Skenario Berupa Tugas Nyata** (tanpa diarahkan tombolnya):
  1. *"Masuk ke LinkKas pakai kode pengguna Anda, lalu catat pelanggan tarik tunai Rp1.000.000 melalui EDC."*
  2. *"Catat pelanggan bayar Token PLN Rp100.000 dengan metode QRIS."*
  3. *"Anggap tadi salah ketik nominal, ajukan pembatalan untuk transaksi terakhir."*
  4. *(Owner)* *"Cek berapa keuntungan bersih Gerai 1 hari ini, setujui pembatalan tadi, lalu cek apakah transaksinya tetap tercatat di arsip transaksi dibatalkan."*
  5. *(Owner)* *"Lihat di AI Business Insights hari apa paling ramai, lalu download laporan minggu ini dalam format Excel."*
- **Kriteria Lulus UAT**: ≥ 90% tugas berhasil tanpa dibantu, rata-rata input transaksi ≤ 10 detik, 100% lolos audit UX Copy (`TC-021`), dan **0 bug P0/P1**.

## 8.6 Definisi Bug & Prioritas

| Level | Definisi | Contoh | Boleh Rilis? |
| :--- | :--- | :--- | :---: |
| **P0 (Blocker)** | Data keuangan salah, duit bocor/hilang, celah otorisasi/keamanan | Transaksi `PENDING_VOID` masih masuk total cash; pegawai bisa approve batal sendiri atau lihat gerai lain | **TIDAK** |
| **P1 (Critical)** | Alur utama gagal tanpa workaround | Tidak bisa login; tombol Simpan error; tidak bisa approve pembatalan | **TIDAK** |
| **P2 (Major)** | Mengganggu tapi ada jalan lain | Filter metode bayar kurang rapi; ekspor CSV lambat | Ya, dengan catatan perbaikan cepat |
| **P3 (Minor)** | Kosmetik / minor UX | Salah ketik label; jarak margin sedikit miring | Ya |

---

# Bagian 9 — Rilis, Operasional & Support

## 9.1 CI/CD & Deployment
- **Quality Gate PR (GitHub Actions)**: `npm run lint` → `npm run typecheck` → `npm run test:unit` → `npm run build` wajib hijau sebelum merge.
- **Branch → Environment**: `staging` auto-deploy ke URL Staging (untuk QA/UAT); `main` deploy ke Production setelah approval Owner.
- **Rollback**: Deploy ke VPS memakai build berversi; rollback = jalankan ulang build sebelumnya (target < 5 menit). Migrasi database mengikuti pola *expand-and-contract* (hanya tambah kolom/tabel baru yang backward-compatible agar rollback kode tidak mematahkan DB).

## 9.2 Rencana Rilis Bertahap (Low-Risk Rollout)
1. **Tahap 1 — Internal QA (3 hari)**: Developer + Owner mengetes semua `TC-001`–`TC-020` di Staging.
2. **Tahap 2 — Pilot 2 Gerai (2 minggu)**: Jalankan di 2 gerai terpilih (`OQ-06`) paralel dengan buku catatan selama 3 hari pertama, lalu lepas buku di hari ke-4 jika angka cocok.
   - *Kriteria naik ke tahap berikutnya*: 2 minggu berjalan dengan **0 bug P0/P1**, kepatuhan input ≥ 90%, dan pegawai nyaman (≤ 10 detik/transaksi).
3. **Tahap 3 — Rollout Penuh 6 Gerai**: Aktifkan 4 gerai sisanya secara serentak setelah briefing 30 menit.

## 9.3 Cutover dari Buku Manual
- Karena v1 **tidak membutuhkan migrasi saldo modal awal**, cutover sangat bersih: mulai **Tanggal 1 bulan baru (atau hari Senin pukul 00:00 WIB)**, seluruh gerai pilot mulai mencatat transaksi baru di LinkKas sejak transaksi pertama hari itu.
- **Rencana Mundur (*Fallback*)**: Buku tulis tetap tersedia di laci selama 7 hari pertama pilot jika terjadi gangguan internet/aplikasi berkepanjangan.

## 9.4 Monitoring & Alert

| Yang Dipantau | Ambang Alert | Dikirim Ke | Tindakan Pertama |
| :--- | :--- | :--- | :--- |
| Aplikasi / API Down | > 2 menit tidak merespons `/api/health` | WA / Email Dev & Owner | Jalankan Runbook 9.6 #1 |
| Error Rate 5xx | > 5% dalam 10 menit | Email / Sentry alert | Cek log & rollback jika baru deploy |
| Backup Database Gagal | 1× gagal | Email Dev & Owner | Jalankan backup manual & cek kuota DB |
| Lonjakan `PENDING_VOID` belum direview | > 10 ajuan menggantung > 6 jam | Badge Dashboard Owner | Owner review di `SCR-08` |

## 9.5 Backup & Pemulihan
- **Backup**: `pg_dump` harian 01:00 WIB, terenkripsi, disimpan di Cloudflare R2 (30 harian + 12 bulanan). Detail di `09-infra-observability-reliability.md` bagian 1.4. Neon Free hanya punya restore point-in-time 6 jam, jadi tidak dihitung sebagai backup.
- **Target**: **RPO ≤ 24 jam**, **RTO ≤ 2 jam**.
- **Uji Restore**: Wajib dites 1× sebelum rilis penuh ke database staging, lalu dijadwalkan ulang tiap 3 bulan.

### Menjalankan backup (`infra/scripts/backup-db.sh`)

Prasyarat di server: `pg_dump` versi mayor >= database (untuk Neon PostgreSQL 18 wajib `postgresql-client-18` / `postgresql@18`; skrip otomatis mendeteksi path v18 dan menyetel `PGSSLROOTCERT=system` untuk `sslmode=verify-full`), `openssl`, dan `aws` CLI (mode `BACKUP_MODE=r2`; tersedia juga `BACKUP_MODE=local` untuk arsip terenkripsi lokal).

Pasang cron 01:00 WIB dengan file env `chmod 600` (jangan menaruh secret di crontab):

```bash
sudo install -d -m 700 -o linkkas -g linkkas /var/lib/linkkas
# /etc/cron.d/linkkas-backup
CRON_TZ=Asia/Jakarta
0 1 * * * linkkas set -a; . /etc/linkkas/backup.env; set +a; /opt/linkkas/infra/scripts/backup-db.sh >> /var/log/linkkas-backup.log 2>&1
```

Script menulis epoch sukses terakhir ke `BACKUP_STATE_FILE`
(default `/var/lib/linkkas/backup-last-success`). Aplikasi membaca file itu
tiap 5 menit dan melaporkannya sebagai `linkkas_backup_last_success_timestamp_seconds`,
sumber alert **LinkKasBackupHarianTidakJalan** (> 26 jam tanpa sukses).
Kalau file belum pernah ada, gauge tetap `0` dan alert memang menyala.

### Runbook restore (target RTO <= 2 jam)

1. **Tentukan arsip.** `aws s3 ls s3://$BACKUP_BUCKET/daily/ --endpoint-url $STORAGE_ENDPOINT`
   (arsip bulanan di prefix `monthly/`). Nama file memakai UTC, jadi arsip
   01:00 WIB tanggal 29 Nov tertulis `linkkas-20261128T180000Z.sql.gz.enc`.
2. **Unduh.** `aws s3 cp s3://$BACKUP_BUCKET/daily/<nama>.sql.gz.enc . --endpoint-url $STORAGE_ENDPOINT`
3. **Dekripsi + ekstrak.**
   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
     -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
     -in <nama>.sql.gz.enc | gunzip > restore.sql
   ```
4. **Siapkan database kosong** (jangan menimpa database yang sedang jalan):
   `createdb linkkas_restore` lalu `psql linkkas_restore -f restore.sql`.
5. **Verifikasi jumlah baris** per tabel terhadap produksi sebelum dipakai:
   ```sql
   SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
   ```
   Cek juga invarian uang `2.4`: `SUM(net_profit)` transaksi `POSTED` dan
   `SUM(amount)` pengeluaran `ACTIVE` harus cocok dengan laporan terakhir.
6. **Alihkan aplikasi** dengan mengganti `DATABASE_URL` ke database hasil
   restore, lalu restart proses Node. Database lama **jangan dihapus** sampai
   Owner mengonfirmasi angka laporan sudah benar.
7. **Catat di log keputusan** (`docs/01-prd.md`): waktu insiden, arsip yang
   dipakai, dan selisih data yang hilang (RPO nyata).

> Backup yang belum pernah di-restore dianggap tidak ada. Uji restore pertama
> adalah bagian dari `T-018`, bukan opsional.

## 9.6 Runbook Insiden (4 Skenario Utama)
1. **Aplikasi Tidak Bisa Dibuka**: Cek status provider hosting & DB → cek `/api/health` → jika karena deploy baru, lakukan instant rollback → kabari 6 gerai di grup WA untuk catat sementara di kertas lalu input ulang saat pulih.
2. **Pegawai Lupa / Salah Input Transaksi Kemarin**: Pegawai lapor Owner → jika transaksi sudah tercatat tapi salah nominal, ajukan batal (`PENDING_VOID`) → Owner Approve (`VOIDED`) → catat ulang transaksi yang benar dengan catatan referensi (atau Owner catat langsung).
3. **Akun Pegawai Diduga Dipakai Orang Lain / HP Hilang**: Owner segera buka `SCR-10` → klik **Nonaktifkan Akun** (sesi langsung terputus < 1 menit per `BR-16`) → cek `audit_logs` & riwayat transaksi terakhir → buat PIN baru jika HP sudah aman.
4. **AI Insights Error / Tidak Muncul**: Cek log `AI_PROVIDER_TIMEOUT` & kuota `GEMINI_API_KEY`; pastikan fallback statistik SQL aktif (`source: "DETERMINISTIC_FALLBACK"`) agar dashboard tetap 100% normal sambil memperbarui API key.

## 9.7 Analitik Produk (Untuk Mengukur Metrik 1.3)
| Event | Kapan Dikirim | Properti | Untuk Metrik |
| :--- | :--- | :--- | :--- |
| `tx_form_opened` → `tx_saved` | Saat buka form hingga sukses simpan | `durationMs`, `productId`, `outletId` | Waktu input ≤ 10 detik |
| `void_requested` → `void_decided` | Ajuan batal hingga keputusan Owner | `waitMinutes`, `decision`, `outletId` | Waktu respons approval & guardrail < 3% batal |
| `owner_dashboard_viewed` | Owner membuka `SCR-06` | `filterRange`, `outletScope` | Frekuensi pemakaian Owner |

## 9.8 Support, Pelatihan & Pasca Rilis
- **Materi Pelatihan**: 1 video pendek **3 menit** (screen recording HP cara login, catat 3 jenis transaksi, dan ajukan batal) + panduan bergambar 1 halaman (PDF/poster tempel di meja kasir).
- **Saluran Bantuan**: Grup WA internal 6 gerai + kontak PIC teknis saat masa pilot (target respons < 30 menit di jam buka 08:00–21:00 WIB).
- **Review Pasca Rilis**: Evaluasi metrik di **Minggu ke-2** dan **Minggu ke-4** untuk memutuskan jadwal masuk **v2** (Saldo Multi-Bank, Tutup Shift, Kasus Salah TF/Utang, & Notif WA).
