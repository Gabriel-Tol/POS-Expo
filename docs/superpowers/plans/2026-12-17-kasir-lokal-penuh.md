# Aplikasi Kasir Lokal Penuh — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ubah aplikasi kasir agar memakai nama toko lokal sebagai penyiapan awal dan seluruh alur MVP bekerja dari SQLite tanpa akun daring, API, atau sinkronisasi.

**Architecture:** Pertahankan struktur Expo yang ada, tetapi jadikan SQLite satu-satunya sumber data aplikasi. Root navigator akan memilih layar penyiapan nama toko atau layar kasir berdasarkan profil lokal; fitur produk, transaksi, dan laporan akan membaca/menulis data lokal. Migrasi mempertahankan data kasir yang sudah tersimpan dan menghapus ketergantungan mobile terhadap session dan sync tanpa mengubah backend starter yang tidak dipakai.

**Tech Stack:** Expo SDK 58, React Native, Expo Router, `expo-sqlite`, React Native Testing Library/Jest, Maestro.

**Spec:** `docs/PRD-kasir.md`

## Global Constraints

- Semua fitur MVP berjalan tanpa internet dan tidak mengirim data bisnis ke server.
- SQLite di perangkat adalah satu-satunya sumber kebenaran untuk profil toko, produk, draft keranjang, transaksi, stok, dan laporan.
- Nama toko bukan kredensial atau perlindungan akses; tidak ada email, password, akun daring, atau sesi server.
- Simpan nominal sebagai integer rupiah dan checkout beserta pengurangan stok secara atomik.
- Satu perangkat aktif; backup/restore dan perpindahan data antarperangkat di luar cakupan.
- Jangan menghapus data lokal yang sudah ada saat migrasi.
- Jangan menambah dependency tanpa kebutuhan yang terbukti.

## Review Focus

1. Instalasi lama sudah punya tabel dengan kolom `user_id`/status sync; migrasi lokal harus menjaga produk dan transaksi serta membuatnya dapat dibaca tanpa akun.
2. Profil toko belum dibuat, nama kosong, atau query DB gagal; navigator harus menampilkan loading/error/penyiapan dengan benar dan tidak mengunci pengguna.
3. Checkout ditutup/digagalkan ketika stok kurang atau DB error; transaksi, item, stok, dan draft harus konsisten (uji rollback dan draft tetap ada).
4. Produk dihapus setelah pernah terjual atau harga berubah; struk/laporan tetap memakai snapshot dan tidak kehilangan riwayat.
5. Aplikasi dibuka tanpa jaringan setelah proses penyiapan; layar awal, kasir, produk, laporan, dan navigasi tidak boleh menunggu auth/API/sync.

---

### Task 1: Migrasi data lokal untuk identitas toko dan sumber data tunggal

**Files:**

- Modify: `apps/mobile/src/lib/db.ts`
- Create/modify: `apps/mobile/src/features/store-profile/store.ts`
- Test: `apps/mobile/src/test/db-migrations.test.ts`
- Test: `apps/mobile/src/test/store-profile.test.ts`

**Interfaces:**

- Produces `getStoreName(): Promise<string | null>` dan `saveStoreName(name: string): Promise<void>`.
- Simpan satu profil toko lokal dengan validasi nama tidak kosong.
- Tambahkan migrasi SQLite baru yang kompatibel dengan semua versi yang sudah ada; pertahankan data produk/transaksi/item.

- [ ] Tambahkan tes gagal untuk profil belum diatur, nama whitespace, simpan/baca profil, dan migrasi yang menjaga produk/transaksi lama.
- [ ] Jalankan tes terarah dan pastikan gagal sebelum implementasi.
- [ ] Tambahkan migrasi dan store profil minimal dengan parameter SQL terikat.
- [ ] Jalankan tes store dan migrasi; pastikan baris lama tetap utuh.

### Task 2: Penyiapan nama toko sebagai pengganti login

**Files:**

- Modify: `apps/mobile/src/app/_layout.tsx`
- Modify: `apps/mobile/src/app/sign-in.tsx` atau ganti menjadi `apps/mobile/src/app/setup-store.tsx`
- Modify: `apps/mobile/src/components/auth-form.tsx` bila tidak lagi dipakai
- Test: `apps/mobile/src/test/store-setup.test.tsx`

**Interfaces:**

- Layar penyiapan menggunakan `saveStoreName`; root membaca profil toko lokal dan mengarahkan ke penyiapan atau kasir.
- Input meminta nama toko saja, wajib terisi setelah trim, punya label aksesibel, dan dapat disimpan tanpa jaringan.

- [ ] Tulis tes untuk nama kosong/whitespace ditolak, nama valid tersimpan, serta penyiapan hanya muncul ketika profil belum ada.
- [ ] Jalankan tes terarah untuk memastikan gagal.
- [ ] Ganti session guard dengan pemuatan profil SQLite dan navigasi lokal; hapus signup/sign-in/password dari jalur pengguna.
- [ ] Jalankan tes penyiapan dan tes navigasi yang relevan.

