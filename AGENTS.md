# Proyek: LinKas — Multi-Gerai BRILink Transaction & Profit Tracker

## Ringkasan
Aplikasi web mobile-first (PWA) untuk mencatat transaksi harian, pengeluaran operasional, pembatalan berbasis approval Owner, laporan keuntungan bersih, dan AI Business Insights bagi 1 Owner dan 6 gerai BRILink (target belasan; desain harus aman sampai 20 gerai), 1 pegawai per gerai, (campuran EDC Fisik & BRILink Mobile). v1 fokus pada pencatatan transaksi & keuntungan bersih tanpa modul modal awal/saldo multi-bank.

## Dokumen Rujukan (Single Source of Truth)
- `docs/01-prd.md` — Masalah, Pengguna, Metrik, Scope v1, User Stories (`US-001`–`010`), Pertanyaan Terbuka (`OQ-01`–`06`)
- `docs/02-business-rules.md` — Aturan Bisnis (`BR-01`–`16`), Lifecycle Entitas, Validasi, Invarian Laporan
- `docs/03-roles-permissions.md` — Daftar Role (`OWNER`, `STAFF`) & Matriks Permission (`C/R/U/D/A`)
- `docs/04-ux-ui-design-spec.md` — Sitemap, Layar (`SCR-01`–`10`), Design Tokens, 10 State Wajib, Glosarium, Copy (`CP-001`–`22`)
- `docs/05-system-design-build-spec.md` — Tech Stack, Arsitektur, ERD, Schema PostgreSQL, NFR, ADR, Struktur Repo
- `docs/06-api-spec.md` — Kontrak API `/api/v1/*` (`API-01`–`16`), Error Catalog, Integrasi
- `docs/07-security-testing-ops.md` — Keamanan OWASP, UU PDP, Test Cases (`TC-001`–`20`), UAT, Ops & Runbook
- `docs/08-team-estimation-roadmap.md` — Struktur Tim, Timeline, Estimasi Biaya
- `docs/09-infra-observability-reliability.md` — Penempatan DB, Stack Observability Free (OTel, Prometheus, Grafana, Jaeger, Sentry), Peta Tracing 4 Domain, & Reliability (Retry, Circuit Breaker, Cache, Rate Limit)
- `docs/11-review-pra-coding.md` — Hasil review pra-coding 28 Nov 2026: yang sudah diperbaiki & keputusan yang masih ditunggu dari Owner. **Baca sebelum mulai task apa pun.**
- `docs/10-task-list-checklist.md` — Task List (`T-001`–`18`) & Checklist Kesiapan

## Stack & Perintah
- **Frontend (`src/`)**: Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS v4, Vitest, Playwright — me-rewrite `/api/v1/*` ke Backend Rust (`http://127.0.0.1:8080`).
- **Backend API (`backend/`)**: **Rust (Edition 2024) + Axum 0.8 + Tokio + SQLx 0.8 (PostgreSQL 16/18)** + Redis 7 (`ioredis`/`redis-rs` + LRU fallback) + Argon2id + Gemini API (`gemini-2.5-flash` + fallback deterministik).
- **Observability & Reliability**: OpenTelemetry SDK + OTel Collector, JSON structured logs (`tracing` Rust & Pino frontend), Prometheus metrics, Loki logs, Grafana dashboards, Jaeger v2 tracing, Sentry error tracking, serta modul reliability (`backend/src/reliability/` & `src/lib/reliability/`).
- **Perintah**:
  - Infra Lokal (DB + Redis + OTel + Prometheus + Grafana + Jaeger v2 + Loki): `docker compose up -d`
  - Frontend Dev & Cek: `npm run dev` | `npm run lint && npm run typecheck && npm run test && npm run build`
  - Rust Backend Dev & Cek: `cd backend && cargo run` | `cd backend && cargo fmt --check && cargo clippy -- -D warnings && cargo test`

