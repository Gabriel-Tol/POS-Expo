# Design — Fase 2B: Multi-Kasir RBAC & Sinkronisasi Katalog Produk

- **Status:** Draft untuk persetujuan
- **Basis:** Branch `feat/kasir-sync` (lanjutan dari Fase 2A)
- **Target platform:** Expo Go (`apps/mobile`) + Express 5 / PostgreSQL (`apps/api`) + kontrak bersama (`packages/shared`)

---

## 1. Tujuan & Batasan

### Yang dibangun

1. **Multi-kasir dengan RBAC** berbasis role Better Auth (`admin` = **Pemilik**, `user` = **Kasir**):
   - **Pemilik (`admin`)**: CRUD produk (tetap jalan offline), lihat laporan & ekspor CSV gabungan seluruh kasir (`Semua Kasir` vs `Saya Saja`), serta ubah role akun lain (`Kasir` ↔ `Pemilik`) di layar Admin.
   - **Kasir (`user`)**: lihat katalog produk (read-only), layani transaksi di Kasir (offline/online), dan lihat laporan serta ekspor CSV miliknya sendiri.
2. **Sinkronisasi katalog produk offline-first**:
   - Tabel `products` di PostgreSQL menjadi katalog bersama untuk satu toko.
   - Pemilik dapat menambah, mengubah, dan menghapus produk saat **offline** di SQLite (`sync_status = 'pending'`, soft-delete `deleted_at`), lalu otomatis tersinkron saat online (Last-Write-Wins berdasarkan `updatedAt`).
   - Semua perangkat (Kasir & Pemilik) menarik pembaruan katalog (`GET /api/products`) saat sync atau pull-to-refresh.
3. **Pengurangan stok otomatis di server saat sync transaksi**:
   - Saat `POST /api/transactions` menerima transaksi **baru** (bukan duplikat), server mengurangi `products.stock` dengan `GREATEST(0, stock - qty)` dalam transaksi PostgreSQL yang sama, dan perangkat menarik stok terbaru setelah sync.

### Di luar cakupan (Non-goals)

- Multi-toko / organisasi terpisah (tetap 1 toko per deployment server).
- Merge konflik per-kolom atau audit log riwayat stok; memakai Last-Write-Wins (`updatedAt`) dan pengurangan stok non-negatif (`GREATEST(0, ...)`).
- Pembatasan stok keras di server yang menolak transaksi kasir saat stok server habis (transaksi tunai yang sudah selesai di kasir tetap diterima agar penjualan tidak hilang).

---

## 2. Kontrak & Keamanan (`packages/shared`)

1. **Permissions (`packages/shared/src/permissions.ts`)**:
   - Tambah resource pada `statement`:
     - `products: ["manage"]` → diberikan ke `admin`, kosong pada `user`.
     - `reports: ["read-any"]` → diberikan ke `admin`, kosong pada `user`.
   - Pertahankan `notes: ["read-any", "delete-any"]` dan `adminAc.statements` pada `admin`.
2. **Validators (`packages/shared/src/validators/products.ts` & `reports.ts`)**:
   - `syncProductItemSchema`: `{ id: uuid, name, price, stock, deletedAt: isoDatetime.nullable(), updatedAt: isoDatetime }`.
   - `syncProductsSchema`: `{ products: z.array(syncProductItemSchema).min(1).max(100) }`.
   - `listProductsQuerySchema`: `{ since: z.string().datetime({ offset: true }).optional() }` (strict).
   - `adminReportFilter` pada query laporan admin: dukung `cashierId` opsional (`z.string().min(1).optional()`) bila ingin memfilter kasir tertentu.
