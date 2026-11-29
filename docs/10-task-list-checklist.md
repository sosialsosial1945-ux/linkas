# Bagian 10 & 11 — Task List Eksekusi & Checklist Kesiapan

---

## 10.2 Task List Pembangunan MVP (`T-001` s.d. `T-021`)

> Urutan pengerjaan mengikuti prinsip template: **Fondasi → Schema → Aturan Bisnis + Unit Test → API + Integration Test → UI → Integrasi & QA**. Setiap task dirancang selesai dalam 1 sesi kerja fokus dan punya kriteria verifikasi jelas.

| ID | Task | Story / BR | Bergantung Pada | Ukuran | Cara Verifikasi | Status |
| :--- | :--- | :--- | :---: | :---: | :--- | :---: |
| `T-001` | Setup repo Next.js 15 + TS + Tailwind v4 + ESLint + Vitest + CI GitHub Actions | `5.1`, `5.10` | — | S | `npm run lint && npm run typecheck && npm run build` hijau | **Done** |
| `T-019` | Fondasi observability (`src/lib/observability/`): OTel SDK Node + auto-instrumentasi HTTP/`pg`, Pino JSON dengan `trace_id`, Sentry SDK, helper span bisnis dengan atribut `linkkas.domain`; `docker compose up` jalan dan data terlihat di Grafana | `09` bagian 2–3, 5 | `T-001` | S | 1 request contoh muncul sebagai trace di Jaeger, log-nya di Loki (klik dari trace), metrik HTTP di Prometheus, error uji di Sentry | **Done** |
| `T-020` | Modul reliability (`src/lib/reliability/`): retry, circuit breaker, cache (Redis + LRU fallback), rate limit, beserta metriknya + **unit test** semua state | `09` bagian 4 | `T-001` | M | Unit test: retry tidak jalan untuk 4xx, breaker CLOSED→OPEN→HALF_OPEN→CLOSED, cache jalan saat Redis mati, rate limit memblokir request ke-11 login | **Done** |
| `T-002` | Schema PostgreSQL (12 tabel, termasuk `receivables` & `receivable_payments`) + migrasi SQLx Rust (`backend/migrations/`) + script seed realistis (6 gerai, produk, tarif 3 mode) | `5.3`, `8.4`, `BR-01`, `BR-17`, `BR-18` | `T-001` | M | Migrasi jalan bersih + seed terisi + uji constraint `BIGINT` & enum | **Done** |
| `T-003` | Implementasi logika bisnis murni (`backend/src/domain/`): kalkulasi tarif 3 mode, total, laba, cut-off WIB, validasi transisi status (`VOIDED`, `receivables`, `expenses`) & invarian laporan + **Unit Test 100%** | `BR-01`–`BR-18` | `T-002` | M | `TC-005`–`015`, `TC-017`, `TC-019`, `TC-020` unit test Rust lolos 100% | **Done** |
| `T-004` | Sistem Auth 1 pintu Rust (`API-01`–`03`), hash Argon2id PIN/Password, session DB, lockout 5× gagal, rate-limit 10/15m/IP, middleware RBAC & isolasi `outlet_id` | `US-001`, `BR-15`, `BR-16` | `T-002` | M | Unit & router test + integrasi `TC-001`–`004`, `TC-016` lolos | **Done** |
| `T-005` | API Master Data Rust: Gerai, Pegawai (+ offboarding revoke sesi instan), Produk (+ `cash_flow_direction`), & Tarif Keuntungan 3 Mode (`API-13`–`15`) + Audit Log | `US-009`, `BR-01`, `BR-12` | `T-004` | M | CRUD & anti-overlap tarif + audit log terverifikasi | **Done** |
| `T-006` | API Transaksi & Ringkasan Kasir Rust (`API-04`, `API-05`, `API-11`) termasuk `Idempotency-Key`, override audit, & pemisahan fisik vs non-tunai (`BR-18`) | `US-002`, `US-003`, `BR-13`, `BR-18` | `T-003`, `T-005` | M | Integration test `TC-005`–`008` + live Neon DB lolos | **Done** |
| `T-007` | API Pembatalan Berbasis Approval Rust (`API-06`–`08`: `PENDING_VOID` hold cash, Owner Approve `VOIDED` permanen / Reject `POSTED`) + API Uang Belum Kembali (`BR-17`: Kasbon, Salah TF, Dana Talangan) | `US-004`, `US-005`, `BR-07`–`10`, `BR-17` | `T-006` | M | Integration test `TC-009`–`014` + anti-hard-delete lolos | **Done** |
| `T-008` | API Pengeluaran Operasional Rust (`API-09`: kios/pusat + Owner void `ACTIVE→VOIDED`, upload R2 menyusul setelah R2 aktif) | `US-006`, `BR-11` | `T-004` | S | Integration test `TC-015` + isolasi pengeluaran pusat lolos | **Done** |
| `T-009` | UI Single-Entry Login (`SCR-01`) + Layout Navigation Portal Pegawai & Portal Owner + Design Tokens (`4.4`) + Native `<dialog>` & Mobile Keyboard Safe | `US-001`, `SCR-01` | `T-004` | S | Login `OWN-01` vs `PEG-G1-01` auto-redirect benar + lint/typecheck/build hijau | **Done** |
| `T-010` | UI Portal Pegawai: Beranda 8 Favorit + "Sama Seperti Tadi" (`SCR-02`) & Form Cepat + Keypad `000` + Auto Keuntungan 3 Mode (`SCR-03`) | `US-002`, `US-003`, `SCR-02`, `SCR-03` | `T-006`, `T-009` | L | Lint, typecheck, standalone build hijau; alur 1 tangan siap uji HP | **Done** |
| `T-011` | UI Portal Pegawai: Riwayat + Modal Ajukan Batal Hold Cash (`SCR-04`), Pengeluaran Kios & Uang Belum Kembali Kasbon/Salah TF/Talangan (`SCR-05`) | `US-004`, `US-006`, `BR-17`, `SCR-04`, `SCR-05` | `T-007`, `T-008`, `T-010` | M | Banner *Hold Cash* (`CP-004`), modal radio-tile anti-geser, & pelunasan piutang aktif | **Done** |
| `T-012` | API Dashboard Owner & Laporan P&L Rust (`API-10`) + Ekspor CSV UTF-8 BOM (`API-16`) + Audit Logs | `US-007`, `US-010`, `2.4` | `T-007`, `T-008` | M | Invarian konsistensi `2.4` & `TC-020` lolos 100% di 20.087 baris live Neon | **Done** |
| `T-013` | Engine AI Business Insights Rust (`API-12`): SQL statistik deterministik + integrasi Gemini 2.5 Flash (timeout 5 dtk + Circuit Breaker) + cache 30 menit + fallback | `US-008`, `BR-14` | `T-012` | M | `TC-018` lolos live Neon (`AI_ENHANCED` & `DETERMINISTIC_FALLBACK`) | **Done** |
| `T-014` | UI Dashboard Owner (`SCR-06`): 4 Kartu Angka Bersih, Ranking 6 Gerai, Grafik Tren, & Panel AI Business Insights | `US-007`, `US-008`, `SCR-06` | `T-009`, `T-012`, `T-013` | L | Drill-down ke gerai jalan + responsif HP & Desktop | **Done** |
| `T-015` | UI Owner: Detail Gerai & Filter Multi-Dimensi + Ekspor (`SCR-07`), Approval & Arsip Permanen Dibatalkan (`SCR-08`), Pengeluaran & P&L (`SCR-09`) | `US-005`, `US-006`, `US-007`, `US-010` | `T-014` | L | Alur Approve/Reject & arsip anti-hapus berjalan mulus | **Done** |
| `T-016` | UI Pengaturan Master & Audit Log (`SCR-10`): Gerai, Akun Pegawai (+ offboarding), Produk, & Tabel Tarif 3 Mode | `US-009`, `SCR-10` | `T-005`, `T-014` | M | Owner bisa tambah produk/tarif & nonaktifkan pegawai tanpa coding | **Done** |
| `T-017` | E2E Browser Walkthrough penuh (10 layar `SCR-01`–`10` + `/privasi`) + Audit OWASP Security Checklist (`7.3`) + PWA Manifest | `7.3`, `8.1`, `8.3` | `T-015`, `T-016` | M | E2E live browser 10/10 layar hijau + audit OWASP live 7/7 + `npm audit` 0 vuln | **Done** |
| `T-021` | Job backup harian (`pg_dump` terenkripsi AES-256-CBC → R2 / lokal, retensi 30 harian + 12 bulanan) + metrik `linkkas_backup_last_success_timestamp_seconds` + runbook & skrip restore | `09` bagian 1.4 | `T-002` | S | Skrip `backup-db.sh` & `restore-db.sh` (`r2` + `local` + `VERIFY_ONLY`) siap; uji `pg_dump` Neon menunggu `postgresql-client-18` & aktivasi R2 | **In Progress (Menunggu R2 & PG18 Client)** |
| `T-018` | Paket Deploy Staging & Production (`infra/prod/` Docker Rust + Next.js + Caddy + Compose + VPS harden) + Backup Restore Test + UAT 2 Gerai Pilot | `8.5`, `9.1`–`9.5` | `T-017` | M | Paket `infra/prod/` ter-hardening & build hijau; siap deploy VPS + UAT 2 gerai pilot | **Ready for Deploy & UAT** |

