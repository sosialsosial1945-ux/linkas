# Bagian 5 — System Design & Build Spec (Technical Design)

> **Single Source of Truth** untuk arsitektur teknis, pemilihan stack, ERD, schema database, NFR, ADR, struktur repo, dan biaya dependensi.

---

## 5.1 Ringkasan Teknis

LinkKas dibangun sebagai **Modular Monolith Web App (PWA Mobile-First)** menggunakan TypeScript end-to-end agar cepat dikembangkan, mudah dirawat oleh tim kecil maupun AI coding agent, dan memiliki konsistensi tipe data penuh dari database hingga UI. Seluruh logika bisnis kritis (perhitungan keuntungan, isolasi gerai, approval pembatalan, dan audit log) dieksekusi secara atomik di server & database PostgreSQL. Analitik bisnis dihitung secara deterministik lewat agregasi SQL dan diperkaya ringkasan narasi AI dengan mekanisme fallback otomatis.

### Tech Stack per Lapisan
| Lapisan | Teknologi | Versi Target | Alasan Ringkas (Detail di ADR 5.9) |
| :--- | :--- | :--- | :--- |
| **Frontend + Backend (Fullstack)** | **Next.js (App Router) + React + TypeScript** | Next.js 15.x, React 19.x, TS 5.x | 1 repo monolith, SSR/API Routes terpadu, PWA-ready, ekosistem kaya |
| **Styling & UI** | **Tailwind CSS + shadcn/ui + Lucide Icons** | Tailwind v4 | Ringan, aksesibel, mobile-first cepat dibangun |
| **Chart & Export** | **Recharts + SheetJS (`xlsx`) / CSV** | Latest stable | Ringan untuk grafik Owner & ekspor Excel native |
| **Database** | **PostgreSQL** (pilot: Neon Free; produksi: Postgres di VPS atau Neon berbayar — lihat `09` bagian 1) | PostgreSQL 18 | ACID transactions kuat untuk data keuangan & query analitik SQL cepat |
| **ORM & Migrasi** | **Drizzle ORM + Drizzle Kit** | Drizzle 0.3x+ | SQL-first, type-safe, migrasi eksplisit & sangat ringan |
| **Autentikasi** | **Custom Session Auth (HTTP-only Cookie + DB Sessions + Argon2id/bcryptjs)** | — | Mendukung login 1 pintu `user_code + PIN/Password` & pencabutan sesi instan (`BR-16`) |
| **Validasi Schema** | **Zod** | Zod 3.x | Validasi seragam di API & form client |
| **File Storage** | **Cloudflare R2 / Supabase Storage (Private Bucket)** | — | Murah/gratis untuk foto nota pengeluaran (signed URL) |
| **AI Insights Engine** | **SQL Deterministic Analytics + Gemini API (`gemini-2.5-flash`)** | Latest | Angka 100% akurat dari SQL; LLM hanya menyusun ringkasan/rekomendasi + fallback deterministik |
| **Hosting** | **1 server Node (VPS Jakarta/Singapura), Next.js `output: standalone` di belakang Caddy** | — | Proses hidup terus, cocok dengan circuit breaker & rate limit di memori; Vercel Hobby tidak boleh untuk pemakaian komersial (lihat `09` bagian 1.2) |

---

## 5.2 Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Clients["Perangkat Pengguna"]
        M["HP Pegawai (PWA Mobile-First)"]
        O["HP / Laptop Owner (Web Dashboard)"]
    end

    subgraph App["LinkKas Modular Monolith (Next.js App Router - HTTPS)"]
        UI["UI Layer (Portal Kasir & Portal Owner)"]
        MW["Auth & RBAC Middleware (Session Validation + Outlet Scope)"]
        API["REST API Layer (/api/v1/*)"]
        BL["Domain Services (Transactions, VoidApproval, Expenses, Reports, AIInsights)"]
    end

    subgraph Data["Lapisan Data & Eksternal"]
        DB[("PostgreSQL 18 (ACID + Indexes + Audit Log)")]
        ST[("Private Object Storage (Foto Nota)")]
        AI["Gemini API (Narasi AI Insights - Opsional + Fallback)"]
    end

    M --> UI
    O --> UI
    UI --> MW
    MW --> API
    API --> BL
    BL --> DB
    BL --> ST
    BL --> AI
