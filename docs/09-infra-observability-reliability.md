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

| Tahap | App (Next.js UI + Rust API) | Database | Cache / rate limit | Observability | Biaya |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Dev lokal** | `npm run dev` (`:3000`) + `cd backend && cargo run` (`:8080`) | Postgres di `docker compose` atau Neon Dev | Redis di `docker compose` atau Upstash | Collector + Prometheus + Grafana + Jaeger v2 + Loki di `docker compose` | Rp 0 |
| **Pilot (1–2 gerai, 2–4 minggu)** | 1 VPS kecil (Next.js standalone `:3000` + binary Rust `linkkas-api` `:8080` di belakang Caddy) | **Neon Free** (`ap-southeast-1`) + backup harian sendiri | Upstash Free / Redis di VPS | **Grafana Cloud Free** + **Sentry Developer** | Rp 0 sampai ~Rp 100rb/bln |
| **Produksi (6 → belasan gerai)** | 1 VPS Jakarta/Singapura (min. 2 vCPU, 4 GB RAM), Next.js `output: standalone` + Rust binary `linkkas-api` di belakang Caddy (HTTPS otomatis) | **Postgres 18 di VPS yang sama** *atau* Neon berbayar | Redis di VPS | Grafana Cloud Free + Sentry Developer (VPS cuma jalanin collector) | ~Rp 100–150rb/bln VPS + R2 gratis |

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

### 1.4 Pembaruan otomatis aplikasi terpasang (PWA)

Alur rilis: push ke `main` → CI (`ci.yml`) → `docker-publish.yml` membangun image `linkas-web` & `linkas-api` ke GHCR dengan `--build-arg APP_VERSION=<sha>` → Railway (service image dengan *auto updates: latest tag, as soon as ready*) menarik image baru. Agar HP penjaga/Owner yang sudah memasang PWA ikut terbarui tanpa instal ulang:

- `next.config.ts` menanam `NEXT_PUBLIC_APP_VERSION` (= `APP_VERSION` dari CI, atau SHA git lokal) ke bundle klien & server; `GET /app-version` (no-store) mengembalikan versi yang sedang disajikan.
- `PwaRegistrar` membandingkan versi bundle dengan `/app-version` saat aplikasi dibuka, kembali aktif, dan tiap 5 menit. Bila berbeda: muat ulang langsung saat baru dibuka atau lama di latar belakang; saat sedang dipakai tampilkan bilah "Versi baru LinKas sudah siap · Muat Ulang" dan muat ulang otomatis begitu aplikasi ditinggal (agar input transaksi tidak hilang). `sessionStorage` mencegah muat ulang berulang bila cache masih menyajikan bundle lama.
- `middleware.ts` memberi `Cache-Control: no-cache, must-revalidate` pada dokumen HTML; aset `/_next/static` tetap immutable berhash. Service worker (`public/sw.js`) hanya meng-cache aset brand dan selalu network-first untuk navigasi, didaftarkan dengan `updateViaCache: "none"`.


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

`outlet_code` aman sebagai label karena jumlahnya kecil (≤ 20). **Jangan** jadikan `user_id`, `admin_id`, `owner_id`, `process.owner`, IP private/server/client, `transaction_id`, atau nominal sebagai label metrik: selain melanggar privasi/keamanan, itu juga meledakkan jumlah series dan melewati batas 10k Grafana Cloud Free.

---

## 6. Keamanan Observability (Wajib)

Aturan keamanan ini berlaku untuk seluruh environment LinkKas (dev lokal `docker-compose.yml` maupun produksi VPS + Grafana Cloud Free).

### 6.1 Akses Grafana (SSO, MFA & Pembatasan Grup)

- **Grafana Cloud (Produksi):** Login menggunakan akun SSO Grafana Cloud (Google/GitHub/OIDC) dengan **MFA/2FA (TOTP) WAJIB aktif** untuk seluruh akun (Owner & admin teknis). Nonaktifkan self-signup; hanya anggota yang diundang secara eksplisit ke grup/tim `linkkas-tech` yang boleh masuk.
- **Grafana Self-Hosted / OIDC:** Jika memakai Grafana self-hosted, wajib aktifkan OIDC (`auth.generic_oauth`), petakan role/grup secara ketat (`GF_AUTH_GENERIC_OAUTH_ROLE_ATTRIBUTE_STRICT=true`, `GF_USERS_AUTO_ASSIGN_ORG=false`), dan setelah SSO aktif matikan form login standar (`GF_AUTH_DISABLE_LOGIN_FORM=true`).
- **Akun Admin Darurat (Break-Glass):** Sisakan maksimal 1 akun admin darurat dengan password acak kuat (≥ 24 karakter) yang **hanya disimpan di secret manager**, tidak pernah di repo atau file config ter-commit.

### 6.2 Metrik Tidak Boleh Publik

- **Grafana terkunci:** Matikan anonymous access (`GF_AUTH_ANONYMOUS_ENABLED=false`), public dashboards (`GF_PUBLIC_DASHBOARDS_ENABLED=false`), external snapshots (`GF_SNAPSHOTS_EXTERNAL_ENABLED=false`), dan iframe embedding (`GF_SECURITY_ALLOW_EMBEDDING=false`). Jangan pernah membagikan link dashboard publik/embed tanpa login.
- **Prometheus & endpoint metrik internal-only:**
  - Container `prometheus` dan `jaeger` tidak mem-publish port ke host/internet (`docker-compose.yml` & `infra/prod/docker-compose.prod.yml`); akses hanya dari jaringan internal Docker oleh Grafana.
  - Aplikasi LinkKas tidak mengekspose `/metrics` atau `/api/metrics`. Semua jalur `/metrics*`, `/api/metrics*`, `/api/v1/metrics*`, `/logs*`, `/debug*`, dan `/internal*` diblokir `404` oleh `src/middleware.ts` dan `infra/prod/Caddyfile`.
