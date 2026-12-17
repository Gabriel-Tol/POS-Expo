# PRD — Aplikasi Kasir Sederhana (Mobile)

- **Status**: Draft v2 — lokal penuh
- **Tech stack**: Expo SDK 58 (React Native, Expo Router, NativeWind) · SQLite lokal (`expo-sqlite`)
- **Platform target**: Mobile (Expo Go), berjalan tanpa internet dan tanpa backend

---

## 1. Executive Summary

**Problem Statement**
Toko kecil mencatat penjualan harian secara manual (buku/Excel), sehingga total omzet mudah salah, stok tidak diketahui, dan perlu waktu lama untuk melihat penjualan hari ini. Aplikasi yang bergantung pada akun atau koneksi internet juga tidak sesuai untuk toko yang ingin beroperasi sepenuhnya offline.

**Proposed Solution**
Aplikasi kasir mobile yang seluruh datanya disimpan di perangkat. Pengguna memasukkan nama toko saat pertama kali membuka aplikasi, lalu memilih produk, memasukkan barang ke keranjang, menerima pembayaran tunai, dan melihat kembalian. Stok serta laporan diperbarui dari transaksi lokal. Tidak ada email, password, akun daring, API, server, atau sinkronisasi.

**Success Criteria**

| #   | KPI                                           | Target                                                                            |
| --- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Satu transaksi dari layar awal sampai selesai | ≤ 20 detik / ≤ 4 ketukan                                                          |
| 2   | Penyimpanan transaksi lokal                   | < 100 ms; data tetap ada setelah aplikasi ditutup atau perangkat dinyalakan ulang |
| 3   | Proses penyiapan toko                         | Pengguna dapat masuk dengan mengisi nama toko saja; tidak membutuhkan internet    |
| 4   | Akurasi laporan harian                        | 100% (omzet sama dengan jumlah transaksi lokal pada tanggal tersebut)             |
| 5   | Operasional tanpa koneksi internet            | Semua fitur MVP berfungsi tanpa internet dan tidak mengirim data ke server        |

---

## 2. User Experience & Functionality

### User Personas

- **Kasir (persona utama)** — staf toko yang melayani pembeli, butuh layar cepat dan sedikit ketukan, tidak boleh bingung saat antre.
- **Pemilik toko** — ingin melihat omzet harian dan sisa stok tanpa membuka buku.
- _(MVP hanya 1 pengguna/perangkat dan tidak memiliki role atau akun daring. Multi-kasir = non-goal.)_

### User Stories

**US-0 — Masuk dengan nama toko**

> Sebagai pemilik toko, saya ingin memasukkan nama toko tanpa email atau password agar dapat langsung menggunakan aplikasi secara offline.

Acceptance Criteria:

- [ ] Pada penggunaan pertama, layar masuk meminta nama toko saja; nama wajib diisi dan divalidasi.
- [ ] Nama toko disimpan di perangkat dan tetap tersedia setelah aplikasi ditutup atau perangkat dinyalakan ulang.
- [ ] Setelah penyiapan pertama, aplikasi membuka layar kasir tanpa meminta kredensial lagi.
- [ ] Nama toko dapat dilihat dan diubah dari pengaturan lokal.
- [ ] Nama toko hanya label lokal, bukan autentikasi atau perlindungan akses. MVP tidak menyediakan akun, sesi, atau pemulihan akun.

**US-1 — Kelola produk**

> Sebagai pemilik toko, saya ingin menambah, mengubah, dan menghapus produk (nama, harga, stok) agar tidak perlu menulis daftar harga manual.

Acceptance Criteria:

- [ ] Tambah produk wajib punya nama dan harga (harga > 0); stok opsional (kosong berarti tidak dilacak).
- [ ] Edit dan hapus produk tersedia; menghapus produk yang pernah terjual tidak menghapus riwayat transaksi.
- [ ] Input divalidasi; pesan error muncul di layar.
- [ ] Produk tampil urut nama, dengan pencarian cepat yang memfilter data lokal.
- [ ] Data produk dibaca dan ditulis ke SQLite di perangkat.

**US-2 — Buat transaksi (inti kasir)**

> Sebagai kasir, saya ingin memilih produk ke keranjang, mengatur jumlah, dan melihat total otomatis agar pembayaran cepat dan total tidak salah hitung.

Acceptance Criteria:

