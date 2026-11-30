# Bagian 6 — API Contract, Error Catalog & Integrasi

> **Kontrak resmi** antara Frontend dan Backend. Semua endpoint berada di bawah prefix `/api/v1/` menggunakan JSON (`camelCase`), tanggal ISO 8601 UTC (`2026-11-28T07:35:00.000Z`), dan nominal uang **integer Rupiah**.

---

## 6.1 Konvensi API

1. **Gaya & Versioning**: REST JSON di `/api/v1/*`.
2. **Format Response Standar**:
   - **Sukses**: `{ "data": { ... }, "meta": { "page": 1, "pageSize": 25, "total": 120 } }`
   - **Error**: `{ "error": { "code": "INVALID_STATE_TRANSITION", "message": "...", "copyId": "CP-009" } }`
3. **Autentikasi**: HTTP-only cookie `linkkas_session` (diterbitkan oleh `API-01`), dicek pada setiap request terhadap tabel `user_sessions` (`expires_at > now()` dan `revoked_at IS NULL` dan `users.is_active = true`).
4. **Pagination, Sorting, Filter**: Query params `?page=1&pageSize=25&sortBy=createdAt&sortDir=desc&outletId=...&productId=...&status=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`. Maksimum `pageSize = 100`.
5. **Idempotency**: Header wajib `Idempotency-Key: <uuid-v4>` untuk `API-04` (Buat Transaksi) dan `API-09` (Buat Pengeluaran) agar double-click tidak pernah membuat data ganda (`BR-13`).
6. **Rate Limit**:
   - `API-01` (Login): maks **10 request / 15 menit / IP** + lockout akun 5× gagal (`BR-15`).
   - Endpoint tulis (`POST`/`PATCH`): maks **60 request / menit / user**.
   - `API-12` (AI Insights) & `API-16` (Ekspor): maks **10 request / menit / Owner**.

---

## 6.2 Spesifikasi per Endpoint (`API-01` s.d. `API-16`)

### Autentikasi & Sesi
```yaml
API-01  POST /api/v1/auth/login
Role: Public
Request:  { userCode: string, secret: string }
Response 200: { user: { id, userCode, name, role, outletId, outletName }, redirectTo: "/owner/dashboard" | "/kasir" }
Error:    401 INVALID_CREDENTIALS (CP-001), 403 ACCOUNT_INACTIVE (CP-002), 423 ACCOUNT_LOCKED (CP-003)
Side effect: Buat user_sessions, set HttpOnly cookie, reset failed_login_count (atau increment jika gagal); untuk STAFF cabut semua sesi aktif lain + audit_logs SESSION_REPLACED (BR-19)
Rujukan:  US-001, BR-15, BR-19, SCR-01
```

```yaml
API-02  POST /api/v1/auth/logout
Role: OWNER, STAFF
Request:  {}
Response 200: { ok: true }
Side effect: Set user_sessions.revoked_at = now(), hapus cookie
```

```yaml
API-03  GET /api/v1/auth/me
Role: OWNER, STAFF
Response 200: { user: { id, userCode, name, role, outletId, outletName } }
Error:    401 UNAUTHORIZED, 401 SESSION_REPLACED (CP-023 — sesi dicabut karena akun STAFF masuk di perangkat lain, BR-19)
```

### Transaksi & Pembatalan
```yaml
API-04  POST /api/v1/transactions
Role: STAFF (gerai sendiri otomatis), OWNER (wajib pilih outletId)
Headers:  Idempotency-Key: uuid
Request:  { outletId?: uuid, productId: uuid, channel: "EDC_FISIK"|"BRILINK_MOBILE"|"LAINNYA", paymentMethod: "CASH"|"TRANSFER"|"QRIS"|"DEBIT_EDC", principalAmount: int, profitAmount?: int, costAmount?: int, referenceNo?: string, note?: string }
Response 201: { id, txNumber, principalAmount, profitAmount, costAmount, totalAmount, netProfit, isProfitOverridden, status: "POSTED", businessDate, createdAt }
Error:    400 VALIDATION_ERROR (CP-006), 403 FORBIDDEN, 404 PRODUCT_NOT_FOUND
Side effect: Hitung tarif default (BR-01) bila profitAmount kosong, simpan transactions, tulis audit_logs bila override
Rujukan:  US-002, BR-01..04, BR-13, SCR-03
```