## Konvensi
- Struktur folder: `src/app/` (halaman & API), `src/lib/domain/` (logika bisnis murni `BR-xx`), `src/lib/db/` (Drizzle schema & queries), `src/lib/auth/` (session & RBAC), `src/lib/ai/` (analytics & Gemini), `src/lib/observability/` (OTel, Pino logger, Prometheus metrics, domain tracers), `src/lib/reliability/` (retry, circuit breaker, cache, rate limit), `src/components/` (UI), `infra/` (config OTel/Prometheus/Grafana).
- Penamaan: DB `snake_case`, JSON API & kode TS `camelCase`, komponen React `PascalCase`, util/service `kebab-case`.
- Seluruh teks error/notifikasi/UI copy wajib merujuk ke `CP-xxx`, Glosarium `4.6`, dan **UX Copy Style Guide (`docs/04-ux-ui-design-spec.md` bagian 4.7 — adaptasi Amartha)**:
  - Format uang **`Rp` tanpa spasi** (`Rp1.010.000`, bukan `Rp 1.010.000`), tanggal `28 Nov 2026`, waktu `14:35 WIB`, rentang en-dash berspasi (`Rp1.000.000 – Rp2.000.000`).
  - Pakai **`Anda`** (kapital `A`, bukan `kamu`), **`tidak`** (bukan `gak`), **sentence case** untuk judul/header/dialog/toast, **Title Case** hanya untuk tombol CTA & badge, **tanpa emoji** di UI copy, **tanpa kata `"Yakin"`** di konfirmasi, dan **tanpa `!`** di pesan error.
- Gaya ilustrasi utama: **Maskot EDC hand-drawn** (`docs/design-assets/illustrations/mascot-sheets/`), dengan teks label dirender oleh HTML/React (bukan teks bawaan gambar).

## Aturan Keras (Tidak Boleh Dilanggar)
1. **Uang selalu integer Rupiah (`BIGINT`)**, tidak pernah `float`/`double`/desimal.
2. **Dilarang hard delete** pada `transactions`, `void_requests`, `expenses`, dan `audit_logs` (`BR-07`).
3. **Hold Cash wajib saat `PENDING_VOID`**: hanya transaksi `POSTED` yang masuk perhitungan Total Cash, Metode Bayar, dan Keuntungan Aktif (`BR-05`, `BR-08`).
4. **Status `VOIDED` bersifat permanen (*immutable*)**: tidak ada transisi keluar dari `VOIDED` (`BR-09`).
5. **Isolasi Gerai & Otorisasi Server-Side**: setiap query/mutasi role `STAFF` wajib memaksa filter `outlet_id = session.outlet_id` di server, dan `STAFF` dilarang memanggil endpoint approval (`BR-10`, `3.3`).
6. **Zona waktu**: simpan UTC (`timestamptz`), hitung `business_date` berdasarkan `Asia/Jakarta` (WIB) (`BR-06`).
7. **Privasi UU PDP**: jangan pernah menyimpan NIK, nomor kartu ATM penuh, atau nomor rekening penuh pelanggan; jangan log PIN/password/secret.
8. **AI tidak pernah menghitung uang**: angka analitik wajib dari query SQL deterministik; LLM hanya menulis narasi dengan timeout 5 detik & fallback otomatis (`BR-14`).
9. **Jangan ubah schema tanpa membuat file migrasi Drizzle** (`drizzle-kit generate`).
10. **Jangan pakai hosting serverless** (Vercel/Cloudflare Workers) untuk produksi; app jalan sebagai satu proses Node (`09` bagian 1.2).
11. **Jangan tambah dependensi baru tanpa izin** dan **jangan hapus/ubah test agar lolos**.

## Definition of Done (per Task)
- Semua unit/integration test terkait lolos (`npm run test`), `npm run lint` & `npm run typecheck` bersih.
- Acceptance criteria `US-xxx`, aturan bisnis `BR-xx`, dan state layar (`4.5`) terpenuhi.
- Perubahan sensitif (otorisasi, kalkulasi uang, migrasi DB) sudah direview sebelum merge.