- [ ] Ketuk produk → masuk keranjang; ketuk lagi → jumlah +1; bisa atur jumlah (−/+) dan hapus baris.
- [ ] Total = Σ (harga × jumlah), dihitung real-time, format rupiah benar (contoh: Rp12.500).
- [ ] Tombol **Bayar** → input uang diterima → kembalian dihitung otomatis; uang < total ditolak.
- [ ] Simpan transaksi lokal dengan nomor struk unik, daftar item, total, uang dibayar, kembalian, dan timestamp.
- [ ] Transaksi dan perubahan stok disimpan secara atomik di SQLite; sukses ditampilkan hanya setelah penyimpanan selesai.
- [ ] Seluruh alur berfungsi tanpa internet.

**US-3 — Stok otomatis**

> Sebagai pemilik, saya ingin stok berkurang saat barang terjual agar tahu kapan barang habis.

Acceptance Criteria:

- [ ] Stok berkurang sesuai jumlah terjual saat transaksi disimpan.
- [ ] Stok ≤ 0 ditandai "Habis" dan produk tidak bisa ditambahkan ke keranjang.
- [ ] Stok bisa diedit manual (restock) di layar produk.
- [ ] Produk tanpa batas stok (tidak dilacak) tidak pernah ditandai habis.

**US-4 — Laporan harian**

> Sebagai pemilik, saya ingin melihat omzet hari ini agar tahu penjualan tanpa menghitung manual.

Acceptance Criteria:

- [ ] Layar laporan menampilkan total omzet hari ini, jumlah transaksi, dan produk terlaris hari itu.
- [ ] Bisa memilih tanggal lain untuk melihat riwayat per hari.
- [ ] Daftar transaksi hari itu bisa dibuka sampai detail item (struk digital).
- [ ] Semua angka dihitung dari transaksi yang tersimpan lokal, tanpa duplikat.
- [ ] Laporan tetap dapat dibuka tanpa internet.

### Non-Goals (versi ini TIDAK dibangun)

- Akun daring, autentikasi email/password, multi-kasir, dan role/permission.
- Backend, API, database server, sinkronisasi, atau pengiriman data melalui jaringan.
- Pemindahan atau sinkronisasi data antarperangkat.
- Backup/restore cloud atau ekspor PDF/Excel; risiko kehilangan perangkat dan pemulihan data dicatat di bagian risiko.
- Pembayaran non-tunai (QRIS, kartu, e-wallet).
- Cetak struk via Bluetooth/printer fisik.
- Diskon, pajak PPN, retur/refund, atau pembelian ke supplier (stok masuk manual saja).
- Multi-toko / multi-gudang.
- Pembukuan akuntansi.

---

## 3. AI System Requirements

**Tidak ada komponen AI di MVP.** Jika nanti ditambahkan—misalnya klasifikasi kategori produk otomatis—akan didokumentasikan terpisah.

---

## 4. Technical Specifications

### Architecture Overview

```
┌──────────────────── Mobile (Expo SDK 58) ────────────────────┐
│  Expo Router screens                                         │
│    ├─ Penyiapan lokal: masukkan nama toko                    │
│    ├─ Kasir (produk + keranjang + bayar)                      │
│    ├─ Produk (CRUD + stok)                                    │
│    └─ Laporan (harian + detail transaksi)                     │
│  SQLite lokal (expo-sqlite): profil toko, produk, transaksi, │
│      item transaksi, dan draft keranjang                      │
│  Tidak ada API client, auth daring, atau proses sinkronisasi │
└──────────────────────────────────────────────────────────────┘
```

**Prinsip lokal penuh (keputusan arsitektur):**

- SQLite di perangkat adalah satu-satunya sumber kebenaran untuk profil toko, produk, draft keranjang, transaksi, stok, dan laporan.
- Semua alur MVP—termasuk penyiapan, kasir, pengelolaan produk, dan laporan—tidak bergantung pada koneksi internet.
- Aplikasi tidak mengirim atau menerima data bisnis melalui jaringan. Tidak ada server sebagai sumber data atau replika.
- MVP menargetkan satu perangkat aktif. Tidak ada resolusi konflik lintas perangkat.

### Integration Points

| Bagian         | Detail                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------- |
| Identitas toko | Nama toko disimpan lokal; tidak ada Better Auth, akun, sesi server, email, atau password |
| Penyimpanan    | SQLite melalui `expo-sqlite`; semua data aplikasi berada di perangkat                    |
| Validasi       | Validasi input dilakukan di aplikasi sebelum data ditulis ke SQLite                      |
| Laporan        | Dihitung dari transaksi lokal berdasarkan tanggal yang dipilih                           |
| Jaringan       | Tidak ada endpoint atau integrasi jaringan dalam MVP                                     |

### Data Model (SQLite lokal)