3. **DTO (`packages/shared/src/types/api.ts`) & CSV (`packages/shared/src/csv.ts`)**:
   - `ProductDto`: `{ id, name, price, stock, deletedAt, createdAt, updatedAt }`.
   - `SyncProductsResult`: `{ accepted: string[] }`.
   - `PeriodCashierRow`: `{ userId: string; name: string; totalOmzet: number; transactionCount: number }`.
   - `PeriodReportDto`: tambah `cashierBreakdown?: PeriodCashierRow[]` opsional agar kompatibel dengan Fase 2A.
   - `TransactionDto`: tambah `cashierName?: string` opsional untuk tampilan laporan `Semua Kasir`.
   - `CsvTransactionRow`: tambah `cashierName?: string` opsional; `formatTransactionsCsv` tetap kompatibel (menambahkan kolom `cashier` hanya bila `includeCashier = true` pada ekspor semua kasir).

---

## 3. Arsitektur Backend (`apps/api`)

1. **Tabel `products` (`apps/api/src/db/schema/products.ts` + migrasi Drizzle)**:
   - `id` (`uuid`, primary key — dari client agar UUID stabil saat dibuat offline)
   - `name` (`varchar(120)`, not null)
   - `price` (`integer`, not null)
   - `stock` (`integer`, nullable — `null` = stok tidak dilacak)
   - `deletedAt` (`timestamp with time zone`, nullable — tombstone agar perangkat lain tahu produk dihapus)
   - `updatedAt` (`timestamp with time zone`, not null, defaultNow)
   - `createdAt` (`timestamp with time zone`, not null, defaultNow)
   - `updatedBy` (`text`, FK ke `user.id`, `onDelete: "set null"`)
2. **Router Produk (`apps/api/src/routes/products.routes.ts`, didaftarkan di `/api/products`)**:
   - `requireAuth` + `requireTrustedOrigin` pada seluruh router.
   - `GET /api/products`: terbuka untuk semua user terautentikasi (`user` & `admin`), mengembalikan `{ data: ProductDto[] }` (mendukung `?since=` untuk sync delta).
   - `POST /api/products/sync`: dijaga `requirePermission({ products: ["manage"] })` (`403 FORBIDDEN` untuk `user`). Melakukan upsert LWW (`updatedAt >= existing.updatedAt`) dalam `db.transaction` dan mengembalikan `{ accepted: [...] }`.
3. **Pengurangan Stok Otomatis (`apps/api/src/services/transactions.service.ts`)**:
   - Di dalam `db.transaction` pada `syncTransactions`: setelah `inserted` dan `transactionItems` untuk transaksi **baru** (`acceptedSet`), jumlahkan `qty` per `productId` (yang tidak `null`), lalu jalankan update stok per `productId` hanya bila `stock IS NOT NULL`:
     `stock = GREATEST(0, stock - qty)` dan `updatedAt = NOW()`.
   - Transaksi yang masuk sebagai `duplicates` **tidak** mengurangi stok lagi (idempoten).
4. **Laporan Lintas Kasir (`apps/api/src/routes/admin.routes.ts` & `reports.service.ts`)**:
   - `GET /api/admin/reports/daily`, `GET /api/admin/reports/summary`, `GET /api/admin/reports/export` dijaga `requireAuth` + `requireTrustedOrigin` + `requirePermission({ reports: ["read-any"] })`.
   - Memanggil fungsi `getAnyDailyReport`, `getAnyPeriodReport`, `exportAnyTransactionsCsv` di `reports.service.ts` (mengikuti konvensi akhiran `Any` pada service lintas akun), join ke tabel `user` untuk `cashierName` & `cashierBreakdown`.

---

## 4. Arsitektur Mobile (`apps/mobile`)

1. **Migrasi SQLite v3 (`apps/mobile/src/lib/db.ts`)**:
   - Tambah `sync_status TEXT NOT NULL DEFAULT 'pending'` dan `deleted_at TEXT` pada tabel `products`, plus index `idx_products_sync_status`.
   - Produk bawaan Fase 1/2A otomatis berstatus `'pending'` sehingga ikut tersinkron saat akun `admin` melakukan sync pertama kali.