```yaml
API-05  GET /api/v1/transactions
Role: STAFF (dipaksa outlet_id sendiri), OWNER (semua/filter gerai)
Query:    outletId, productId, channel, paymentMethod, userId, status, startDate, endDate, search, page, pageSize
Response 200: { data: [TransactionSummary], summary: { count, totalPrincipal, totalProfit, totalAmount, totalCash, pendingVoidCount, pendingVoidAmount }, meta: {...} }
Error:    400 INVALID_DATE_RANGE (CP-013)
Rujukan:  US-007, BR-05, SCR-04, SCR-07
```

```yaml
API-06  POST /api/v1/transactions/:id/request-void
Role: STAFF (gerai sendiri), OWNER (langsung VOIDED bila diinginkan)
Request:  { reason: string }
Response 200: { transactionId, status: "PENDING_VOID" | "VOIDED", voidRequestId }
Error:    400 INVALID_REASON (CP-008), 403 FORBIDDEN, 404 NOT_FOUND, 409 INVALID_STATE_TRANSITION (CP-009)
Side effect: Ubah status ke PENDING_VOID (duit langsung di-hold per BR-08), buat void_requests, tulis audit_logs
Rujukan:  US-004, BR-07, BR-08, SCR-04
```

```yaml
API-07  POST /api/v1/void-requests/:id/decision
Role: OWNER ONLY
Request:  { decision: "APPROVE" | "REJECT", ownerNote?: string }
Response 200: { voidRequestId, transactionId, newTransactionStatus: "VOIDED" | "POSTED", reviewedAt }
Error:    403 FORBIDDEN, 404 NOT_FOUND, 409 ALREADY_DECIDED | IMMUTABLE_STATUS (CP-019)
Side effect: Transaksi DB atomik update void_requests & transactions.status, tulis audit_logs
Rujukan:  US-005, BR-08, BR-09, BR-10, SCR-08
```

```yaml
API-08  GET /api/v1/void-requests
Role: OWNER (semua gerai), STAFF (gerai sendiri, read-only)
Query:    status ("PENDING"|"APPROVED"|"REJECTED"), outletId, startDate, endDate, page, pageSize
Response 200: { data: [VoidRequestWithTxDetail], counts: { pendingCount, voidedCount }, meta: {...} }
Rujukan:  US-005, SCR-08
```

### Pengeluaran Operasional
```yaml
API-09  POST /api/v1/expenses  &  GET /api/v1/expenses  &  POST /api/v1/expenses/:id/void
Role: POST/GET: STAFF (gerai sendiri), OWNER (gerai tertentu atau null=PUSAT); VOID: OWNER ONLY
Headers:  Idempotency-Key: uuid (untuk POST)
Request POST: { outletId?: uuid | null, category: string, amount: int, note: string, receiptKey?: string, businessDate?: YYYY-MM-DD }
Response 201: { id, outletId, category, amount, status: "ACTIVE", businessDate }
Error:    400 VALIDATION_ERROR (CP-006), 403 FORBIDDEN
Rujukan:  US-006, BR-11, SCR-05, SCR-09
```

### Dashboard, Laporan, AI Insights & Ekspor
```yaml
API-10  GET /api/v1/reports/dashboard
Role: OWNER ONLY
Query:    startDate, endDate, outletId (opsional, default semua 6 gerai)
Response 200: {
  kpi: { netBusinessProfit, grossProfit, totalTurnover, totalCash, totalNonCash, totalExpense, activeTxCount, pendingVoidCount, pendingVoidAmount, voidedCount },
  byOutlet: [{ outletId, code, name, txCount, totalCash, totalNonCash, grossProfit, expense, netProfit, pendingVoidCount, voidedCount }],
  byPaymentMethod: [{ method, count, totalAmount }],
  byProduct: [{ productId, name, category, count, totalAmount, grossProfit }],
  dailyTrend: [{ date, txCount, grossProfit, expense, netProfit }]
}
Rujukan:  US-007, BR-05, BR-06, SCR-06
```

```yaml
API-11  GET /api/v1/kasir/today-summary
Role: STAFF (gerai sendiri)
Response 200: { outletName, businessDate, txCount, totalCash, totalNonCash, totalProfitToday, pendingVoidCount, pendingVoidAmount, lastPostedTxTemplate: { productId, channel, paymentMethod } | null }
Rujukan:  US-002, US-003, SCR-02
```