- **Sanitasi metrik 3 lapis:** `sanitizeMetricAttributes()` (`src/lib/observability/pii.ts`), `METRIC_ATTRIBUTE_DENY_LIST` + `autoDetectResources: false` (`src/lib/observability/otel.ts`), serta `attributes/drop_pii` (`infra/otel/otel-collector-config.yaml`) memblokir password, PIN, `admin_id`, `owner_id`, `user_id`, `process.owner`, `db.user`, dan semua IP private/server/client.

### 6.3 Log Internal Dikunci, Sanitasi PII & Retensi Otomatis

- **Loki & log file internal-only:** Loki tidak mem-publish port `3100` ke host/internet; akses baca hanya melalui Grafana yang sudah login. Di VPS produksi, direktori `/var/log/linkkas` dikunci `chmod 700` / file `600` milik `root:root` (`infra/prod/vps-harden.sh`).
- **Pembatasan role pembaca log:** Di Grafana, hanya role/tim teknis khusus (`Admin` / tim `linkkas-tech` dengan izin datasource Logs/Loki) yang boleh membaca log; user Viewer bisnis hanya melihat dashboard ringkasan, bukan raw logs.
- **Masking data sensitif wajib:** Nomor WA/HP (`08...`, `+628...`), PIN, OTP, token/Bearer, payload QRIS EMV (`000201...`), NIK, nomor rekening/kartu, dan kredensial DB/Redis **wajib di-redact** oleh `src/lib/observability/pii.ts`, `logger.ts`, dan `otel-collector-config.yaml`. Field `user_id` dan `outlet_id` diperbolehkan pada log terstruktur untuk audit.
- **Audit akses Grafana & log:** Aktifkan log autentikasi (`GF_LOG_FILTERS=auth:info`) pada Grafana self-hosted, dan audit log login/query/akses di Grafana Cloud (`Administration → Usage & audit` / log event auth) agar selalu tercatat siapa yang login ke Grafana dan siapa yang membuka log.
- **Retensi otomatis:**
  - Grafana Cloud Free & Loki dev lokal: **14 hari (`336h`)** dihapus otomatis oleh compactor (`infra/loki/loki-config.yaml`).
  - Log VPS (`/var/log/linkkas/*.log`) & Loki self-hosted produksi: **90 hari** (`rotate 90` di `/etc/logrotate.d/linkkas` via `infra/prod/vps-harden.sh`; `retention_period: 2160h` pada Loki self-hosted) lalu terhapus otomatis.

### 6.4 Aturan Secret

- Password Grafana/DB/Redis, token OTLP (`OTEL_EXPORTER_OTLP_HEADERS`), `SENTRY_DSN`, `SESSION_SECRET`, dan `BACKUP_ENCRYPTION_PASSPHRASE` **dilarang keras** berada di kode, repo Git, atau file config ter-commit.
- Semua rahasia hanya masuk lewat environment variable runtime / secret manager (`.env.local` / `.env.prod` dengan `chmod 600`, di-ignore oleh `.gitignore`).

### 6.5 Checklist Verifikasi Keamanan Observability (Semua Wajib GAGAL)

Jalankan 3 pengujian berikut setelah setup/deploy. **Ketiganya harus GAGAL (ditolak):**

1. **Akses Grafana tanpa login (anonymous / incognito):**
   - Buka Grafana di browser Incognito atau jalankan:
     ```bash
     curl -i http://127.0.0.1:3001/api/datasources
     ```
   - **Hasil wajib:** HTTP `401 Unauthorized` (atau redirect `302` ke halaman login); tidak ada dashboard, metrik, atau log yang tampil.
2. **Akses Prometheus / Loki / endpoint `/metrics` & `/logs` dari luar jaringan internal:**
   - Dari host/internet jalankan:
     ```bash
     curl -m 3 http://<HOST_ATAU_IP>:9090/api/v1/targets
     curl -m 3 http://<HOST_ATAU_IP>:3100/ready
     curl -i https://<DOMAIN_LINKKAS>/metrics
     curl -i https://<DOMAIN_LINKKAS>/api/logs
     ```
   - **Hasil wajib:** Port `9090` (Prometheus) dan `3100` (Loki) **Connection Refused / Timeout** (tidak ter-publish); endpoint `/metrics` dan `/api/logs` mengembalikan **HTTP `404`**.
3. **Login Grafana dengan akun di luar grup `linkkas-tech` (atau tanpa MFA):**
   - Coba login memakai akun di luar daftar undangan/grup `linkkas-tech` (atau akun OIDC tanpa mapping role yang diizinkan).
   - **Hasil wajib:** **Ditolak (`Access Denied` / `403` / login gagal)** karena `GF_USERS_ALLOW_SIGN_UP=false`, `GF_USERS_AUTO_ASSIGN_ORG=false`, dan `GF_AUTH_GENERIC_OAUTH_ROLE_ATTRIBUTE_STRICT=true`.

---

## Sumber (dicek 28 Nov 2026)
- Grafana Cloud Free: https://grafana.com/pricing/ dan https://grafana.com/products/cloud/free-tier/
- Sentry Developer plan: https://sentry.io/pricing/
- Neon Free & history window: https://neon.com/docs/postgres/backup-restore/history-window
- Supabase pausing & limit Free: https://supabase.com/docs/guides/platform/free-project-pausing
- Vercel Hobby non-komersial: https://vercel.com/docs/plans/hobby
- Upstash Redis Free: https://upstash.com/docs/redis/overall/billing
- Jaeger v1 EOL: https://jaegertracing.io/download/
