# Bagian 9 (Infra) — Infrastruktur, Penempatan Database, Observability & Reliability

> **Single Source of Truth** untuk hosting, database, backup, observability (logs, metrics, traces, error), peta tracing, dan reliability (retry, circuit breaker, caching, rate limit).
> Direvisi 28 Nov 2026 setelah review pra-coding (lihat `docs/11-review-pra-coding.md`). Angka free tier dicek 28 Nov 2026; cek ulang sebelum dipakai karena vendor bisa mengubahnya.

---

## 1. Kapasitas, Hosting & Database

### 1.1 Estimasi beban (6 gerai sekarang, target belasan, headroom 20)

| Parameter | 6 gerai (sekarang) | 20 gerai (headroom) |
| :--- | :--- | :--- |
| Transaksi / hari | ~720 (asumsi 120/gerai) | ~2.400 |
| Baris transaksi / tahun | ~263 ribu | ~876 ribu |
| Ukuran DB + index + audit log / tahun | ~150–200 MB | ~600 MB |
| User aktif bersamaan | 6–8 | 20–25 |
| Request / menit di jam puncak | 20–60 | 100–200 |

Semua angka di atas **perkiraan**: volume transaksi per gerai belum diukur (lihat `OQ-07`). Beban ini kecil: satu server kecil sudah cukup, tidak perlu microservices atau Kubernetes.

### 1.2 Keputusan hosting per tahap

| Tahap | App (Next.js) | Database | Cache / rate limit | Observability | Biaya |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Dev lokal** | `npm run dev` | Postgres di `docker compose` | Redis di `docker compose` | Collector + Prometheus + Grafana + Jaeger v2 + Loki di `docker compose` | Rp 0 |
| **Pilot (1–2 gerai, 2–4 minggu)** | 1 server Node (VPS kecil atau Oracle Cloud Always Free) | **Neon Free** (`ap-southeast-1`) + backup harian sendiri | Redis di server yang sama | **Grafana Cloud Free** + **Sentry Developer** | Rp 0 sampai ~Rp 100rb/bln |
| **Produksi (6 → belasan gerai)** | 1 VPS Jakarta/Singapura (min. 2 vCPU, 4 GB RAM), Next.js `output: standalone` di belakang Caddy (HTTPS otomatis) | **Postgres 18 di VPS yang sama** *atau* Neon berbayar | Redis di VPS | Grafana Cloud Free + Sentry Developer (VPS cuma jalanin collector) | ~Rp 100–150rb/bln VPS + R2 gratis |

**Kenapa bukan Vercel Hobby:** Vercel membatasi paket Hobby untuk pemakaian personal non-komersial, sedangkan ini aplikasi bisnis klien. Selain itu, di serverless state di memori (circuit breaker, fallback rate limit) hilang tiap invocation, jadi desain reliability di bagian 4 tidak jalan sebagaimana mestinya.

**Kenapa observability ke Grafana Cloud, bukan self-host di produksi:** Prometheus + Grafana + Jaeger + Loki di VPS yang sama makan RAM yang harusnya untuk app dan database. Grafana Cloud Free cukup untuk skala ini: 10k active series metrik, 50 GB masing-masing untuk logs, traces, profiles, retensi 14 hari, 3 user. Self-host tetap dipakai untuk dev lokal. Pindahnya cukup ganti exporter di `infra/otel/otel-collector-config.yaml`; kode app tidak berubah.

### 1.3 Perbandingan opsi database

| Opsi | Free tier (dicek 28 Nov 2026) | Risiko | Dipakai untuk |
| :--- | :--- | :--- | :--- |
| **Neon Free** | 1 GB storage/project, 100 CU-jam/bulan, scale-to-zero, tidak dipause permanen. Restore point-in-time hanya **6 jam**, 1 snapshot manual | 1 GB habis ~1,5–2 tahun di 20 gerai; restore 6 jam tidak cukup untuk kesalahan yang baru ketahuan besok | **Pilot**, dan produksi awal **asal** backup harian sendiri jalan |
| **Supabase Free** | 500 MB, 2 project aktif. Project dipause kalau aktivitas DB terlalu sedikit dalam seminggu; **tidak ada backup harian** di Free | Pause + tanpa backup = tidak layak untuk data uang | Tidak dipakai |
| **Postgres 18 di VPS** | Ikut biaya VPS | Backup, update, dan keamanan OS jadi tanggung jawab kita | **Produksi** (pilihan utama) |

