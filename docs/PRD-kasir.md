# PRD — Aplikasi Kasir Sederhana (Mobile)

- **Status**: Draft v1
- **Tech stack**: Expo SDK 58 (React Native, Expo Router, NativeWind, TanStack Query) · Express 5 + Drizzle + PostgreSQL · Better Auth · monorepo starter ini
- **Platform target**: Mobile (Expo Go), backend sebagai sinkronisasi & sumber data akhir

---

## 1. Executive Summary

**Problem Statement**
Toko kecil mencatat penjualan harian secara manual (buku/Excel), sehingga total omzet mudah salah, stok tidak ketahuan habis, dan butuh waktu lama untuk tahu penjualan hari ini.

**Proposed Solution**
Aplikasi kasir mobile: pilih produk → masukkan keranjang → total otomatis → selesaikan transaksi (dengan pembayaran tunai + kembalian), stok berkurang otomatis, laporan omzet harian, dan data tersimpan lokal lebih dulu lalu tersinkron ke server (offline-first).

**Success Criteria**

| #   | KPI                                              | Target                                                                     |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------- |
| 1   | Satu transaksi dari layar awal sampai selesai    | ≤ 20 detik / ≤ 4 ketukan                                                   |
| 2   | Penyimpanan transaksi lokal (offline)            | < 100 ms, tidak ada data hilang setelah app kill                           |
| 3   | Sinkronisasi ke server setelah online            | ≥ 99% transaksi tersinkron tanpa duplikat, < 10 s setelah koneksi tersedia |
| 4   | Akurasi laporan harian vs jumlah transaksi lokal | 100% (total omzet = jumlah seluruh transaksi hari itu)                     |
| 5   | Transaksi dapat dilakukan tanpa koneksi internet | Ya — seluruh alur jual-beli tetap jalan offline                            |

---

## 2. User Experience & Functionality

### User Personas

- **Kasir (persona utama)** — staf toko yang melayani pembeli, butuh layar cepat dan sedikit ketukan, tidak boleh bingung saat antre.
- **Pemilik toko** — ingin melihat omzet harian dan sisa stok tanpa membuka buku.
- _(MVP hanya 1 role: **kasir/owner adalah user yang sama**. Multi-kasir = non-goal.)_

### User Stories

**US-1 — Kelola produk**

> As a pemilik toku, I want to menambah/mengubah/menghapus produk (nama, harga, stok) so that saya tidak perlu menulis daftar harga manual.

Acceptance Criteria:

- [ ] Tambah produk wajib punya nama & harga (harga > 0); stok opsional (boleh kosong = tidak dilacak).
- [ ] Edit & hapus produk tersedia; hapus produk yang pernah terjual tidak menghapus riwayat transaksi.
- [ ] Input divalidasi dengan shared zod schema; pesan error muncul di layar.
- [ ] Produk tampil urut nama, dengan pencarian cepat (filter lokal).

**US-2 — Buat transaksi (inti kasir)**

> As a kasir, I want to memilih produk ke keranjang, mengatur jumlah, dan melihat total otomatis so that pembayaran cepat dan total tidak salah hitung.

Acceptance Criteria:

- [ ] Ketuk produk → masuk keranjang; ketuk lagi → jumlah +1; bisa atur jumlah (−/+) dan hapus baris.
- [ ] Total = Σ (harga × jumlah), dihitung real-time, format rupiah benar (contoh: Rp12.500).
- [ ] Tombol **Bayar** → input uang diterima → kembalian dihitung otomatis; uang < total ditolak.
- [ ] Simpan transaksi: nomor struk unik, daftar item, total, uang dibayar, kembalian, timestamp, status sync.
- [ ] Seluruh alur berfungsi tanpa internet (data disimpan lokal lebih dulu).

**US-3 — Stok otomatis**

> As a pemilik, I want to stok berkurang saat jual so that saya tahu kapan barang habis.

Acceptance Criteria:

- [ ] Stok berkurang sesuai jumlah terjual saat transaksi disimpan.
- [ ] Stok ≤ 0 ditandai "Habis" dan tidak bisa ditambahkan ke keranjang.
- [ ] Stok bisa diedit manual (restock) di layar produk.
- [ ] Produk tanpa batas stok (tidak dilacak) tidak pernah ditandai habis.

**US-4 — Laporan harian**

> As a pemilik, I want to melihat omzet hari ini so that saya tahu penjualan tanpa menghitung manual.