## 10.3 Cara Kerja per Sesi dengan AI Coding Agent
1. Mulai setiap sesi dengan menyebut **1 Task ID spesifik** (misal: *"Kerjakan `T-003` merujuk ke `docs/02-business-rules.md`"*), bukan menyuruh bangun semua sekaligus.
2. Minta agent merangkum rencana singkat sebelum menulis kode.
3. Review diff secara ketat pada bagian: **otorisasi (`outlet_id` & role)**, **kalkulasi uang (`BIGINT`)**, **transisi status (`PENDING_VOID`/`VOIDED`)**, dan **migrasi schema**.
4. Jika ada perubahan keputusan di tengah jalan, segera catat di Log Keputusan (`01-prd.md`) atau ADR (`05-system-design-build-spec.md`).

---

# Bagian 11 — Checklist Kesiapan

## A. Sebelum Coding (Gerbang Wajib)
- [x] Problem, user, dan metrik keberhasilan ditulis (`01-prd.md` 1.1–1.3) — *menunggu sign-off Owner*
- [x] Scope v1 dan out-of-scope ditulis tegas (`01-prd.md` 1.4)
- [x] Story Must-have punya acceptance criteria sukses/gagal/batas (`01-prd.md` 1.5)
- [x] Semua aturan bisnis punya rumus dan contoh angka (`02-business-rules.md` 2.1)
- [x] Lifecycle entitas utama termasuk transisi terlarang (`02-business-rules.md` 2.2)
- [x] Matriks permission lengkap (`03-roles-permissions.md` 3.2)
- [x] Glosarium istilah konsisten (`04-ux-ui-design-spec.md` 4.6)
- [x] Stack, arsitektur, dan data model lengkap (`05-system-design-build-spec.md` 5.1–5.3)
- [x] NFR utama: perangkat, jaringan, volume (`05-system-design-build-spec.md` 5.5)
- [x] Status legal (UU PDP & non-PJP BI/OJK) jelas (`07-security-testing-ops.md` 7.4)
- [x] File instruksi agent (`AGENTS.md`) dan task list awal (`T-001`–`T-018`) siap
- [x] **Konfirmasi Pertanyaan Terbuka `OQ-01` s.d. `OQ-04`** oleh Owner (`@Jemmi`) — **TERKUNCI (28 Nov 2026): Siap mulai coding `T-001`!**