2. **Product Store (`apps/mobile/src/features/products/store.ts`)**:
   - `listProducts`: selalu memfilter `deleted_at IS NULL`.
   - `createProduct` / `updateProduct`: menulis `sync_status = 'pending'`, `deleted_at = NULL`, `updated_at = now`.
   - `deleteProduct`: menulis `deleted_at = now`, `updated_at = now`, `sync_status = 'pending'` (soft-delete lokal sampai server menerima, baru dihapus permanen).
   - `listPendingProducts` / `markProductsSynced` / `applyServerCatalog`: fungsi sinkronisasi atomik dalam transaksi SQLite:
     - Tidak pernah menimpa baris lokal yang masih `sync_status = 'pending'`.
     - Menghapus baris lokal non-pending jika `server.deletedAt !== null`.
     - Upsert baris aktif dengan `sync_status = 'synced'`.
3. **Alur Sync (`apps/mobile/src/features/sync/sync.ts` & `hooks.ts`)**:
   - `runSync(userId, options)` menerima `canManageProducts: boolean`:
     1. Push transaksi pending (`POST /api/transactions`) — tetap memprioritaskan penjualan agar tidak hilang.
     2. Jika `canManageProducts` (`admin`), push perubahan produk pending (`POST /api/products/sync`) dan bersihkan tombstone yang sudah `synced`. Jika `user` (kasir), **lewati** push produk sehingga tidak pernah kena `403`.
     3. Pull katalog terbaru (`GET /api/products`) dan terapkan via `applyServerCatalog`, lalu invalidate `productsKeys.all` & `reportsKeys.all`.
   - Mutasi produk oleh Pemilik memicu `triggerSync` (non-blocking) di latar belakang; `SyncStatusBanner` juga menghitung total pending (transaksi + produk untuk `admin`).
4. **Layar Mobile & UI RBAC**:
   - **Beranda (`index.tsx`)**: badge role (`Pemilik` / `Kasir`); kartu menu Admin (`Kelola Kasir & Toko`) untuk `admin`.
   - **Produk (`produk.tsx`, `product-item.tsx`)**:
     - `admin`: penuh tambah/ubah/hapus (tetap offline-first) + indikator belum tersinkron bila perlu.
     - `user`: baca saja (sembunyikan tombol tambah, ubah, hapus + tampilkan keterangan mode lihat saja); pull-to-refresh menarik katalog terbaru dari server saat online.
   - **Laporan (`laporan.tsx`)**:
     - Untuk `admin`: tambah toggle cakupan **`Semua Kasir | Saya Saja`** pada mode Harian & Periode, kartu **Per Kasir** di mode Periode, serta nama kasir pada item transaksi & ekspor CSV `Semua Kasir`.
     - Catatan offline pada mode `Semua Kasir`: saat offline fallback ke SQLite perangkat (transaksi yang tersimpan di perangkat tersebut), dan saat online mengambil gabungan seluruh kasir dari server + transaksi `pending` lokal.
   - **Admin (`admin.tsx`)**:
     - Tambah daftar akun pengguna (`authClient.admin.listUsers`) dengan tombol ubah role **`Kasir` ↔ `Pemilik`** (`authClient.admin.setRole`), tetap mempertahankan daftar Notes admin yang sudah ada.

---

## 5. Rencana Pengujian

- **API (`apps/api/src/test/`)**:
  - `products.test.ts`: RBAC `401`/`403` (`user` hanya boleh `GET /api/products`, `403` pada `POST /api/products/sync`), `admin` boleh push/update/soft-delete dengan LWW `updatedAt`, dan `syncTransactions` mengurangi `products.stock` (`GREATEST(0, ...)`), sementara retry duplikat tidak mengurangi stok dua kali.
  - `reports.test.ts`: `/api/admin/reports/{daily,summary,export}` mengembalikan `403` untuk `user`, dan untuk `admin` menggabungkan seluruh kasir + `cashierBreakdown` + kolom kasir di CSV.
- **Mobile (`apps/mobile/src/test/`)**:
  - Migrasi SQLite v3, soft-delete & `applyServerCatalog` (melindungi baris `pending`), orkestrasi `runSync` untuk `user` vs `admin`, guard UI read-only di `ProdukScreen`, dan toggle `Semua Kasir` di `LaporanScreen`.