### 1.4 Backup (wajib, apa pun opsinya)

- **Harian 01:00 WIB:** `pg_dump` → kompres → enkripsi (`BACKUP_ENCRYPTION_PASSPHRASE`) → upload ke Cloudflare R2 (`BACKUP_BUCKET`). Dijalankan dari cron di VPS atau GitHub Actions terjadwal.
- **Retensi:** 30 harian + 12 bulanan.
- **Bukti jalan:** job menulis metrik `linkkas_backup_last_success_timestamp_seconds`; alert kalau > 26 jam tidak sukses (`infra/prometheus/alert-rules.yml`).
- **Uji restore:** sebelum rilis pilot, lalu tiap 3 bulan, ke database terpisah. Backup yang belum pernah di-restore dianggap tidak ada.
- **Target:** RPO ≤ 24 jam, RTO ≤ 2 jam.

---

## 2. Stack Observability (logs, metrics, traces, error)

```mermaid
flowchart LR
    APP["LinkKas app (OTel SDK + Pino + Sentry SDK)"]
    APP -- "OTLP: traces, metrics, logs" --> OTEL["OTel Collector (buang atribut PII)"]
    APP -- "exception & error frontend" --> SENTRY["Sentry Developer (free)"]
    OTEL -- traces --> TR["Lokal: Jaeger v2 | Produksi: Grafana Tempo"]
    OTEL -- metrics --> PROM["Lokal: Prometheus | Produksi: Grafana Cloud Metrics"]
    OTEL -- logs --> LOKI["Lokal: Loki | Produksi: Grafana Cloud Logs"]
    PROM --> GRAFANA["Grafana"]
    TR --> GRAFANA
    LOKI --> GRAFANA
```

| Pilar | Tool | Catatan |
| :--- | :--- | :--- |
| Instrumentasi | OpenTelemetry SDK Node | Auto-instrumentasi HTTP + `pg`, ditambah span bisnis (bagian 3) |
| Logs | Pino (JSON) → OTLP → Loki | Setiap log membawa `trace_id`, `span_id`, `outlet_id`, `user_id`. Tidak pernah PIN, nomor rekening/kartu, atau secret |
| Metrics | OTLP → collector → Prometheus | **Satu jalur saja.** Tidak ada endpoint `/api/metrics` yang di-scrape langsung |
| Traces | OTLP → Jaeger v2 (lokal) / Tempo (produksi) | Jaeger v1 sudah end-of-life 31 Des 2025, jadi dipakai v2 |
| Dashboard & alert | Grafana + `alert-rules.yml` | Datasource Prometheus, Jaeger, Loki sudah di-provision dan saling tersambung lewat trace ID |
| Error | Sentry Developer | 1 user, 5.000 error/bulan, alert hanya email. Cukup untuk 1 developer |

**Batasan yang sudah diterima:** retensi 14 hari di Grafana Cloud Free, 1 user Sentry, alert Sentry hanya email. Kalau tim developer > 1 orang, Sentry perlu Team plan.

---

## 3. Peta Tracing per Domain

Nama span pakai istilah bisnis LinkKas supaya terbaca saat debugging. Kategori `order / payment / inventory / notification` disimpan sebagai atribut `linkkas.domain`, jadi filter per kategori tetap bisa.

| `linkkas.domain` | Alur LinkKas | Span | Atribut wajib (tanpa PII) |
| :--- | :--- | :--- | :--- |
| `order` | Catat transaksi | `tx.create` → `tx.validate` → `tx.idempotency_check` → `tariff.match` → `tx.persist` | `outlet.id`, `product.code`, `tx.channel`, `tx.status`, `tx.profit_overridden` |
| `payment` | Metode bayar, ajukan batal (dana tertahan), keputusan owner | `payment.method_record`, `void.request`, `void.decide`, `void.reverse` | `payment.method`, `void.decision`, `tx.status.from`, `tx.status.to` |
| `inventory` | Katalog produk & tabel tarif (stok barang retail menyusul kalau masuk scope) | `catalog.lookup`, `tariff.match`, `cache.lookup` | `product.id`, `tariff.rule_id`, `cache.hit` |
| `notification` | Badge approval owner, AI insights, WhatsApp (v2) | `notify.void_badge`, `ai.aggregate_sql`, `ai.llm_call`, `ai.fallback` | `ai.source`, `circuit_breaker.state`, `retry.attempt` |