```

### Batas Tanggung Jawab
- **Arsitektur**: **Modular Monolith** (bukan microservices — overkill untuk 6 gerai dan 12 user) dengan Hybrid SSR/CSR dan PWA manifest agar bisa *"Add to Home Screen"* di HP Android kasir.
- **Logika Bisnis**: 100% ditegakkan di **Server (Domain Services) + Database Constraints** (`CHECK`, `FOREIGN KEY`, transaksi database `BEGIN...COMMIT`). Client hanya melakukan preview UX (misal preview `Nominal + Keuntungan = Total`), tetapi server selalu memvalidasi ulang angka dan menghitung `total_amount` & `net_profit` dari input sah.

---

## 5.3 Data Model (ERD & Schema Tabel)

### Entity Relationship Diagram (ERD)
```mermaid
erDiagram
    outlets ||--o{ users : "menugaskan"
    outlets ||--o{ transactions : "memiliki"
    outlets ||--o{ expenses : "memiliki"
    outlets ||--o{ profit_rules : "kustomisasi"
    products ||--o{ profit_rules : "punya_tarif"
    products ||--o{ transactions : "digunakan_di"
    users ||--o{ user_sessions : "login_di"
    users ||--o{ transactions : "mencatat"
    users ||--o{ void_requests : "mengajukan_atau_review"
    transactions ||--o{ void_requests : "punya_riwayat_batal"
    users ||--o{ expenses : "mencatat"
    users ||--o{ audit_logs : "melakukan_aksi"
```

### Keputusan Wajib Data Model
- **Uang**: Wajib `BIGINT` (integer Rupiah tanpa desimal), tidak pernah `FLOAT`/`DOUBLE`/`NUMERIC` mengambang.
- **Zona Waktu**: Semua timestamp disimpan **`TIMESTAMPTZ` (UTC)**, plus kolom turunan `business_date DATE` (berdasarkan WIB `Asia/Jakarta`) untuk query laporan harian yang super cepat & konsisten (`BR-06`).
- **Kebijakan Delete**:
  - `transactions`, `void_requests`, `audit_logs`, `expenses`: **DILARANG HARD DELETE** (gunakan `status` lifecycle).
  - `outlets`, `users`, `products`, `profit_rules`: **Soft deactivate** (`is_active = false`, `deactivated_at`).

### Schema Detail per Tabel (PostgreSQL)

#### 1. `outlets`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `code` | `varchar(16)` | Tidak | — | UNIQUE | Contoh: `G1`, `G2`..`G6` |
| `name` | `varchar(100)` | Tidak | — | — | Nama gerai |
| `address` | `text` | Ya | `null` | — | Alamat ringkas |
| `timezone` | `varchar(40)` | Tidak | `'Asia/Jakarta'` | — | Zona waktu cut-off (`BR-06`) |
| `is_active` | `boolean` | Tidak | `true` | Index | Soft deactivate |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 2. `users`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `user_code` | `varchar(20)` | Tidak | — | UNIQUE, Index | ID login 1 pintu (uppercase: `OWN-01`, `PEG-G1-01`) |
| `name` | `varchar(100)` | Tidak | — | — | Nama lengkap |
| `role` | `varchar(20)` | Tidak | — | `CHECK (role IN ('OWNER','STAFF'))` | Peran akses |
| `outlet_id` | `uuid` | Ya | `null` | FK `outlets.id`, Index | Wajib terisi jika `role = 'STAFF'`; `null` jika `OWNER` |
| `password_hash` | `text` | Tidak | — | — | Hash Argon2id/bcrypt dari PIN/Password |
| `failed_login_count` | `int` | Tidak | `0` | — | Penghitung lockout (`BR-15`) |
| `locked_until` | `timestamptz` | Ya | `null` | — | Waktu buka kunci lockout |
| `is_active` | `boolean` | Tidak | `true` | Index | Jika `false`, sesi langsung dicabut (`BR-16`) |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 3. `user_sessions`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | Session ID |
| `user_id` | `uuid` | Tidak | — | FK `users.id`, Index | Pemilik sesi |
| `token_hash` | `text` | Tidak | — | UNIQUE | Hash token cookie |
| `expires_at` | `timestamptz` | Tidak | — | Index | Masa berlaku sesi (12 jam Staff, 7 hari Owner) |
| `revoked_at` | `timestamptz` | Ya | `null` | Index | Diisi saat logout / offboarding (`BR-16`) |
| `created_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 4. `products`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `code` | `varchar(30)` | Tidak | — | UNIQUE | Contoh: `TARIK_TUNAI`, `PLN_TOKEN` |
| `name` | `varchar(80)` | Tidak | — | — | Nama tampil di tombol kasir |
| `category` | `varchar(30)` | Tidak | — | Index | `PERBANKAN`, `EWALLET`, `EMONEY`, `TAGIHAN_PPOB`, `ANGSURAN`, `PULSA_DATA`, `VOUCHER_ACC`, `LAINNYA` |
| `cash_flow_direction` | `varchar(16)` | Tidak | `'INFLOW'` | `CHECK IN ('INFLOW','OUTFLOW')` | Arah uang fisik laci saat transaksi: `OUTFLOW` untuk Tarik Tunai (laci keluar), `INFLOW` untuk Setor/Transfer/PPOB/Konter (`BR-18`) |
| `default_cost_amount` | `bigint` | Tidak | `0` | `>= 0` | Biaya bank/biller default |
| `short_name` | `varchar(40)` | Ya | `null` | — | Label pendek tombol kasir (`Pulsa / Data`) *(29 Nov 2026)* |
| `provider_group` | `varchar(20)` | Tidak | `'NONE'` | `CHECK IN ('BANK','EWALLET','BILLER','OPERATOR','NONE')` | Kelompok pilihan bank/e-wallet/biller/operator di form kasir *(29 Nov 2026)* |
| `provider_label` | `varchar(60)` | Ya | `null` | — | Teks label pemilih provider (`Bank Tujuan`) |
| `default_channel` | `varchar(20)` | Tidak | `'EDC_FISIK'` | `CHECK IN ('EDC_FISIK','BRILINK_MOBILE','LAINNYA')` | Kanal bawaan saat produk dipilih |
| `interbank_extra_cost` | `bigint` | Tidak | `0` | `>= 0` | Tambahan biaya bank bila provider bukan BRI (`BR-01` mode `TIER_STEP`) |
| `accent` | `varchar(20)` | Ya | `null` | — | Warna aksen kartu produk di UI |
| `is_favorite` | `boolean` | Tidak | `false` | Index | Masuk 6–8 tombol favorit di `SCR-02` |
| `sort_order` | `int` | Tidak | `100` | — | Urutan tampilan tombol |
| `is_active` | `boolean` | Tidak | `true` | Index | Soft deactivate |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 5. `profit_rules`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `outlet_id` | `uuid` | Ya | `null` | FK `outlets.id`, Index | `null` = tarif global semua gerai; terisi = khusus gerai tsb |
| `product_id` | `uuid` | Tidak | — | FK `products.id`, Index | Produk terkait |
| `calc_mode` | `varchar(20)` | Tidak | `'FLAT_TIER'` | `CHECK IN ('FLAT_TIER','PERCENTAGE','SELL_MINUS_COST','TIER_STEP')` | Mode hitung tarif (`BR-01`); `TIER_STEP` ditambahkan 29 Nov 2026 |
| `min_amount` | `bigint` | Tidak | `0` | `>= 0` | Batas bawah nominal (inklusif) |
| `max_amount` | `bigint` | Tidak | — | `>= min_amount` | Batas atas nominal (inklusif) |
| `profit_amount` | `bigint` | Tidak | `0` | `>= 0` | Keuntungan bulat Rupiah (untuk `FLAT_TIER` & default `SELL_MINUS_COST`) |
| `rate_bps` | `int` | Tidak | `0` | `0..2500` | Persentase dalam basis points (`200` = `2%`, `100` = `1%`, `50` = `0,5%`; tanpa float) |
| `min_profit` | `bigint` | Tidak | `0` | `>= 0` | Batas minimal keuntungan (floor untuk mode `PERCENTAGE`) |
| `max_profit` | `bigint` | Ya | `null` | `>= min_profit` | Batas maksimal opsional (cap untuk mode `PERCENTAGE`) |
| `rounding_unit` | `int` | Tidak | `1000` | `CHECK IN (1, 500, 1000)` | Pembulatan ke atas hasil persentase ke kelipatan Rp500 / Rp1.000 |
| `tier_step` | `bigint` | Tidak | `0` | `>= 0`; `calc_mode <> 'TIER_STEP' OR tier_step >= 1` | `TIER_STEP`: kelipatan nominal yang menambah admin (`Rp1.000.000`) |
| `tier_fee` | `bigint` | Tidak | `0` | `>= 0` | `TIER_STEP`: tambahan admin per kelipatan `tier_step` |
| `interbank_profit_add` | `bigint` | Tidak | `0` | `>= 0` | `TIER_STEP`: tambahan admin bila provider bukan BRI |
| `is_active` | `boolean` | Tidak | `true` | — | — |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 6. `transactions`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `tx_number` | `varchar(30)` | Tidak | — | UNIQUE | Kode baca manusia: `TRX-G1-20261128-0001` |
| `idempotency_key` | `varchar(64)` | Tidak | — | UNIQUE | Anti-duplikat double-submit (`BR-13`) |
| `outlet_id` | `uuid` | Tidak | — | FK `outlets.id`, Index `(outlet_id, business_date, status)` | Isolasi gerai & laporan cepat |
| `user_id` | `uuid` | Tidak | — | FK `users.id`, Index | Pegawai yang mencatat |
| `product_id` | `uuid` | Tidak | — | FK `products.id`, Index | Produk layanan |
| `channel` | `varchar(20)` | Tidak | — | `CHECK IN ('EDC_FISIK','BRILINK_MOBILE','LAINNYA')` | Sumber perangkat |
| `payment_method` | `varchar(20)` | Tidak | — | `CHECK IN ('CASH','TRANSFER','QRIS','DEBIT_EDC')` | Cara bayar pelanggan |
| `principal_amount` | `bigint` | Tidak | — | `>= 1000` | Nominal pokok (Rupiah) |
| `profit_amount` | `bigint` | Tidak | — | `>= 0` | Keuntungan/admin (Rupiah) |
| `cost_amount` | `bigint` | Tidak | `0` | `>= 0` | Biaya bank/biller (Rupiah) |
| `total_amount` | `bigint` | Tidak | — | `= principal_amount + profit_amount` | Total pelanggan (`BR-02`) |
| `net_profit` | `bigint` | Tidak | — | `= profit_amount - cost_amount` | Laba bersih transaksi (`BR-03`) |
| `is_profit_overridden` | `boolean` | Tidak | `false` | — | `true` jika pegawai ubah tarif default |
| `provider` | `varchar(40)` | Ya | `null` | — | Bank / e-wallet / biller / operator pilihan kasir (`BCA`, `DANA`); menentukan tarif antar bank *(29 Nov 2026)* |
| `reference_no` | `varchar(40)` | Ya | `null` | — | No referensi struk / 4 digit akhir tujuan |
| `note` | `varchar(200)` | Ya | `null` | — | Catatan singkat opsional |
| `status` | `varchar(20)` | Tidak | `'POSTED'` | `CHECK IN ('POSTED','PENDING_VOID','VOIDED')`, Index | Lihat Lifecycle `2.2` |
| `business_date` | `date` | Tidak | — | Index `(business_date, status)` | Tanggal WIB untuk laporan (`BR-06`) |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | Index `created_at` | UTC |

#### 7. `void_requests` *(Arsip Permanen Pembatalan — Anti-Hapus)*
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `transaction_id` | `uuid` | Tidak | — | FK `transactions.id`, Index | Transaksi yang diajukan batal |
| `outlet_id` | `uuid` | Tidak | — | FK `outlets.id`, Index | Denormalisasi untuk filter cepat Owner |
| `requested_by` | `uuid` | Tidak | — | FK `users.id` | Pegawai/Owner yang mengajukan |
| `reason` | `varchar(300)` | Tidak | — | `length >= 5` | Alasan wajib pembatalan |
| `status` | `varchar(20)` | Tidak | `'PENDING'` | `CHECK IN ('PENDING','APPROVED','REJECTED')`, Index | Status review |
| `reviewed_by` | `uuid` | Ya | `null` | FK `users.id` | Owner yang memutuskan |
| `reviewed_at` | `timestamptz` | Ya | `null` | — | Waktu keputusan |
| `owner_note` | `varchar(300)` | Ya | `null` | — | Catatan Owner (opsional saat approve/reject) |
| `created_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 8. `expenses`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `outlet_id` | `uuid` | Ya | `null` | FK `outlets.id`, Index | `null` = Pengeluaran Pusat (khusus Owner) |
| `category` | `varchar(40)` | Tidak | — | Index | `KERTAS_STRUK`, `LISTRIK_AIR`, `INTERNET`, `GAJI`, `SEWA`, `KONSUMSI`, `TRANSPORT`, `LAINNYA` |
| `amount` | `bigint` | Tidak | — | `>= 500` | Nominal Rupiah |
| `note` | `varchar(200)` | Tidak | — | — | Keterangan pengeluaran |
| `receipt_key` | `text` | Ya | `null` | — | Object key di private storage |
| `status` | `varchar(20)` | Tidak | `'ACTIVE'` | `CHECK IN ('ACTIVE','VOIDED')` | Anti-hard-delete |
| `business_date` | `date` | Tidak | — | Index | Tanggal WIB |
| `created_by` | `uuid` | Tidak | — | FK `users.id` | Pencatat |
| `created_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 9. `audit_logs` *(Append-Only)*
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `actor_id` | `uuid` | Ya | `null` | FK `users.id`, Index | Pelaku aksi |
| `action` | `varchar(50)` | Tidak | — | Index | `TX_PROFIT_OVERRIDE`, `VOID_REQUESTED`, `VOID_APPROVED`, `VOID_REJECTED`, `RULE_UPDATED`, `USER_DEACTIVATED`, `LOGIN_LOCKED` |
| `entity_type` | `varchar(40)` | Tidak | — | — | Nama tabel target |
| `entity_id` | `uuid` | Ya | `null` | Index | ID baris target |
| `old_value` | `jsonb` | Ya | `null` | — | Nilai sebelum perubahan |
| `new_value` | `jsonb` | Ya | `null` | — | Nilai sesudah perubahan |
| `ip_address` | `varchar(45)` | Ya | `null` | — | IP klien |
| `created_at` | `timestamptz` | Tidak | `now()` | Index | UTC |

#### 10. `ai_insights_cache`
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `scope_key` | `varchar(60)` | Tidak | — | UNIQUE | Contoh: `ALL:2026-11-28` atau `G1:2026-11-28` |
| `metrics_json` | `jsonb` | Tidak | — | — | Angka statistik deterministik |
| `narrative_json` | `jsonb` | Ya | `null` | — | Ringkasan bahasa manusia dari LLM (atau fallback template) |
| `generated_at` | `timestamptz` | Tidak | `now()` | — | TTL cache 15–30 menit agar hemat token AI |

#### 11. `receivables` *(Uang Belum Kembali: Kasbon, Salah TF, Dana Talangan — `BR-17`)*
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `outlet_id` | `uuid` | Tidak | — | FK `outlets.id`, Index `(outlet_id, status)` | Gerai tempat catatan berasal |
| `source_transaction_id` | `uuid` | Ya | `null` | FK `transactions.id`, Index | Opsional — diisi jika berasal dari transaksi yang baru disadari **Salah TF** |
| `type` | `varchar(20)` | Tidak | — | `CHECK IN ('KASBON','SALAH_TF','DANA_TALANGAN')`, Index | Kategori uang tertahan |
| `party_name` | `varchar(100)` | Tidak | — | — | Nama pelanggan / penerima salah TF / pihak terkait (tanpa NIK/no rek penuh) |
| `amount` | `bigint` | Tidak | — | `>= 1000` | Nominal awal uang tertahan (Rupiah) |
| `paid_amount` | `bigint` | Tidak | `0` | `>= 0 AND <= amount` | Akumulasi yang sudah kembali/dicicil |
| `status` | `varchar(20)` | Tidak | `'OPEN'` | `CHECK IN ('OPEN','PARTIAL','SETTLED','WRITTEN_OFF')`, Index | `WRITTEN_OFF` hanya oleh Owner (otomatis buat `expenses` kerugian) |
| `note` | `varchar(300)` | Tidak | — | — | Kronologi singkat |
| `due_date` | `date` | Ya | `null` | — | Target tanggal pengembalian (opsional) |
| `business_date` | `date` | Tidak | — | Index | Tanggal WIB pencatatan |
| `created_by` | `uuid` | Tidak | — | FK `users.id` | Pencatat |
| `resolved_by` | `uuid` | Ya | `null` | FK `users.id` | Pelunas / Owner yang write-off |
| `resolved_at` | `timestamptz` | Ya | `null` | — | UTC |
| `created_at` / `updated_at` | `timestamptz` | Tidak | `now()` | — | UTC |

#### 12. `receivable_payments` *(Riwayat Cicilan / Pelunasan Uang Belum Kembali)*
| Kolom | Tipe | Null? | Default | Constraint / Index | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | Tidak | `gen_random_uuid()` | PK | — |
| `receivable_id` | `uuid` | Tidak | — | FK `receivables.id`, Index | Induk catatan piutang/salah TF |
| `amount` | `bigint` | Tidak | — | `>= 1000` | Nominal pelunasan/cicilan (Rupiah) |
| `payment_method` | `varchar(20)` | Tidak | — | `CHECK IN ('CASH','TRANSFER','QRIS')` | Cara pengembalian (`CASH` masuk arus fisik laci per `BR-18`) |
| `note` | `varchar(200)` | Ya | `null` | — | Catatan singkat |
| `business_date` | `date` | Tidak | — | Index | Tanggal WIB pelunasan |
| `received_by` | `uuid` | Tidak | — | FK `users.id` | Penerima pembayaran |
| `created_at` | `timestamptz` | Tidak | `now()` | — | UTC |

### Strategi Migrasi Schema
- Tool: **Drizzle Kit** (`drizzle-kit generate` + `drizzle-kit migrate`).
- Penamaan: `drizzle/0001_initial_schema.sql`, `0002_add_indexes.sql`, dst.
- Aturan: Tidak pernah mengubah schema production secara manual di dashboard DB; setiap perubahan wajib lewat file migrasi di Git + uji rollback di staging.

---

## 5.4 Data Dictionary Ringkas

| Field | Arti Bisnis | Contoh Nilai | Pengisi | Sensitif? |
| :--- | :--- | :--- | :--- | :--- |
| `user_code` | ID masuk 1 pintu pegawai/owner | `PEG-G1-01` | Owner | Rendah |
| `password_hash` | Hash PIN/Password | `$argon2id$...` | Sistem | **Tinggi (Rahasia)** |
| `principal_amount` | Nominal pokok transaksi pelanggan | `1000000` | Pegawai | Rahasia Bisnis |
| `profit_amount` | Keuntungan/admin toko | `10000` | Sistem / Pegawai | Rahasia Bisnis |
| `net_profit` | Laba bersih transaksi setelah biaya bank | `10000` | Sistem | Rahasia Bisnis |
| `reference_no` | Nomor referensi struk / 4 digit akhir tujuan | `REF8821` | Pegawai | Rendah (maks 4 digit akhir) |
| `reason` | Alasan pengajuan batal transaksi | `Salah ketik nominal` | Pegawai | Internal Audit |

---

## 5.5 Non-Functional Requirements (NFR)

| Aspek | Target | Cara Mengukur |
| :--- | :--- | :--- |
| **User bersamaan** | 15–30 concurrent users (6–12 pegawai + Owner; headroom hingga 50 gerai) | Load test k6 / Artillery |
| **Waktu respons halaman utama & simpan transaksi** | `< 1,5 detik` (4G), `< 2,5 detik` (3G lambat); API write `p95 < 400ms` | Web Vitals + server timing logs |
| **Uptime** | `99,5%` pada jam operasional (06:00–23:00 WIB) | Uptime monitor (BetterStack/UptimeRobot) |
| **Volume data per tahun** | ~6 gerai × 120 trx/hari × 365 hari ≈ **262.800 transaksi/tahun** (~150 MB DB/tahun) | Monitoring ukuran DB PostgreSQL |
| **Dukungan offline** | **Sebagian (v1)**: deteksi offline + jaga draft form tidak hilang; **Penuh (v2)**: queue IndexedDB sync | Test airplane mode Chrome DevTools |
| **Perangkat minimum** | HP Android 9+, RAM 2 GB, layar 360px lebar | Uji di perangkat Android entry-level |
| **Browser yang didukung** | Chrome Android terbaru, Safari iOS 16+, Chrome/Edge Desktop | Test matrix (`8.3`) |
| **Retensi log & arsip** | Transaksi & `void_requests`: permanen (≥ 5 tahun); `audit_logs`: ≥ 2 tahun; log aplikasi: 30 hari | Kebijakan DB & log retention |

---

## 5.6 Background Job & Scheduler

| Job | Jadwal / Pemicu | Yang Dikerjakan | Kalau Gagal | Idempotent? |
| :--- | :--- | :--- | :--- | :--- |
| **Cleanup Expired Sessions** | Harian, `02:00 WIB` | Menghapus baris `user_sessions` yang kedaluwarsa > 30 hari | Retry 3×, log warning | Ya |
| **AI Insights Pre-Warm** | Setiap 30 menit (08:00–22:00 WIB) + on-demand saat Owner refresh | Menghitung statistik 6 gerai & memperbarui `ai_insights_cache` | Fallback ke statistik SQL tanpa LLM | Ya |
| **Database Daily Backup** | Harian, `01:00 WIB` | Automated snapshot PostgreSQL ke storage terpisah | Alert email ke Owner/Dev | Ya |

---

## 5.7 Notifikasi (v1 In-App, v2 WhatsApp)

| Pemicu | Penerima | Channel v1 | Copy | Batas Frekuensi | Kalau Gagal Kirim |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Pegawai ajukan batal (`PENDING_VOID`) | Owner | Badge real-time/polling (30 detik) di header & tab Approval `SCR-08` | `CP-004` | Real-time (tiap ajuan) | Tetap tampil dari query DB saat refresh |
| Owner Approve/Reject batal | Pegawai gerai terkait | Status badge pada `SCR-04` | `CP-011` / `CP-014` | Per keputusan | Terbaca saat muat ulang `SCR-04` |
| Lonjakan batal > 5% / gerai turun > 30% | Owner | Kartu alert di Panel AI `SCR-06` | Dinamis (dari `BR-14`) | 1× per hari per gerai | Dihitung ulang saat refresh dashboard |

---

## 5.8 File & Media (Foto Nota Pengeluaran)

- **Format diterima**: `image/jpeg`, `image/png`, `image/webp`.
- **Ukuran**: Maksimal **5 MB** sebelum unggah; dikompresi otomatis di sisi client (`browser-image-compression`) menjadi **≤ 500 KB** (lebar maks 1280px) untuk hemat kuota & storage.
- **Penyimpanan & Akses**: Disimpan di **Private Object Storage** (Cloudflare R2 / Supabase Storage), **bukan folder publik**. Akses menggunakan *pre-signed URL* berumur **15 menit** yang hanya diberikan setelah server memverifikasi role & `outlet_id`.

---

## 5.9 Architecture Decision Record (ADR)

### ADR-001: Modular Monolith Next.js + PostgreSQL (vs Pisah Backend Microservices)
- **Tanggal**: 28 Nov 2026 | **Status**: Diterima
- **Konteks**: Tim kecil/lean membangun aplikasi untuk 6 gerai dengan target pilot cepat (< 6 minggu).
- **Pilihan**: (A) Next.js Fullstack + PostgreSQL, (B) React SPA + Go/Node API terpisah, (C) Flutter Mobile Native + Firebase.
- **Keputusan**: **A (Next.js App Router + TypeScript + PostgreSQL + Drizzle)**.
- **Alasan**: Satu codebase, satu deployment, tanpa ribet publish Play Store/App Store di tahap pilot (cukup buka link & *Install PWA*), dan SQL PostgreSQL jauh lebih presisi untuk laporan agregasi keuangan + ACID dibanding NoSQL.
- **Konsekuensi**: Lebih cepat rilis & murah dirawat; jika nanti butuh app Android khusus (misal *Notification Listener* di v2), cukup bangun companion Android ringan yang memanggil REST API `/api/v1/*` yang sudah ada.

### ADR-002: Custom DB-Backed Session Auth untuk Login 1 Pintu by ID (vs Email/OAuth)
- **Tanggal**: 28 Nov 2026 | **Status**: Diterima
- **Konteks**: Pegawai gerai membutuhkan login super cepat via ID (`PEG-G1-01`) + PIN 6 digit tanpa ribet verifikasi email, dan Owner wajib bisa mencabut sesi pegawai resign secara instan (`BR-16`).
- **Keputusan**: Cookie `HttpOnly; Secure; SameSite=Lax` terhubung ke tabel `user_sessions` di PostgreSQL.
- **Konsekuensi**: Revoke sesi instan 100% terjamin; butuh implementasi rate limit & hashing Argon2id/bcryptjs yang disiplin.

### ADR-003: Hybrid AI Insights (SQL Deterministik + LLM Narasi + Fallback)
- **Tanggal**: 28 Nov 2026 | **Status**: Diterima
- **Konteks**: Owner menginginkan AI yang menginformasikan gerai ramai/sepi, hari ramai/sepi, dan produk cuan — tetapi AI **tidak boleh pernah salah berhitung uang**.
- **Keputusan**: Semua angka dihitung oleh query SQL deterministik; LLM (`gemini-2.5-flash`) hanya menerima JSON ringkasan agregat (tanpa data pribadi) untuk membuat kalimat insight/rekomendasi, di-cache 30 menit, dengan fallback template jika API LLM mati.
- **Konsekuensi**: Nol halusinasi angka keuangan, biaya AI sangat murah (< Rp 30.000/bulan), dan dashboard tetap 100% jalan walau API AI gangguan.

### ADR-004: Tanpa Modal Awal / Saldo Multi-Bank di v1 (Clean Transaction Ledger)
- **Tanggal**: 28 Nov 2026 | **Status**: Diterima
- **Konteks**: Buku manual 15+ rekening terlalu kompleks untuk diadopsi sekaligus; Owner ingin fokus dulu ke catatan transaksi & keuntungan bersih.
- **Keputusan**: Skema v1 berfokus pada `transactions`, `void_requests`, `expenses`, dan `receivables` (`BR-17`), namun tetap menyertakan kolom `channel`, `payment_method`, dan `products.cash_flow_direction` (`BR-18`) agar pemisahan uang fisik laci vs non-tunai otomatis langsung jalan dan mudah diperluas ke tabel `wallets` & `shifts` di v2 tanpa merombak tabel lama.

### ADR-005: Hybrid Next.js 15 Frontend + Rust Axum 0.8 High-Concurrency API Backend
- **Tanggal**: 28 Nov 2026 | **Status**: Diterima *(Permintaan Owner — Performa & Concurrency)*
- **Konteks**: Saat 6–20 gerai beroperasi bersamaan di jam puncak + Owner membuka laporan/ekspor/AI Insights bersamaan, Owner menginginkan backend super cepat, hemat memori, dan tanpa lag/loading lama.
- **Pilihan**: (A) Tetap Next.js API Routes (Node.js single-thread), (B) **Next.js 15 Frontend (PWA/SSR UI) + Rust (Axum 0.8 + Tokio + SQLx 0.8) API Backend** di `/api/v1/*` dalam 1 monorepo & 1 VPS di belakang Caddy.
- **Keputusan**: **B (Hybrid Next.js Frontend + Rust Axum API Backend)**.
- **Alasan**: Native Rust binary (latensi p95 < 5 ms, RAM ~15–30 MB, zero GC pause, compile-time type safety untuk `i64` Rupiah & state machine) menangani seluruh logika bisnis (`BR-01`–`BR-18`), Auth Argon2id non-blocking, PostgreSQL SQLx connection pool, dan observability OTLP. Next.js fokus penuh pada UI/UX PWA mobile-first dan me-rewrite `/api/v1/*` ke `http://127.0.0.1:8080`.
- **Konsekuensi**: CI menjalankan 2 job (`frontend-nextjs` & `rust-backend`), dan deployment single-VPS tetap sederhana (`Caddy → Next.js :3000 & linkkas-api :8080`).

---

## 5.10 Struktur Repo & Konvensi

```text
/
├── AGENTS.md                   # File instruksi untuk AI coding agent
├── docker-compose.yml          # Infra lokal: PostgreSQL 18, Redis, OTel Collector, Prometheus, Grafana, Jaeger v2, Loki
├── .env.example                # Template seluruh variabel environment (tanpa secret)
├── docs/                       # Dokumentasi lengkap (01 s.d. 10)
├── infra/                      # Konfigurasi infrastruktur & observability
│   ├── otel/                   # OpenTelemetry Collector config
│   ├── prometheus/             # Prometheus scrape & alert rules
│   └── grafana/                # Provisioning datasources & dashboards
├── drizzle/                    # File migrasi SQL + seed
├── src/
│   ├── app/                    # Next.js App Router (pages & /api/v1 route handlers)
│   │   ├── login/
│   │   ├── kasir/
│   │   ├── owner/
│   │   └── api/v1/
│   ├── components/             # Komponen UI (ui/, kasir/, owner/)
│   ├── lib/
│   │   ├── db/                 # Drizzle schema, connection, queries
│   │   ├── domain/             # Pure business rules (BR-01..BR-16) — 100% unit-tested
│   │   ├── auth/               # Session, hashing, RBAC guard
│   │   ├── ai/                 # Deterministic analytics + Gemini summarizer
│   │   ├── observability/      # OTel SDK, Pino JSON logger, Prometheus metrics, 4 domain tracers
│   │   ├── reliability/        # Retry (backoff+jitter), Circuit Breaker, Cache (Redis+LRU), Rate Limit
│   │   └── validation/         # Zod schemas
│   └── types/
└── tests/
    ├── unit/                   # Vitest (semua BR-xx & reliability modules)
    ├── integration/            # API + test database
    └── e2e/                    # Playwright (alur kritis Must-have)
```

- **Penamaan**: Tabel & kolom DB `snake_case`; file komponen `PascalCase.tsx`; util/service `kebab-case.ts`; variabel/JSON API `camelCase`.
- **Branching & Commit**: `main` (production), `staging` (pilot/QA), `feat/T-xxx-deskripsi`; Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`).
- **Quality Gate Wajib**: `eslint`, `tsc --noEmit`, `vitest run` wajib hijau sebelum merge.

---

## 5.11 Environment & Konfigurasi

| Variabel | Dev | Staging | Prod | Rahasia? | Disimpan Di |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `DATABASE_URL` | Local/Branch DB | Staging PG | Prod PG | **Ya** | Hosting Secret Manager |
| `SESSION_SECRET` | Dev random | Staging random | Prod 64-byte | **Ya** | Hosting Secret Manager |
| `STORAGE_ENDPOINT` / `BUCKET` | Local/Dev bucket | Staging bucket | Prod private bucket | Sebagian | Hosting Env |
| `STORAGE_ACCESS_KEY` / `SECRET` | Dev key | Staging key | Prod key | **Ya** | Hosting Secret Manager |
| `GEMINI_API_KEY` | Opsional (fallback) | Staging key | Prod key | **Ya** | Hosting Secret Manager |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://127.0.0.1:4318` | Grafana Cloud OTLP | Grafana Cloud OTLP | Tidak | Hosting Env |
| `OTEL_EXPORTER_OTLP_HEADERS` | Kosong | Basic token OTLP | Basic token OTLP | **Ya** | Hosting Secret Manager |
| `SENTRY_DSN` | Opsional | Staging DSN | Prod DSN | Sebagian | Hosting Env / Secret Manager |
| `GRAFANA_ADMIN_PASSWORD` | Dev random lokal | Break-glass kuat | Break-glass kuat | **Ya** | Secret Manager (bukan di repo) |
| `BACKUP_ENCRYPTION_PASSPHRASE` | — | Staging key | Prod 32-byte+ | **Ya** | Hosting Secret Manager |
| `NEXT_PUBLIC_APP_NAME` | `LinkKas Dev` | `LinkKas Staging` | `LinkKas` | Tidak | Env |

> **Aturan Keras**: Tidak ada secret di repo Git atau di variabel `NEXT_PUBLIC_*`. Akses akun production dipegang oleh **Owner (`@Jemmi`)** dan lead developer (role terbatas saat proyek berjalan).

---

## 5.12 Dependensi & Limit Gratis

| Layanan / Library | Fungsi | Lisensi / Model | Biaya / Bulan (Awal 6 Gerai) | Limit Gratis | Alternatif |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Next.js + Tailwind + Drizzle** | Framework & ORM | MIT / Apache-2.0 | Rp 0 | Open source | Remix / SvelteKit |
| **VPS (Jakarta/Singapura)** | Hosting app + Postgres + Redis | — | ~Rp 100–150rb/bln | — | Oracle Cloud Always Free (pilot) |
| **Neon PostgreSQL** | Database pilot | Commercial | Rp 0 (Free) | 1 GB/project, restore point-in-time hanya 6 jam → backup harian sendiri wajib | Postgres di VPS |
| **Cloudflare R2** | Storage foto nota | Commercial | Rp 0 | 10 GB storage + zero egress | Supabase Storage |
| **Gemini API (`gemini-2.5-flash`)** | Narasi AI Business Insights | Pay-as-you-go | Rp 0 – Rp 30.000 | Free tier / sangat murah per 1M token | Fallback deterministik (Rp 0) |