### Task 3: Lepaskan fitur kasir dari akun dan sinkronisasi

**Files:**

- Modify: `apps/mobile/src/features/kasir/store.ts`
- Modify: `apps/mobile/src/features/kasir/cart-store.ts`
- Modify: `apps/mobile/src/features/kasir/hooks.ts`
- Modify: `apps/mobile/src/features/products/store.ts`
- Modify: `apps/mobile/src/features/products/hooks.ts`
- Test: tes store kasir/produk yang sudah ada atau tes terarah baru

**Interfaces:**

- Fungsi kasir, produk, draft keranjang tidak menerima `userId` dan tidak mengakses API/sync.
- Checkout menulis transaksi dan item, mengurangi stok, dan membersihkan draft dalam satu transaksi SQLite.
- Produk yang pernah terjual tetap menyisakan snapshot struk saat dihapus.

- [ ] Tambah/ubah tes untuk penyimpanan produk lokal, checkout tunai, validasi uang kurang, stok kurang, dan draft yang hanya hilang setelah checkout commit.
- [ ] Jalankan tes terarah dan konfirmasi kasus baru gagal.
- [ ] Hapus dependency sync/auth dari hooks/store kasir/produk dan gunakan penyimpanan lokal saja.
- [ ] Jalankan seluruh tes fitur kasir dan produk.

### Task 4: Laporan lokal dan layar utama toko

**Files:**

- Modify: `apps/mobile/src/features/reports/store.ts`
- Modify: `apps/mobile/src/features/reports/queries.ts`
- Modify: `apps/mobile/src/features/reports/hooks.ts`
- Modify: `apps/mobile/src/app/index.tsx`
- Modify: `apps/mobile/src/app/kasir.tsx`, `produk.tsx`, `laporan.tsx` hanya bila masih punya guard/auth/network
- Test: `apps/mobile/src/test/report-store.test.ts` dan/atau tes layar yang ada

**Interfaces:**

- Query laporan lokal tidak menerima user ID, tidak melakukan merge server, dan tetap menghitung semua transaksi lokal berdasarkan tanggal.
- Beranda menampilkan nama toko lokal dan tautan Kasir/Produk/Laporan tanpa status sync atau akun.

- [ ] Tambah tes bahwa laporan merangkum semua transaksi lokal tanpa user filter dan tetap mempertahankan snapshot item.
- [ ] Jalankan tes laporan dan konfirmasi kegagalan sebelum perubahan.
- [ ] Lepaskan laporan/beranda dari session, API, role, dan indikator sync; pertahankan pencarian/perhitungan lokal.
- [ ] Jalankan tes laporan dan pemeriksaan layar.

### Task 5: Hilangkan sync dari navigasi dan verifikasi offline

**Files:**

- Modify: `apps/mobile/src/app/_layout.tsx`
- Delete/modify: layar auth/admin/notes hanya jika masih terdaftar atau tampil di jalur kasir; jangan menghapus contoh starter yang tidak terkait tanpa alasan
- Modify: `apps/mobile/.maestro/kasir.yaml`
- Modify: dokumentasi `docs/architecture.md`, `docs/mobile.md`, `README.md` yang masih mengklaim aplikasi kasir wajib backend/login
- Tests: seluruh tes mobile dan alur Maestro kasir

- [ ] Perbarui flow Maestro agar memulai dari nama toko, membuat produk, menyelesaikan transaksi, dan memeriksa laporan lokal.
- [ ] Jalankan flow pada emulator/perangkat tanpa jaringan jika tersedia; jangan mengklaim pengujian airplane mode tanpa benar-benar menjalankannya.
- [ ] Hapus runner sync dari root/mobile kasir; jangan mengubah atau menghapus server starter di luar permintaan.
- [ ] Jalankan `pnpm --filter @starter/mobile test`, `pnpm --filter @starter/mobile run typecheck`, dan `pnpm --filter @starter/mobile run build`.
- [ ] Jalankan `pnpm check` bila Docker/PostgreSQL tersedia; jika tidak, laporkan keterbatasan secara eksplisit.
- [ ] Jalankan `pnpm run doctor` dan periksa diff agar pekerjaan pengguna yang sudah ada tetap tidak tersentuh.

## Handoff note

Workspace saat ini berada di branch `fix/serialize-mobile-jest`, dengan perubahan lokal terdahulu pada PRD, plan, dan spec. Pertahankan semua perubahan itu; jangan checkout branch, reset, atau mengubah file design/plan terdahulu. Penyiapan awal gagal karena Docker engine tidak terjangkau, sehingga pengujian API/DB dan server pengembangan memerlukan Docker Desktop berjalan.