## B. Sebelum Rilis Pilot (2 Gerai)
- [x] Semua 10 state layar sudah diimplementasikan (`4.5`) dan copy final (`4.7`, `TC-021` 100% bersih)
- [x] Error catalog lengkap terhubung ke UI (`6.3`, `CP-001`–`CP-022`)
- [x] Security checklist OWASP lolos (14/15 item selesai; sisa 1 item upload nota R2 menunggu aktivasi R2) (`7.3`)
- [x] Kebijakan privasi internal terpasang di `/privasi` (`7.4`)
- [x] Test case Must-have (`TC-001`–`21`) terverifikasi unit/router/live E2E dan **0 bug P0/P1** (`8.2`, `8.6`)
- [ ] UAT dengan Owner & 2 pegawai asli selesai dan lulus (`8.5`)
- [ ] Monitoring & alert aktif (`9.4` — siap sambungkan OTLP Grafana Cloud via `.env.prod`)
- [ ] Backup berjalan di R2 dan **restore penuh sudah dites** (`9.5` — skrip siap, butuh `postgresql-client-18` + R2 aktif)
- [x] Runbook 4 skenario siap (`9.6`)
- [ ] Video pelatihan 3 menit, panduan 1 halaman, dan grup support WA siap (`9.8`)

## C. Sebelum Rilis Penuh (6 Gerai)
- [ ] Metrik pilot 2 minggu sesuai target (`1.3`) atau keputusan penyesuaian tercatat
- [ ] Cutover dari buku manual di 4 gerai sisanya siap dijalankan (`9.3`)
- [ ] Verifikasi konsistensi laporan minggu pertama pilot cocok 100% (`2.4`)