---

## 4. Reliability (`src/lib/reliability/`)

Mengasumsikan app jalan sebagai **satu proses Node yang hidup terus** (bagian 1.2). Kalau nanti jalan di lebih dari satu instance, state circuit breaker dan rate limit wajib pindah ke Redis.

| Mekanisme | Dipasang di | Kebijakan | Tidak boleh |
| :--- | :--- | :--- | :--- |
| **Retry** (exponential backoff + jitter) | Koneksi DB transien, upload R2, Gemini | DB: 3×, R2/Gemini: 2×, base 200 ms, jitter 0–100 ms | Retry error 4xx, validasi, atau konflik status. Retry `POST` transaksi **hanya** dengan `Idempotency-Key` yang sama (`BR-13`) |
| **Circuit breaker** | Gemini API, object storage R2 | 3 gagal dalam 60 dtk → OPEN 60 dtk → HALF_OPEN. Saat OPEN: AI pakai fallback deterministik (`BR-14`), foto nota bisa diunggah ulang nanti | Dipasang di database. Kalau DB mati, app memang harus gagal dengan jelas |
| **Caching** (cache-aside, Redis + fallback LRU di memori) | Katalog & tarif (TTL 300 dtk, invalidasi saat owner ubah tarif), AI insights (TTL 1800 dtk), ringkasan dashboard (TTL 60 dtk, invalidasi saat ada transaksi/approval) | — | Cache status transaksi, status batal, atau saldo apa pun |
| **Rate limit** (sliding window, Redis) | Login: 10/15 menit/IP + kunci akun setelah 5× gagal (`BR-15`). Tulis: 60/menit/user. AI & ekspor: 10/menit/owner | — | Rate limit yang memblokir kasir saat antrean ramai tanpa pesan jelas (`CP-xxx`) |

**Redis gratis kalau tidak self-host:** Upstash Free 500K command/bulan, 256 MB. Untuk 6 gerai cukup; di 20 gerai dengan cache dashboard + rate limit bisa mepet, jadi produksi pakai Redis di VPS.

---

## 5. Metrik Kustom

Mengikuti OTel semantic conventions; metrik HTTP otomatis bernama `http_server_request_duration_seconds_*` dengan label `http_route` dan `http_response_status_code`.

- `linkkas_transactions_total{outlet_code, category, channel, payment_method, status}`
- `linkkas_void_requests_total{outlet_code, action=requested|approved|rejected}`
- `linkkas_pending_void_open` (gauge)
- `linkkas_ai_insights_requests_total{source=ai_enhanced|deterministic_fallback|cache}`
- `linkkas_circuit_breaker_state{service}` (0 closed, 1 half-open, 2 open)
- `linkkas_cache_operations_total{namespace, result=hit|miss|bypass}`
- `linkkas_rate_limit_blocked_total{route}`
- `linkkas_backup_last_success_timestamp_seconds`

`outlet_code` aman sebagai label karena jumlahnya kecil (≤ 20). **Jangan** jadikan `user_id`, `transaction_id`, atau nominal sebagai label metrik: itu meledakkan jumlah series dan melewati batas 10k Grafana Cloud Free.

---

## Sumber (dicek 28 Nov 2026)
- Grafana Cloud Free: https://grafana.com/pricing/ dan https://grafana.com/products/cloud/free-tier/
- Sentry Developer plan: https://sentry.io/pricing/
- Neon Free & history window: https://neon.com/docs/postgres/backup-restore/history-window
- Supabase pausing & limit Free: https://supabase.com/docs/guides/platform/free-project-pausing
- Vercel Hobby non-komersial: https://vercel.com/docs/plans/hobby
- Upstash Redis Free: https://upstash.com/docs/redis/overall/billing
- Jaeger v1 EOL: https://jaegertracing.io/download/