```yaml
API-12  GET /api/v1/ai/insights
Role: OWNER ONLY
Query:    outletId (opsional, default ALL), refresh (boolean, opsional)
Response 200: {
  generatedAt, source: "AI_ENHANCED" | "DETERMINISTIC_FALLBACK", hasWeeklyPattern: boolean,
  crowdStatusToday: [{ outletId, outletName, todayTx, avgSameDayTx, deltaPct, label: "RAMAI"|"NORMAL"|"SEPI" }],
  dayOfWeekPattern: { busiestDay, quietestDay, peakHourWib, breakdown: [...] },
  topProfitProducts: [{ productName, outletName, profitSharePct, grossProfit }],
  anomalies: [{ severity: "HIGH"|"MEDIUM", outletName, message }],
  summaryBullets: [string]
}
Rujukan:  US-008, BR-14, SCR-06
```

### Master Data & Ekspor
```yaml
API-13  GET / POST / PATCH /api/v1/outlets
Role: GET: OWNER (semua), STAFF (gerai sendiri); POST/PATCH: OWNER ONLY
Rujukan: US-009, SCR-10
```

```yaml
API-14  GET / POST / PATCH /api/v1/users  (+ POST /api/v1/users/:id/deactivate)
Role: OWNER ONLY
Side effect deactivate: Set is_active = false + revoke semua user_sessions aktif (BR-16) + audit_logs
Rujukan: US-009, BR-16, SCR-10
```

```yaml
API-15  GET / POST / PATCH /api/v1/products  &  /api/v1/profit-rules  (+ GET /api/v1/profit-rules/quote?productId=&amount=&outletId=)
Role: GET & quote: OWNER, STAFF; POST/PATCH: OWNER ONLY
Side effect: Validasi anti-overlap range nominal + catat perubahan tarif di audit_logs (BR-01)
Rujukan: US-002, US-009, BR-01, BR-12, SCR-10
```

```yaml
API-16  GET /api/v1/exports/report?type=transactions|voided|pnl&format=xlsx|csv&startDate=...&endDate=...&outletId=...
Role: OWNER ONLY
Response 200: File binary (.xlsx / .csv) dengan header Content-Disposition attachment
Error:    400 DATE_RANGE_EXCEEDED (> 90 hari) | EMPTY_EXPORT (CP-018)
Rujukan:  US-010, SCR-07, SCR-08, SCR-09
```

---

## 6.3 Error Catalog

| Kode Error | HTTP | Penyebab | Copy User (`4.7`) | Tindakan Sistem | Di-Log? |
| :--- | :---: | :--- | :---: | :--- | :---: |
| `INVALID_CREDENTIALS` | 401 | ID atau PIN/Password salah | `CP-001` | Increment `failed_login_count`, tolak | Ya (tanpa secret) |
| `ACCOUNT_INACTIVE` | 403 | Akun sudah dinonaktifkan | `CP-002` | Tolak & pastikan sesi tercabut | Ya |
| `ACCOUNT_LOCKED` | 423 | Gagal login 5× dalam 15 menit | `CP-003` | Tolak hingga `locked_until` lewat | Ya + Audit |
| `SESSION_REPLACED` | 401 | Sesi `STAFF` dicabut karena akun masuk di perangkat lain (`BR-19`) | `CP-023` | Tolak; UI arahkan ke halaman masuk dengan penjelasan | Ya + Audit (`SESSION_REPLACED`) |
| `FORBIDDEN` | 403 | Role/gerai tidak berhak mengakses resource | — | Tolak & redirect di UI | Ya (security log) |
| `VALIDATION_ERROR` | 400 | Field wajib kosong / nominal invalid | `CP-006` | Tolak dengan detail field | Tidak |
| `INVALID_REASON` | 400 | Alasan batal < 5 karakter | `CP-008` | Tolak | Tidak |
| `INVALID_DATE_RANGE` | 400 | `startDate > endDate` | `CP-013` | Tolak | Tidak |
| `INVALID_STATE_TRANSITION` | 409 | Ajukan batal pada status bukan `POSTED` | `CP-009` | Tolak | Ya |
| `IMMUTABLE_STATUS` | 409 | Mencoba ubah/hapus transaksi `VOIDED` | `CP-019` | Tolak keras | Ya + Audit |
| `DUPLICATE_USER_CODE` | 409 | ID User sudah terdaftar | `CP-017` | Tolak | Tidak |
| `EMPTY_EXPORT` | 400 | Filter menghasilkan 0 baris untuk ekspor | `CP-018` | Tolak | Tidak |
| `AI_PROVIDER_TIMEOUT` | 200* | LLM gagal/timeout > 5 detik | — | **Degrade mulus**: return `source: "DETERMINISTIC_FALLBACK"` | Ya (warning) |
| `INTERNAL_ERROR` | 500 | Error tak terduga server/DB | `CP-020` | Tangkap global, jangan bocorkan stack trace | Ya + Alert |