Acceptance Criteria:

- [ ] Layar laporan menampilkan: total omzet hari ini, jumlah transaksi, produk terlaris hari itu.
- [ ] Bisa pilih tanggal lain (riwayat per hari).
- [ ] Daftar transaksi hari itu bisa dibuka sampai detail item (struk digital).
- [ ] Angka = jumlah seluruh transaksi tersimpan (lokal maupun sudah sync), tanpa duplikat.

**US-5 — Sinkronisasi offline-first**

> As a user, I want to transaksi tetap tersimpan saat sinyal hilang dan otomatis terkirim saat internet kembali so that tidak ada penjualan yang hilang.

Acceptance Criteria:

- [ ] Transaksi disimpan ke SQLite lokal dengan status `pending`.
- [ ] Saat online, antar-kirim `pending` ke API; status berubah `synced` hanya setelah server mengakui.
- [ ] Retry otomatis dengan backoff; gagal kirim tidak menghapus data lokal.
- [ ] Server menolak duplikat (idempotent) berdasarkan UUID transaksi yang di-generate di client.
- [ ] Indikator visibel: "menunggu sync (n)" / "tersinkron".

### Non-Goals (versi ini TIDAK dibangun)

- Multi-kasir, role & permission terpisah (RBAC tersedia di starter, dipakai nanti).
- Pembayaran non-tunai (QRIS, kartu, e-wallet).
- Cetak struk via Bluetooth/printer fisik.
- Diskon, pajak PPN, retur/refund, atau pembelian ke supplier (stok masuk manual saja).
- Multi-toko / multi-gudang.
- Ekspor PDF/Excel & pembukuan akuntansi.

---

## 3. AI System Requirements

**Tidak ada komponen AI di MVP.** (Jika nanti ditambahkan — misal klasifikasi kategori produk otomatis — akan didokumentasikan terpisah.)

---

## 4. Technical Specifications

### Architecture Overview

```
┌──────────────────── Mobile (Expo SDK 58) ────────────────────┐
│  Expo Router screens                                         │
│    ├─ (auth) masuk/daftar  → Better Auth expoClient          │
│    ├─ Kasir (produk + keranjang + bayar)                      │
│    ├─ Produk (CRUD + stok)                                    │
│    └─ Laporan (harian + detail transaksi)                     │
│  TanStack Query hooks ←→ apiFetch (cookie + expo-origin)     │
│  SQLite lokal (expo-sqlite): products cache, transactions,    │
│      cart draft, sync queue (status pending/synced)            │
└───────────────────────────┬──────────────────────────────────┘
                            │ HTTPS + Cookie session (saat online)
┌───────────────────────────▼──────────────────────────────────┐
│  Express 5 API                                               │
│    requireAuth → requireTrustedOrigin → jsonBody             │
│    routes/ → services/ (Drizzle/PostgreSQL)                   │
│    Tabel: users (Better Auth), products, transactions,        │
│           transaction_items                                   │
│    Endpoint idempoten: POST /api/transactions/sync            │
└───────────────────────────────────────────────────────────────┘
```

**Prinsip offline-first (keputusan arsitektur):**

- **SQLite lokal adalah sumber kebenaran saat menulis.** Kasir selalu menulis ke SQLite dulu; UI membaca dari SQLite. Server adalah replica yang di-sync — bukan sebaliknya.
- Baca data produk boleh dari cache SQLite (di-refresh dari API saat online).
- Konflik: MVP memakai **last-write-wins untuk produk** dan **append-only untuk transaksi** (transaksi tidak pernah diedit, sehingga tidak ada konflik sync).

### Integration Points

| Bagian        | Detail                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth          | Better Auth + plugin `expo()` (sudah ada di starter); sesi disimpan di SecureStore                                                                                                |
| API contract  | Zod validators di `packages/shared` dipakai API **dan** form mobile                                                                                                               |
| Sync endpoint | `POST /api/transactions/sync` menerima `{ transactions: [...] }`; setiap transaksi memakai UUID client sebagai `id`; server membalas `{ data: { accepted: [], duplicates: [] } }` |
| Produk        | `GET/POST/PATCH/DELETE /api/products` — saat online, server menimpa cache lokal                                                                                                   |
| Laporan       | `GET /api/reports/daily?date=YYYY-MM-DD` (server) + perhitungan lokal dari SQLite (offline)                                                                                       |

