# Bagian 8 (Tambahan) — Struktur Tim, Timeline & Estimasi Biaya

Dokumen ini merinci kebutuhan **tim**, **jadwal pengerjaan**, dan **estimasi biaya development serta operasional bulanan** untuk membangun LinkKas v1 (6 gerai BRILink).

---

## 1. Pilihan Struktur Tim

Karena scope v1 sudah kita buat sangat fokus (Modular Monolith Next.js + PostgreSQL, tanpa modal awal dulu), ada **2 skenario tim** yang realistis:

### Skenario A — Lean / AI-Assisted Team *(Paling Efisien & Direkomendasikan)*
Cocok jika dikerjakan langsung bersama AI coding agent (seperti setup repo ini) dengan 1 engineer atau kamu sendiri sebagai technical founder/owner.

| Role | Jumlah | Tanggung Jawab |
| :--- | :---: | :--- |
| **Product Owner (`@Jemmi`)** | 1 (part-time) | Menjawab `OQ-01`–`06`, validasi UI & rumus keuntungan, memimpin UAT & pilot di 2 gerai |
| **Fullstack Engineer + AI Coding Agent** | 1 | Setup repo, DB schema/migrasi, implementasi aturan bisnis `BR-01`–`16` + unit/integration test, UI mobile-first (Tailwind/shadcn), AI Insights, & deployment |
| **UI/UX & QA** | Dirangkap + uji langsung ke 2 pegawai | Mengikuti spec desain di `04-ux-ui-design-spec.md` & test case `TC-001`–`20` |

- **Total Durasi ke Pilot 2 Gerai**: **3 – 4 minggu** (kerja fokus).
- **Total Durasi ke Rollout 6 Gerai**: **5 – 6 minggu** (termasuk 2 minggu pilot).

---

### Skenario B — Tim Produk Kecil (Freelance / Agency / In-House)
Cocok jika ingin di-outsource atau dikerjakan oleh tim khusus tanpa Owner ikut mengawasi teknis harian.

| Role | Jumlah | Alokasi | Tanggung Jawab |
| :--- | :---: | :---: | :--- |
| **Product Owner / PM** | 1 | 25% | Prioritas backlog, review mingguan, koordinasi 6 gerai |
| **UI/UX Designer** | 1 | 50% (Minggu 1–2) | Wireframe hi-fi Figma 10 layar (`SCR-01`–`10`) + design tokens + clickable prototype |
| **Fullstack / Backend + Frontend Engineer** | 1–2 | 100% | Database, API `/v1/*`, unit & integration test, PWA mobile-first, AI Insights, export Excel |
| **QA Engineer** | 1 | 50% (Minggu 4–6) | Eksekusi `TC-001`–`20`, test HP Android murah & jaringan 3G, fasilitasi UAT |

- **Total Durasi ke Pilot 2 Gerai**: **5 – 6 minggu**.
- **Total Durasi ke Rollout 6 Gerai**: **7 – 8 minggu**.

---

## 2. Roadmap & Estimasi Timeline (Skenario Lean — 6 Minggu)

| Minggu | Fase | Deliverable Utama | Task ID (`10-task-list`) |
| :---: | :--- | :--- | :--- |
| **Minggu 1** | **Fondasi & Core Logic** | Finalisasi `OQ-01`–`04`, setup repo + CI + Drizzle PostgreSQL + seed 6 gerai, implementasi **100% aturan bisnis `BR-01`–`16` + unit test hijau**, Auth Login 1 pintu (`API-01`–`03`) | `T-001` s.d. `T-005` |
| **Minggu 2** | **API Inti & Portal Pegawai** | API transaksi + idempotency + approval batal (`API-04`–`09`), UI Portal Pegawai (`SCR-01`–`05`: login 1 pintu, grid favorit, keypad `000`, auto untung, ajukan batal + hold cash, pengeluaran kios) | `T-006` s.d. `T-010` |
| **Minggu 3** | **Portal Owner, AI Insights & Export** | API laporan & AI Insights (`API-10`–`16`), UI Portal Owner (`SCR-06`–`10`: dashboard 6 gerai, 4 kartu angka, filter lengkap, approval & arsip permanen dibatalkan, pengaturan master, export Excel) | `T-011` s.d. `T-015` |
| **Minggu 4** | **Hardening, QA & UAT** | E2E Playwright, security checklist OWASP, uji HP Android RAM 2 GB + jaringan lambat, deploy Staging & Production, UAT bersama Owner + 2 pegawai pilot | `T-016` s.d. `T-018` |
| **Minggu 5–6** | **Pilot 2 Gerai → Rollout 6 Gerai** | Operasional nyata di 2 gerai (2 minggu), perbaikan feedback minor, verifikasi metrik, lalu aktivasi seluruh 6 gerai | Pilot & Rollout |

---

## 3. Estimasi Biaya

### A. Estimasi Biaya Pembangunan (One-Time Development)
| Pendekatan | Estimasi Biaya | Catatan |
| :--- | :--- | :--- |
| **Build Mandiri dengan AI Coding Agent (di workspace ini)** | **Rp 0 – Rp 1.500.000** | Hanya biaya langganan AI tools + domain (`.com`/`.id` ~Rp 200rb/tahun) |
| **Hire 1 Freelance Fullstack Senior (4–6 minggu)** | **Rp 15.000.000 – Rp 30.000.000** | Sudah dengan dokumen spec lengkap ini sehingga scope tidak melar |
| **Software House / Tim 3–4 Orang (6–8 minggu)** | **Rp 45.000.000 – Rp 85.000.000** | Termasuk Figma UI/UX, QA dedikasi, & garansi bug 1–3 bulan |

### B. Estimasi Biaya Operasional Bulanan (Infrastruktur Cloud)

#### Mode Hemat / Pilot (6 Gerai — ~700 transaksi/hari)
| Komponen | Opsi Hemat (Pilot) | Opsi Produksi Stabil (Disarankan Setelah Rollout) |
| :--- | :--- | :--- |
| **Domain Custom** | ~Rp 20.000 / bln (Rp 240rb/thn) | ~Rp 20.000 / bln |
| **Web Hosting (Next.js)** | Rp 0 (Oracle Cloud Always Free, pilot) | ~Rp 100.000 – Rp 150.000 / bln (VPS 2 vCPU / 4 GB, app + Postgres + Redis) |
| **PostgreSQL + Backup Harian** | Rp 0 (Neon Free + pg_dump ke R2) | Rp 0 tambahan kalau Postgres di VPS (backup ke R2 tetap gratis sampai 10 GB) |
| **Private Storage Foto Nota (R2)** | Rp 0 (Free 10 GB) | Rp 0 – Rp 15.000 / bln |
| **AI Insights (Gemini Flash, cached 30 mnt)** | Rp 0 – Rp 15.000 / bln | ~Rp 15.000 – Rp 30.000 / bln |
| **Uptime Monitoring + Error Tracking** | Rp 0 (BetterStack / Sentry Free) | Rp 0 |
| **TOTAL BULANAN** | **~Rp 20.000 – Rp 135.000 / bulan** | **~Rp 485.000 – Rp 795.000 / bulan** |

> **Perspektif Bisnis (ROI)**: Biaya operasional produksi ~Rp 600.000/bulan dibagi 6 gerai hanya **~Rp 100.000 per gerai per bulan** (~Rp 3.300/hari — setara **1 transaksi tarik tunai per hari**!). Menyelamatkan 1 kesalahan catat atau kebocoran saja sudah menutup biaya server setahun penuh.