---

## 6.4 Integrasi Pihak Ketiga

### 1. Google Gemini API (`gemini-2.5-flash`) — Narasi AI Business Insights
- **Fungsi**: Mengubah JSON statistik agregat (tanpa PII/nama pelanggan) menjadi 3–5 poin ringkasan & saran operasional berbahasa Indonesia.
- **Timeout & Fallback**: Timeout keras `5 detik`, retry 1×, jika gagal langsung memakai template deterministik dari hasil SQL (`BR-14`).
- **Biaya & Kontrol**: Di-cache 30 menit di `ai_insights_cache` (~16–30 panggilan/hari → biaya nyaris Rp 0).
- **Rencana jika layanan mati**: Aplikasi tetap beroperasi 100% normal menggunakan kartu statistik deterministik.

### 2. Private Object Storage (Cloudflare R2 / Supabase Storage) — Foto Nota Pengeluaran
- **Fungsi**: Menyimpan foto nota terkompresi (≤ 500 KB) lewat *pre-signed upload/view URL*.
- **Rencana jika mati**: Upload nota bersifat opsional sehingga pegawai tetap bisa mencatat pengeluaran tanpa terblokir.

### 3. Integrasi v2 *(Belum Aktif di v1)*
- **WhatsApp Business Notification** (notifikasi approval batal & rekap harian Owner).
- **Impor Mutasi BRI (PDF/CSV)** atau **BRIAPI Resmi** (jika sudah berbadan usaha PT/CV).

## Progres & Strategi (AI) — ditambahkan 30 Nov 2026

Endpoint, fakta, prompt, dan cache Owner dan Kasir **terpisah** (tidak ada satu endpoint dengan parameter role).

| Endpoint | Akses | Keterangan |
|---|---|---|
| `GET /api/v1/owner/outlets/{id}/insight?period=hari\|minggu\|bulan` | OWNER ONLY (STAFF → 403) | Fakta per gerai × periode (s.d. hari bisnis lengkap terakhir), cache `owner_outlet_insights` |
| `POST /api/v1/owner/outlets/{id}/insight/feedback` | OWNER ONLY | Body `{ period, block: PROGRES\|STRATEGI, vote: UP\|DOWN }`, disimpan di `insight_feedback` |
| `GET /api/v1/kasir/insight[?outletId=]` | STAFF: hanya gerai sesi (outletId lain → 403); OWNER: wajib `outletId` | Fakta jumlah transaksi gerai sendiri saja (tanpa profit kecuali `SHOW_PROFIT_TO_KASIR=true`), cache `kasir_outlet_insights` |

- Angka dari SQL; AI (Gemini, timeout 5 detik) hanya merangkum. Keluaran divalidasi `domain::insight_guard` (angka harus ada di fakta yang dirujuk, setiap poin wajib `factIds`, kategori strategi dari daftar izin dan didukung pola, frasa & nama terlarang). Ditolak → regenerate 1x → fallback ke fakta mentah (`source: FACTS_ONLY`).
- Data minimum: gerai aktif ≥ 7 hari dan ≥ 20 transaksi (Owner: pada periode; Kasir: 7 hari terakhir), selain itu `status: INSUFFICIENT` tanpa memanggil AI.
- Dibuat 1x per hari oleh job 05.45 WIB; membuka halaman memakai cache hari itu. Setiap panggilan dicatat di `insight_call_logs` (role, gerai, periode, token, durasi, hasil validasi).
- Build debug saja: `INSIGHT_TODAY=YYYY-MM-DD` dan `INSIGHT_FAKE_AI_JSON` untuk menguji skenario & penolakan.