### Data Model (PostgreSQL, via Drizzle)

```
products      id(uuid) · name · price(int, rupiah) · stock(int|null) · active · timestamps
transactions  id(uuid, dari client) · no_receipt · total · amount_paid · change ·
              status(synced) · sold_at(timestamptz) · user_id · timestamps
transaction_items  id · transaction_id · product_id · product_name(snapshot) ·
              price(snapshot) · qty
```

> `product_name`/`price` di-snapshot agar riwayat struk tidak berubah walau produk diedit.

### Security & Privacy

- Semua endpoint produk/laporan/transaksi dibalik `requireAuth` + `requireTrustedOrigin` (aturan starter).
- Kepemilikan: MVP toko-kecil = **satu akun toko**; tetap filter `user_id` di SQL agar siap multi-user nanti.
- Body divalidasi zod sebelum service jalan; nominal uang disimpan sebagai integer rupiah (bukan float).
- SQLite lokal berisi data bisnis — tidak ada secret di dalamnya; secret tetap di server.

### Mobile Notes

- Layar baru didaftarkan di `src/app/_layout.tsx`; kode fitur di `src/features/kasir/`, `src/features/products/`, `src/features/reports/` (api → queries → hooks).
- `expo-sqlite` di-install via `npx expo install expo-sqlite` (tersedia di Expo Go).
- TanStack Query hanya untuk sinkronisasi jaringan; **state keranjang & data kasir dibaca dari SQLite**, bukan dari cache Query, agar aman setelah app restart.
- Keranjang aktif disimpan sebagai draft lokal; checkout menghapus draft hanya setelah transaksi berhasil tersimpan.

---

## 5. Risks & Roadmap

### Phased Rollout

| Fase             | Isi                                                                                           | Keterangan                                                              |
| ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **MVP (Fase 1)** | Auth, CRUD produk, alur kasir + bayar, stok, SQLite lokal, laporan harian **dari data lokal** | Aplikasi sudah berguna **penuh offline**; sync manual/di belakang layar |
| **v1.1**         | Sync otomatis ke API (antrean + idempotensi), indikator status sync, laporan dari server      | Menyatukan data ke PostgreSQL                                           |
| **v2.0**         | Multi-kasir (RBAC starter), laporan lebih kaya (periode, produk terlaris), backup ekspor      | Setelah MVP dipakai nyata                                               |

> MVP yang diminta pengguna (offline-first) memang bisa berdiri tanpa server sync — sync diletakkan di v1.1 agar risiko besar tidak menumpuk di awal. Jika untuk tugas kuliah dan sync wajib ada, geser bagian sync ke Fase 1.

### Technical Risks

| Risiko                                                  | Dampak                      | Mitigasi                                                                                                  |
| ------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------- |
| Konflik sync (2 perangkat menulis produk sama)          | Data produk tidak konsisten | Last-write-wins + `updatedAt`; MVP asumsikan 1 perangkat utama                                            |
| Duplikat transaksi saat retry                           | Omzet dobel                 | UUID dari client + cek idempoten di server                                                                |
| Data hilang saat app di-kill saat transaksi             | Penjualan hilang            | Tulis SQLite dalam 1 transaksi SQLite (`withExclusiveTransaction`), hanya setelah commit tampilkan sukses |
| Offline-first menambah kompleksitas (SQL di sisi klien) | Waktu dev lebih lama        | Fase 1 tanpa sync; API kontrak sudah disiapkan sejak awal                                                 |
| Uang dalam float → salah hitung                         | Kembalian meleset           | Integer rupiah di DB & API                                                                                |

### Testing (definition of done)

- Unit: kalkulasi total/kembalian (integer), validasi zod, logika stok.
- API test: endpoint transaksi idempoten (kirim 2× = 1 baris).
- Manual/E2E (Maestro): alur kasir utama — pilih produk → bayar → stok berkurang → laporan hari itu benar.
- Uji offline Android: aktifkan airplane mode → transaksi tetap tersimpan → app di-restart → laporan lokal dan status pending tetap ada; flow tersedia di `apps/mobile/.maestro/kasir.yaml`. Pada iOS, verifikasi langkah offline secara manual karena simulator tidak mendukung airplane mode melalui Maestro.

---

_PRD ini mengikuti skema: Executive Summary · UX & Functionality · AI Requirements · Technical Specifications · Risks & Roadmap._
