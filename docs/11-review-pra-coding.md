# Review Pra-Coding — 28 Nov 2026

Folder ini sudah layak jadi **satu-satunya sumber kebenaran** untuk LinkKas. Dua PRD lain di Claude Docs ("PRD v1 — Aplikasi Catatan Transaksi Gerai BRILink" dan "PRD Aplikasi Pencatatan Gerai Agen Bank & Konter (6 Gerai)") adalah draf lama dan **tidak dipakai** untuk coding.

Coding **siap jalan penuh** mulai `T-001`, `T-019`, `T-020`, lalu langsung **`T-002` (schema 12 tabel)** karena `OQ-08` dan `OQ-09` sudah diputuskan Owner pada 28 Nov 2026.

## Yang sudah diperbaiki

| # | Masalah | Dampak kalau dibiarkan | Perbaikan |
| :--- | :--- | :--- | :--- |
| 1 | Hosting produksi direncanakan di Vercel Hobby | Melanggar ketentuan Vercel (Hobby hanya non-komersial); circuit breaker & rate limit di memori tidak jalan di serverless | Produksi di 1 VPS (app + Postgres + Redis). `05`, `08`, `09`, `AGENTS.md` |
| 2 | Angka free tier Neon & Upstash di `09` sudah usang | Hitungan kapasitas salah | Neon 1 GB/project, restore 6 jam; Upstash 500K command/bulan |
| 3 | Backup bergantung pada "snapshot harian + PITR" bawaan provider | Di paket gratis itu tidak ada (Supabase Free tanpa backup harian, Neon Free hanya 6 jam) | `pg_dump` harian terenkripsi ke R2 + alert + uji restore. Task baru `T-021` |
| 4 | Jaeger v1 (`all-in-one:1.60`) | Sudah end-of-life 31 Des 2025, tidak dapat update keamanan | Jaeger v2 `2.20.0` |
| 5 | Pilar **logs** cuma ke exporter `debug` | Log tidak tersimpan dan tidak bisa dicari | Tambah Loki + datasource Grafana, log bisa dibuka dari trace |
| 6 | Collector menambah prefix `linkkas_otel_` ke semua metrik | Semua alert di `alert-rules.yml` tidak akan pernah menyala | Prefix dihapus; alert ditulis ulang pakai nama metrik OTel semconv |
| 7 | Metrik masuk lewat 2 jalur (OTLP + scrape `/api/metrics`), dan scrape tidak membawa token | Double count + scrape gagal 401 | Satu jalur: OTLP → collector → Prometheus. `METRICS_BEARER_TOKEN` dihapus |
| 8 | Semua port Docker terbuka ke `0.0.0.0`, Grafana `admin/admin` | Kalau dijalankan di VPS atau wifi umum, DB & Grafana bisa diakses orang lain | Semua port di-bind ke `127.0.0.1` |
| 9 | Grafana datasource tanpa Loki & tanpa link trace ↔ log | Debugging harus lompat-lompat manual | Provisioning Prometheus + Jaeger + Loki saling tersambung |
| 10 | Nama span dipaksa jadi `order.*`, `inventory.*` padahal domainnya transaksi & tarif | Membingungkan saat debugging | Nama span pakai istilah LinkKas; kategori disimpan di atribut `linkkas.domain` |
| 11 | Task list tidak punya task observability, reliability, dan backup | Fitur ini terlewat atau ditempel di akhir | `T-019`, `T-020`, `T-021` |
| 12 | Collector tidak menyaring data sensitif | PIN/nomor rekening bisa bocor ke log kalau ada bug | Processor `attributes/drop_pii` di collector (lapis kedua; lapis pertama tetap di app) |
| 13 | Skala tertulis "6 gerai" saja | Desain tidak siap ekspansi | 6 sekarang, target belasan, headroom 20 gerai, 1 pegawai per gerai |

## Keputusan yang masih ditunggu dari Owner

| ID | Pertanyaan | Kenapa penting | Menahan task |
| :--- | :--- | :--- | :--- |
| `OQ-08` | Kasbon pelanggan, Salah TF, Dana Talangan masuk v1 atau tidak? | **TERJAWAB (Masuk v1)** — Tambah tabel `receivables` & `receivable_payments` (`KASBON`, `SALAH_TF` bisa ditautkan dari transaksi pasca-sadar, `DANA_TALANGAN`, plus write-off kerugian oleh Owner) | Selesai (`T-002` siap) |
| `OQ-09` | Pemisahan kas fisik vs non-tunai & hitung kas laci | **TERJAWAB (Masuk v1)** — Pemisahan otomatis **Arus Uang Fisik Tunai (Masuk/Keluar Laci)** vs **Non-Tunai (Transfer/QRIS/Debit)** lewat `products.cash_flow_direction` (`BR-18`) | Selesai (`T-002` siap) |
| `OQ-07` | Volume transaksi per gerai per hari | Dasar hitung kapasitas & biaya | Pilot |
| `OQ-05` | Setuju hosting VPS ~Rp 100–150rb/bln untuk produksi? | "Gratis semua" hanya realistis untuk pilot | `T-018` |

## Keputusan tambahan 29 Nov 2026 (porting UI prototype RapiUI)

| Topik | Keputusan Owner | Dampak |
| :--- | :--- | :--- |
| Rumus tarif prototype (`baseAdmin + tier × tierFee + antar bank`) | **Ikut prototype** — jadi mode ke-4 `TIER_STEP` di `BR-01` | Migrasi `0001_tier_step_tariff_provider`; `backend/src/domain/tariff.rs`; `/profit-rules/quote` menerima `provider`; `transactions.provider` |
| Saldo kas fisik & non-tunai per gerai di prototype | **Tidak masuk v1** (tetap ikut dokumen) | Kartu kasir menampilkan arus hari ini (`BR-18`), bukan saldo berjalan |
| **Koreksi sore hari**: rumus bertingkat kasir prototype (+per kelipatan, +antar bank, −biaya bank) | **Dibatalkan** — Owner menentukan tarif per rentang nominal; total = pokok + tarif; tanpa tambahan otomatis | Seed memakai `FLAT_TIER` per layanan/rentang; `products.default_cost_amount` & `interbank_extra_cost` = 0; `TIER_STEP` tetap ada di kode untuk opsi Owner ke depan; UI menyembunyikan "Potongan biaya bank" & label "Tarif Antar Bank" saat Rp0 |

## Dicek ulang saat `T-001`
- Versi terbaru Next.js, React, Drizzle, dan model Gemini (`gemini-2.5-flash` bisa sudah diganti). Pin versi yang benar-benar ada saat setup.
- Versi image di `docker-compose.yml` (Grafana 11.3, Prometheus 2.55, Loki 3.5, collector 0.114) masih jalan; naikkan kalau ada rilis keamanan.

## Catatan rilis 29 Nov 2026 (live)

- Live produksi sementara (trial Railway): https://linkas-web-production.up.railway.app — service `linkas-web` & `linkas-api` memakai image GHCR `ghcr.io/sosialsosial1945-ux/linkas-web|linkas-api:latest` dengan *auto updates* aktif; database tetap Neon pilot (berisi data seed, kosongkan sebelum UAT).
- Alur rilis: push ke `main` → CI → image GHCR (`APP_VERSION=<sha>`) → Railway menarik `latest` → PWA yang terpasang memuat ulang sendiri lewat pengecekan `/app-version` (docs/09 bagian 1.4).
- Masih terbuka: akun Railway trial belum diverifikasi (token proyek belum bisa dibuat), domain sendiri belum ada, paket Railway berbayar atau pindah ke VPS sesuai docs/09 setelah trial habis.
