# User Flow & Peta Layar — LinkKas (v2.0: Fokus Transaksi & Keuntungan)

Alur pengguna dibuat **sangat simpel** (tanpa ribet modal awal & saldo belasan bank) agar 6 gerai bisa langsung pakai di hari pertama dan Owner langsung melihat keuntungan bersih yang mudah dibaca.

---

## 1. Flow 1 — Single-Entry Login (1 Pintu Masuk Berdasarkan ID)

```mermaid
flowchart TD
    A["Buka Aplikasi LinkKas"] --> B["Halaman Login (1 Pintu Masuk)"]
    B --> C["Input ID User dan PIN / Password"]
    C --> D{"Cek ID & Role"}
    D -- "ID / PIN Salah" --> E["Tampilkan Error Login"]
    E --> B
    D -- "Role: OWNER (contoh: OWN-01)" --> F["Masuk ke Owner Portal"]
    F --> F1["Dashboard 6 Gerai + AI Insights + Badge Approval Batal"]
    D -- "Role: PEGAWAI (contoh: PEG-G1-01)" --> G["Langsung Masuk ke Kasir Portal (Gerai Tugas)"]
    G --> G1["Siap Catat Transaksi & Lihat Riwayat Hari Ini"]
```

---

## 2. Flow 2 — Pencatatan Transaksi Pegawai (Cepat, Auto Keuntungan & Multi-Bayar)

```mermaid
flowchart TD
    A["Kasir Portal -> Klik Transaksi Baru"] --> B["Pilih Produk (Tarik / Setor / Transfer / PPOB / Voucher / dll)"]
    B --> C["Pilih Channel (EDC Fisik / BRILink Mobile / Lainnya)"]
    C --> D["Input Nominal Transaksi (contoh: Rp 1.000.000)"]
    D --> E["Otomatis Hitung Keuntungan (contoh: Rp 10.000) & Total (Rp 1.010.000)"]
    E --> F["Pilih Metode Bayar Pelanggan (Cash / Transfer / QRIS / Debit)"]
    F --> G["Klik Simpan Transaksi"]
    G --> H["Status: AKTIF (POSTED)"]
    H --> I["Otomatis Masuk ke Total Transaksi, Total Cash/Bayar, & Keuntungan Hari Ini"]
```

---

## 3. Flow 3 — Pembatalan Transaksi dengan Approval Owner (*Hold Cash* + Arsip Permanen)

Pegawai **tidak bisa menghapus transaksi sendiri**. Begitu diajukan batal, uang & keuntungannya langsung ditahan (*hold*) sehingga tidak dihitung dulu ke Total Cash & Keuntungan aktif hingga Owner memutuskan.

```mermaid
flowchart TD
    A["Pegawai Buka Riwayat Transaksi"] --> B["Pilih Transaksi -> Klik Ajukan Batal"]
    B --> C["Wajib Isi Alasan Pembatalan"]
    C --> D["Status: MENUNGGU APPROVAL OWNER (PENDING_VOID)"]
    D --> E["Duit & Keuntungan Langsung DI-HOLD (Tidak Masuk Total Cash & Profit Aktif)"]
    E --> F["Masuk Antrean Approval di Dashboard Owner"]
    F --> G{"Keputusan Owner"}
    G -- "APPROVE (Setujui Batal)" --> H["Status Permanen: DIBATALKAN (VOIDED)"]
    H --> I["Pindah ke Menu Transaksi Dibatalkan (Anti-Hapus, Terus Bisa Di-Track Owner)"]
    G -- "REJECT (Tolak Batal)" --> J["Status Kembali: AKTIF (POSTED)"]
    J --> K["Duit & Keuntungan Otomatis Masuk Lagi ke Total Cash & Profit"]
```

### Siklus Status Transaksi

```mermaid
stateDiagram-v2
    [*] --> POSTED: Pegawai Simpan Transaksi
    POSTED --> PENDING_VOID: Pegawai Ajukan Batal (+ Alasan)
    note right of PENDING_VOID
        Duit & Profit DI-HOLD
        (tidak masuk Total Cash aktif)
    end note
    PENDING_VOID --> VOIDED: Owner Approve
    PENDING_VOID --> POSTED: Owner Reject (Masuk kas lagi)
    VOIDED --> [*]: Arsip Permanen (Anti-Hapus)
```

---

## 4. Flow 4 — Dashboard Owner, Filter, AI Insights & Laporan Keuntungan

```mermaid
flowchart TD
    A["Owner Portal (Dashboard Keseluruhan 6 Gerai)"] --> B["Lihat 4 Angka Utama: Keuntungan Bersih, Keuntungan Kotor, Total Cash/Omzet, Pengeluaran"]
    A --> C["Panel AI Business Insights"]
    C --> C1["Gerai Lagi Ramai vs Sepi Hari Ini"]
    C --> C2["Hari Paling Ramai vs Hari Sepi & Jam Puncak"]
    C --> C3["Produk Paling Cuan & Alert Anomali (Lonjakan Batal / Omzet Turun)"]
    A --> D{"Pilih Aksi Owner"}
    D -- "Cek Masing-Masing Gerai & Filter" --> E["Filter: Gerai 1-6 / Produk / Channel / Metode Bayar / Pegawai / Tanggal"]
    E --> E1["Lihat Detail Keuntungan per Gerai & Export Excel/CSV"]
    D -- "Approval & Transaksi Dibatalkan" --> F["Approve atau Reject Ajuan Batal + Audit Riwayat Permanen Dibatalkan"]
    D -- "Catat Pengeluaran Tetap" --> G["Input Gaji / Sewa / Listrik per Gerai -> Keuntungan Bersih Terupdate"]
    D -- "Pengaturan" --> H["Kelola 6 Gerai, ID Pegawai, Produk, & Tarif Keuntungan Otomatis"]
```

---

## 5. Peta Layar (Ringkas & Bersih)

| Portal | Halaman / Menu | Fungsi Utama |
| :--- | :--- | :--- |
| **Umum** | `Login (1 Pintu)` | Input ID User + PIN/Password → auto-redirect Owner atau Pegawai. |
| **Pegawai** | `Catat Transaksi` | Pilih produk (Tarik/Setor/Transfer/PPOB/dll), channel, nominal, auto keuntungan & total, metode bayar. |
| **Pegawai** | `Riwayat Hari Ini` | Daftar transaksi gerainya hari ini + tombol **Ajukan Batal** (+ alasan) & status approval. |
| **Pegawai** | `Pengeluaran Kios` | Catat pengeluaran kecil operasional kios (kertas struk, listrik, air, dll). |
| **Owner** | `Dashboard Keseluruhan` | 4 kartu angka bersih, ranking 6 gerai, grafik tren, dan **Panel AI Business Insights**. |
| **Owner** | `Detail Per Gerai & Filter` | Drill-down Gerai 1–6 + filter produk, channel, metode bayar, pegawai, status, & tanggal + Export Excel/CSV. |
| **Owner** | `Approval & Dibatalkan` | Antrean `PENDING_VOID` (Approve/Reject) + arsip permanen **Transaksi Dibatalkan** (anti-hapus). |
| **Owner** | `Pengeluaran & Profit` | Rekap Keuntungan Kotor vs Pengeluaran (kios & pusat) = **Keuntungan Bersih** per gerai & gabungan. |
| **Owner** | `Pengaturan` | Kelola 6 gerai, ID pegawai, katalog produk, dan tabel tarif keuntungan otomatis. |