```
store_profile  id · store_name · created_at · updated_at
products       id · name · price(int, rupiah) · stock(int|null) · active · created_at · updated_at
transactions   id · no_receipt · total · amount_paid · change · sold_at · created_at
transaction_items  id · transaction_id · product_id · product_name(snapshot) · price(snapshot) · qty
cart_items     id · product_id · qty
```

> `product_name` dan `price` disimpan sebagai snapshot agar riwayat struk tidak berubah saat produk diedit atau dihapus. ID transaksi dan nomor struk dibuat unik di perangkat.

### Security & Privacy

- Nama toko bukan kredensial dan tidak mengamankan aplikasi dari orang yang memiliki akses ke perangkat.
- Tidak ada server, endpoint, cookie sesi, atau pengiriman data bisnis ke jaringan.
- Semua data bisnis tersimpan lokal di perangkat. Akses dan perlindungan data mengikuti keamanan perangkat dan sistem operasi.
- Validasi input tetap dilakukan sebelum menulis data; nominal uang disimpan sebagai integer rupiah, bukan float.
- Penghapusan aplikasi, kerusakan, atau kehilangan perangkat dapat menyebabkan data tidak dapat dipulihkan karena backup/restore tidak termasuk MVP.

### Mobile Notes

- Layar didaftarkan di `apps/mobile/src/app/_layout.tsx`; kode fitur berada di `apps/mobile/src/features/kasir/`, `products/`, dan `reports/` mengikuti struktur proyek yang ada.
- `expo-sqlite` digunakan untuk penyimpanan persisten lokal.
- Data produk, keranjang, transaksi, dan laporan dibaca dari SQLite, bukan dari cache jaringan.
- Keranjang aktif disimpan sebagai draft lokal; checkout menghapus draft hanya setelah transaksi dan perubahan stok berhasil disimpan dalam satu transaksi SQLite.
- TanStack Query, `apiFetch`, Better Auth, dan fitur sync tidak digunakan untuk alur MVP ini.

---

## 5. Risks & Roadmap

### Phased Rollout

| Fase                          | Isi                                                                                            | Keterangan                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **MVP (Fase 1)**              | Penyiapan nama toko lokal, CRUD produk, alur kasir + bayar, stok, SQLite lokal, laporan harian | Bisa digunakan penuh tanpa internet; satu perangkat; tidak ada akun atau server |
| **v1.1 (belum direncanakan)** | Backup/restore atau ekspor data lokal                                                          | Dipertimbangkan setelah kebutuhan pemulihan data dikonfirmasi                   |
| **v2.0 (belum direncanakan)** | Multi-perangkat atau sinkronisasi opsional                                                     | Perubahan arah dari lokal penuh; perlu keputusan dan PRD terpisah               |

### Technical Risks

| Risiko                                         | Dampak                                                  | Mitigasi                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Perangkat hilang, rusak, atau aplikasi dihapus | Data toko dan riwayat transaksi dapat hilang permanen   | Jelaskan bahwa MVP hanya menyimpan data pada perangkat; backup/restore ditunda dan perlu dirancang sebelum penggunaan dengan data penting |
| Aplikasi ditutup saat checkout                 | Transaksi atau stok dapat tidak konsisten               | Simpan transaksi, item, dan perubahan stok secara atomik dalam transaksi SQLite; tampilkan sukses setelah commit                          |
| Beberapa perangkat mengelola toko yang sama    | Data tiap perangkat berbeda dan tidak dapat digabungkan | Batasi MVP pada satu perangkat; multi-perangkat bukan bagian dari versi ini                                                               |
| Uang disimpan sebagai float                    | Total atau kembalian meleset                            | Simpan nominal sebagai integer rupiah                                                                                                     |

### Testing (definition of done)

- Unit: kalkulasi total/kembalian (integer), validasi input, logika stok, dan perhitungan laporan.
- Uji penyimpanan lokal: data nama toko, produk, draft keranjang, dan transaksi tetap tersedia setelah aplikasi dimulai ulang.
- Manual/E2E (Maestro): masukkan nama toko → tambah produk → pilih produk → bayar → stok berkurang → laporan hari itu benar.
- Uji offline Android: aktifkan airplane mode → jalankan alur kasir → tutup dan buka ulang aplikasi → verifikasi data dan laporan tetap tersedia. Pada iOS, verifikasi langkah offline secara manual karena simulator tidak mendukung airplane mode melalui Maestro.
- Verifikasi bahwa alur MVP tidak membutuhkan server, autentikasi daring, atau koneksi jaringan.

---

_PRD ini mengikuti skema: Executive Summary · UX & Functionality · AI Requirements · Technical Specifications · Risks & Roadmap._
