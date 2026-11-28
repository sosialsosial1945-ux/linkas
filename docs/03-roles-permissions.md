# Bagian 3 — Role & Permission

> **Single Source of Truth** untuk otorisasi. Semua validasi permission **wajib ditegakkan di backend/server** pada setiap API endpoint (`API-xx`), bukan hanya menyembunyikan tombol di UI.

---

## 3.1 Daftar Role

| Role | Kode Sistem | Siapa Orangnya | Jumlah Perkiraan | Cara Mendapat Role | Bisa Dirangkap? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Owner** | `OWNER` | Pemilik 6 gerai BRILink (`@Jemmi`) | 1–2 orang | Disediakan saat seed awal / dibuat oleh Owner utama | Tidak perlu (sudah punya akses tertinggi) |
| **Pegawai / Kasir** | `STAFF` | Penjaga konter di masing-masing gerai | 6–12 orang | Dibuat oleh Owner di menu Pengaturan (`SCR-10`) dan diikat ke gerai tugas | Tidak dalam 1 akun; satu pegawai hanya aktif di 1 gerai pada 1 waktu |
| **Supervisor** *(Opsional v2)* | `SUPERVISOR` | Pengawas area beberapa gerai | 0 di v1 (1–2 di v2) | Dibuat oleh Owner (diaktifkan di v2 jika gerai berkembang) | Tidak |

---

## 3.2 Matriks Permission

Legenda: **C** = Buat (*Create*), **R** = Lihat (*Read*), **U** = Ubah (*Update*), **D** = Hapus Permanen (*Hard Delete*), **A** = Setujui/Tolak (*Approve/Reject*), **E** = Ekspor (*Export*), **—** = Tidak punya akses.

| Entitas / Aksi | `OWNER` | `STAFF` (Pegawai) | Catatan / Batasan |
| :--- | :---: | :---: | :--- |
| **Transaksi (`transactions`)** | C, R (semua gerai), E | C (gerai sendiri), R (gerai sendiri, hari ini + 7 hari terakhir) | **D = DILARANG untuk semua role** (`BR-07`). U tidak diizinkan untuk nominal; gunakan alur batal. |
| **Ajukan Batal (`void_requests`)** | C (langsung `VOIDED` + alasan), R (semua gerai), **A (Approve/Reject)** | C (ajukan `PENDING_VOID` gerai sendiri + alasan), R (gerai sendiri) | Pegawai **tidak boleh A** (`BR-10`). **D = DILARANG untuk semua role**. |
| **Arsip Transaksi Dibatalkan** | R (semua gerai), E | R (gerai sendiri saja) | Read-only permanen (*immutable*). |
| **Pengeluaran (`expenses`)** | C (gerai tertentu / Pusat), R (semua), Void (`ACTIVE → VOIDED`), E | C (gerai sendiri), R (gerai sendiri) | Pegawai tidak bisa melihat pengeluaran Pusat (seperti gaji/sewa seluruh gerai). |
| **Dashboard Gabungan & Laba Bersih** | R (semua 6 gerai + per gerai), E | **—** | Pegawai hanya melihat ringkasan harian sederhana gerainya sendiri (jumlah transaksi & cash/total hari ini). |
| **AI Business Insights** | R (semua gerai + per gerai) | **—** | Khusus Owner untuk analisis bisnis. |
| **Master Gerai (`outlets`)** | C, R, U (nonaktifkan) | R (gerai sendiri saja) | Gerai yang sudah punya transaksi hanya bisa dinonaktifkan, tidak di-hard-delete. |
| **Master Produk & Tarif (`products`, `profit_rules`)** | C, R, U (nonaktifkan) | R (produk & tarif aktif saja) | Perubahan tarif dicatat di `audit_logs` (`BR-01`). |
| **Kelola Akun User (`users`)** | C, R, U (reset PIN, nonaktifkan) | R (profil sendiri saja) | Menonaktifkan user langsung memutus sesi (`BR-16`). |
| **Audit Log (`audit_logs`)** | R (semua), E | **—** | Append-only, tidak bisa diubah atau dihapus oleh siapapun. |

---

## 3.3 Aturan Kontrol Tambahan (Hal yang Sering Terlewat)

1. **Scope Data (Isolasi Gerai)**:
   - Setiap query dari token ber-role `STAFF` **wajib** menyuntikkan filter `WHERE outlet_id = session.outlet_id` di lapisan backend/database — parameter `outlet_id` yang dikirim dari client diabaikan untuk `STAFF` agar tidak bisa dimanipulasi lewat URL/API (*IDOR prevention*).
2. **Pemisahan Tugas (*Segregation of Duties*)**:
   - Pegawai yang mencatat transaksi **tidak pernah bisa menyetujui pembatalannya sendiri**. Persetujuan hanya dilakukan oleh `OWNER`.
3. **Aksi Sensitif dengan Konfirmasi Ganda (Modal Konfirmasi)**:
   - `Approve/Reject` pembatalan transaksi: menampilkan detail lengkap (nominal, keuntungan, nama pegawai, alasan) + tombol konfirmasi eksplisit.
   - Mengubah tabel tarif keuntungan (`profit_rules`) atau menonaktifkan akun pegawai: dialog konfirmasi + pencatatan otomatis nilai lama & baru di `audit_logs`.
4. **Akun yang Dinonaktifkan (*Offboarding*)**:
   - Data historis transaksi, pengeluaran, dan audit log **tetap utuh**.
   - Sesi login (refresh token & session ID) langsung di-revoke di server/database sehingga pegawai yang sudah keluar langsung ter-logout otomatis (`BR-16`).
5. **Delegasi Saat Owner Berhalangan**:
   - Untuk v1, Owner bisa menambahkan 1 akun `OWNER` cadangan (misal pasangan/partner terpercaya) dengan ID terpisah (misal `OWN-02`) sehingga setiap approval tetap terlacak jelas siapa yang menyetujui (`reviewed_by`).
   - Delegasi ke role `SUPERVISOR` per area disiapkan untuk v2.
