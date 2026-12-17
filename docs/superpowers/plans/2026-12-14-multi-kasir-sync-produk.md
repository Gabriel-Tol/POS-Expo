# Fase 2B — Multi-Kasir RBAC & Sinkronisasi Katalog Produk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan dukungan multi-kasir berbasis RBAC (`admin` = Pemilik, `user` = Kasir), sinkronisasi katalog produk offline-first, pengurangan stok otomatis di server saat sinkronisasi transaksi, dan laporan gabungan lintas kasir.

**Architecture:** `packages/shared` memperluas permission (`products: ["manage"]`, `reports: ["read-any"]`), skema validasi sync produk, dan DTO laporan lintas kasir. `apps/api` menambah tabel `products` PostgreSQL, endpoint `GET /api/products` & `POST /api/products/sync`, pembaruan stok `GREATEST(0, stock - qty)` di `syncTransactions`, serta endpoint `/api/admin/reports/{daily,summary,export}`. `apps/mobile` memigrasikan SQLite ke versi 3 (`sync_status`, `deleted_at`), mengorkestrasi push/pull produk di `runSync`, dan menyesuaikan layar Beranda, Produk, Laporan, serta Admin sesuai role pengguna.

**Tech Stack:** TypeScript, Zod v4, Better Auth (`admin` / `adminClient`), Drizzle ORM + PostgreSQL, Express 5, Expo SDK 58 (`expo-sqlite`), TanStack Query v5, Vitest + Supertest, Jest + React Native Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-multi-kasir-sync-produk-design.md`

## Global Constraints

- Semua mutasi dan baca data pribadi tetap di belakang `requireAuth` + `requireTrustedOrigin`, dan endpoint lintas akun di belakang `requirePermission(...)`.
- Semua operasi produk & kasir tetap berjalan **100% offline-first** di SQLite; tidak boleh ada dependensi native baru yang keluar dari Expo Go.
- Nama fungsi service lintas akun di `apps/api` memakai akhiran `Any` (`getAnyDailyReport`, `getAnyPeriodReport`, `exportAnyTransactionsCsv`).
- Nominal uang tetap integer rupiah; stok non-negatif (`GREATEST(0, stock - qty)` di server agar sync transaksi tunai tidak pernah gagal atau minus).
- Jaga kompatibilitas penuh dengan seluruh tes Fase 1, 1.1, dan 2A yang sudah lulus.

## Review Focus

1. **Kasir (`user`) tidak mendapat 403 berulang saat auto-sync bila perangkat punya baris `products` lama (`sync_status = 'pending'`)** — `runSync` melewati push produk jika `!canManageProducts` dan tetap menarik katalog server; diuji pada `apps/mobile/src/test/sync-engine.test.ts`.
2. **Last-Write-Wins (LWW) tidak menimpa data lebih baru di server maupun edit `pending` di perangkat** — server menolak timpa jika `incoming.updatedAt < existing.updatedAt`, dan `applyServerCatalog` di SQLite tidak menimpa baris yang `sync_status = 'pending'`; diuji pada `apps/api/src/test/products.test.ts` dan `apps/mobile/src/test/product-store.test.ts`.
3. **Retry idempoten transaksi (`duplicates`) tidak mengurangi stok dua kali di server** — `syncTransactions` hanya mengurangi stok untuk ID di `acceptedSet`; diuji pada `apps/api/src/test/products.test.ts`.
4. **Penghapusan produk oleh Pemilik di satu perangkat menghapus produk di perangkat kasir lain tanpa menghilangkan riwayat transaksi lama** — memakai soft-delete tombstone `deletedAt` dan tanpa FK keras dari `transaction_items.product_id`; diuji pada `apps/api/src/test/products.test.ts` dan `apps/mobile/src/test/product-store.test.ts`.
5. **Kasir (`user`) yang memanggil langsung endpoint produk/laporan admin tetap ditolak `403 FORBIDDEN` di server** — hiding UI hanya presentasi; diuji pada `apps/api/src/test/products.test.ts` dan `apps/api/src/test/reports.test.ts`.

---

### Task 1: Shared RBAC Permissions, Product Sync Validators, & Multi-Kasir DTO/CSV

**Files:**

- Modify: `packages/shared/src/permissions.ts`
- Modify: `packages/shared/src/validators/products.ts`
- Modify: `packages/shared/src/validators/reports.ts`
- Modify: `packages/shared/src/types/api.ts`
- Modify: `packages/shared/src/csv.ts`
- Modify: `apps/api/src/test/reports-validator.test.ts`

**Interfaces:**

- Produces:
  - `statement` (`products: ["manage"]`, `reports: ["read-any"]`, `notes: ["read-any", "delete-any"]`) di `packages/shared/src/permissions.ts`
  - `syncProductItemSchema`, `syncProductsSchema`, `listProductsQuerySchema`, `SyncProductItemInput`, `SyncProductsInput`, `ListProductsQueryInput` di `packages/shared/src/validators/products.ts`
  - `adminDailyReportQuerySchema`, `adminPeriodReportQuerySchema`, `AdminDailyReportQueryInput`, `AdminPeriodReportQueryInput` di `packages/shared/src/validators/reports.ts`
  - `ProductDto`, `SyncProductsResult`, `PeriodCashierRow`, `PeriodReportDto.cashierBreakdown?`, `TransactionDto.cashierName?` di `packages/shared/src/types/api.ts`
  - `CsvTransactionRow.cashierName?` dan argumen opsional `includeCashier?: boolean` pada `formatTransactionsCsv` di `packages/shared/src/csv.ts`

- [ ] **Step 1: Write failing tests for new validators, permissions, and CSV cashier column**

Tambahkan unit test di `apps/api/src/test/reports-validator.test.ts` untuk:

- `roleHasPermission("admin", { products: ["manage"], reports: ["read-any"] }) === true` dan `roleHasPermission("user", { products: ["manage"] }) === false` / `{ reports: ["read-any"] } === false`.
- `syncProductsSchema` menolak array kosong, >100 item, harga `<= 0`, dan menerima `deletedAt: null` atau ISO string.
- `adminPeriodReportQuerySchema` menerima `cashierId` opsional dan menolak key tak dikenal (`.strict()`).
- `formatTransactionsCsv(rows, 0, true, true)` menyisipkan kolom `cashier` di header dan baris serta menetralkan formula injection pada `cashierName`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: FAIL (`syncProductsSchema` / `adminPeriodReportQuerySchema` tidak ditemukan).

- [ ] **Step 3: Update `packages/shared/src/permissions.ts`, `validators/products.ts`, `validators/reports.ts`, `types/api.ts`, and `csv.ts`**

- `permissions.ts`: tambah `products: ["manage"]` dan `reports: ["read-any"]` pada `statement`; kosong di `roles.user`; penuh di `roles.admin`.
- `validators/products.ts`: tambah `syncProductItemSchema` (`id`, `name`, `price`, `stock`, `deletedAt: z.iso.datetime().nullable()`, `updatedAt: z.iso.datetime()`), `syncProductsSchema` (`.min(1).max(100)`), `listProductsQuerySchema` (`since?: z.iso.datetime()`), semuanya `.strict()`.
- `validators/reports.ts`: tambah `adminDailyReportQuerySchema` dan `adminPeriodReportQuerySchema` dengan `cashierId: z.string().trim().min(1).max(128).optional()` + validasi rentang tanggal yang sama.
- `types/api.ts`: tambah `ProductDto`, `SyncProductsResult`, `PeriodCashierRow`, dan field opsional `cashierName?: string` di `TransactionDto` serta `cashierBreakdown?: PeriodCashierRow[]` di `PeriodReportDto`.
- `csv.ts`: tambah `cashierName?: string` di `CsvTransactionRow` dan parameter `includeCashier = false` pada `formatTransactionsCsv(rows, utcOffsetMinutes, includeHeader = true, includeCashier = false)` agar header menjadi `"no_receipt,cashier,sold_at,total,amount_paid,change,items"` saat `includeCashier` aktif tanpa mengubah perilaku default.

- [ ] **Step 4: Run validator tests and typecheck**

Run: `pnpm --filter @starter/shared run typecheck; pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: PASS (semua test di `reports-validator.test.ts` lulus, typecheck shared bersih).

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/test/reports-validator.test.ts
git commit -m "feat(shared): add multi-kasir RBAC permissions, product sync schemas, and CSV cashier column"
```

---

### Task 2: PostgreSQL `products` Schema, Product Sync API, & Auto Stock Decrement

**Files:**

- Create: `apps/api/src/db/schema/products.ts`
- Modify: `apps/api/src/db/schema/index.ts`
- Create: `apps/api/drizzle/*` (generated via `pnpm db:generate`)
- Create: `apps/api/src/services/products.service.ts`
- Create: `apps/api/src/routes/products.routes.ts`
- Modify: `apps/api/src/routes/index.ts`
- Modify: `apps/api/src/services/transactions.service.ts`
- Create: `apps/api/src/test/products.test.ts`

**Interfaces:**

- Consumes: `syncProductsSchema`, `listProductsQuerySchema`, `ProductDto`, `SyncProductsResult`, `{ products: ["manage"] }`
- Produces:
  - `listProducts(query: ListProductsQueryInput): Promise<ProductDto[]>`
  - `syncProducts(userId: string, input: SyncProductsInput): Promise<SyncProductsResult>`
  - Endpoint `GET /api/products`, `POST /api/products/sync`
  - Auto stock decrement di `syncTransactions` (`apps/api/src/services/transactions.service.ts`)

- [ ] **Step 1: Add Drizzle schema `apps/api/src/db/schema/products.ts`, export in `index.ts`, generate & apply migration**

Definisikan tabel `products`:

- `id: uuid("id").primaryKey()`
- `name: varchar("name", { length: 120 }).notNull()`
- `price: integer("price").notNull()`
- `stock: integer("stock")`
- `deletedAt: timestamp("deleted_at", { withTimezone: true })`
- `updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()`
- `createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()`
- `updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" })`
- Index `products_updated_idx` pada `updatedAt` dan `products_name_idx` pada `name`.
  Jalankan `pnpm db:generate`, periksa SQL hasil generate, lalu jalankan `pnpm db:migrate`.

- [ ] **Step 2: Write failing integration tests in `apps/api/src/test/products.test.ts`**

Tulis test yang memverifikasi:

1. `GET /api/products` & `POST /api/products/sync` mengembalikan `401` tanpa sesi dan `403` untuk origin tidak tepercaya.
2. `user` (kasir) mendapat `403 FORBIDDEN` pada `POST /api/products/sync`, tetapi `200` pada `GET /api/products`.
3. `admin` dapat membuat, mengubah, dan soft-delete (`deletedAt`) produk via `POST /api/products/sync`, lalu `GET /api/products` (termasuk `?since=`) mengembalikannya untuk kasir.
4. **LWW:** kirim update dengan `updatedAt` lebih lama dari yang tersimpan di server — server tetap mempertahankan data yang lebih baru dan tetap mengembalikan ID di `accepted` agar klien tidak macet retry.
5. **Auto stock decrement:** `POST /api/transactions/sync` untuk transaksi **baru** mengurangi `products.stock` (dan berhenti di `0` via `GREATEST(0, stock - qty)` saat stok kurang; produk dengan `stock: null` tetap `null`); mengirim ulang transaksi yang sama (`duplicates`) **tidak** mengurangi stok lagi.

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/products.test.ts` (atau jalankan via test runner ber-PG seperti di root)
Expected: FAIL (route `/api/products` belum ada / 404).

- [ ] **Step 4: Implement `products.service.ts`, `products.routes.ts`, register in `routes/index.ts`, and add stock decrement in `transactions.service.ts`**

- `listProducts({ since })`: select dari `products`, filter `gte(products.updatedAt, new Date(since))` bila `since` ada, urutkan `asc(products.name), asc(products.id)`.
- `syncProducts(userId, { products: items })`: di dalam `db.transaction`, deduplikasi `items` berdasarkan `id` (ambil `updatedAt` terbaru jika ada duplikat dalam satu batch), lalu upsert memakai `onConflictDoUpdate` dengan kondisi `where: sql\`${products.updatedAt} <= excluded.updated_at\``(LWW); kembalikan`{ accepted: uniqueItems.map((p) => p.id) }`.
- `products.routes.ts`: `requireAuth`, `requireTrustedOrigin`; `GET /` memanggil `listProducts`; `POST /sync` dijaga `requirePermission({ products: ["manage"] })` + `jsonBody` memanggil `syncProducts`.
- `transactions.service.ts`: setelah `insert(transactionItems)` untuk transaksi di `acceptedSet`, kumpulkan `qtyByProductId = new Map<string, number>()` dari item transaksi yang baru diterima (yang `productId !== null`), lalu untuk setiap `[productId, qty]` jalankan update pada `products` dengan `sql\`GREATEST(0, ${products.stock} - ${qty})\``dan`updatedAt: new Date()`di mana`and(eq(products.id, productId), isNotNull(products.stock))`.

- [ ] **Step 5: Run API tests**

Run: `pnpm --filter @starter/api run typecheck` dan jalankan test API (termasuk `products.test.ts` & `transactions.test.ts` lewat `pnpm test` atau runner PG disposable).
Expected: PASS seluruh test `@starter/api`.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/db/schema apps/api/drizzle apps/api/src/services/products.service.ts apps/api/src/routes/products.routes.ts apps/api/src/routes/index.ts apps/api/src/services/transactions.service.ts apps/api/src/test/products.test.ts
git commit -m "feat(api): add product catalog sync endpoints and automatic stock decrement on transaction sync"
```

---

### Task 3: Cross-Account Admin Reports & CSV Export Endpoints

**Files:**

- Modify: `apps/api/src/services/reports.service.ts`
- Modify: `apps/api/src/routes/admin.routes.ts`
- Modify: `apps/api/src/test/reports.test.ts`

**Interfaces:**

- Consumes: `adminDailyReportQuerySchema`, `adminPeriodReportQuerySchema`, `formatTransactionsCsv(..., includeCashier)`
- Produces:
  - `getAnyDailyReport(query: AdminDailyReportQueryInput): Promise<DailyReportDto>`
  - `getAnyPeriodReport(query: AdminPeriodReportQueryInput): Promise<PeriodReportDto>`
  - `exportAnyTransactionsCsv(query: AdminPeriodReportQueryInput): Promise<string>`
  - Endpoint `GET /api/admin/reports/daily`, `GET /api/admin/reports/summary`, `GET /api/admin/reports/export`

- [ ] **Step 1: Write failing tests in `apps/api/src/test/reports.test.ts`**

Tambahkan suite `Admin multi-kasir reports`:

1. `401` tanpa sesi dan `403 FORBIDDEN` jika dipanggil oleh role `user` (kasir) untuk ketiga endpoint `/api/admin/reports/{daily,summary,export}`.
2. Untuk `admin`:
   - `GET /api/admin/reports/daily` menggabungkan transaksi dari dua akun kasir berbeda dan mengisi `cashierName` pada setiap transaksi.
   - `GET /api/admin/reports/summary` menggabungkan omzet seluruh kasir, mengembalikan `cashierBreakdown` terurut omzet tertinggi, dan mendukung filter `?cashierId=...`.
   - `GET /api/admin/reports/export` mengembalikan CSV dengan header `no_receipt,cashier,sold_at,total,amount_paid,change,items` dan menyertakan nama kasir.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- apps/api/src/test/reports.test.ts` (atau via API test runner)
Expected: FAIL (endpoint `/api/admin/reports/*` belum ada / 404).

- [ ] **Step 3: Implement `getAnyDailyReport`, `getAnyPeriodReport`, `exportAnyTransactionsCsv` and register routes in `admin.routes.ts`**

- Ekstrak helper internal di `reports.service.ts` agar fungsi milik sendiri (`getDailyReport`, `getPeriodReport`, `exportTransactionsCsv`) dan fungsi lintas akun (`getAnyDailyReport`, `getAnyPeriodReport`, `exportAnyTransactionsCsv`) berbagi logika agregasi tanpa duplikasi:
  - Query transaksi melakukan `leftJoin(user, eq(transactions.userId, user.id))` untuk mengambil `cashierName: user.name` & `userId: transactions.userId`.
  - `getDailyReport` / `getPeriodReport` / `exportTransactionsCsv` tetap memfilter `eq(transactions.userId, userId)` dan menjaga bentuk output Fase 2A (tanpa kolom `cashier` di CSV default).
  - `getAny*` opsional memfilter `eq(transactions.userId, query.cashierId)` bila `cashierId` diberikan, mengisi `cashierName` pada `TransactionDto`, menghitung `cashierBreakdown` (urut `totalOmzet` desc, `transactionCount` desc, `name` asc) pada `getAnyPeriodReport`, dan memanggil `formatTransactionsCsv(..., true, true)` pada `exportAnyTransactionsCsv`.
- Di `admin.routes.ts`: tambah 3 route `GET /reports/daily`, `GET /reports/summary`, `GET /reports/export` di belakang `requirePermission({ reports: ["read-any"] })`.

- [ ] **Step 4: Run API tests and typecheck**

Run: `pnpm --filter @starter/api run typecheck` dan jalankan seluruh suite `@starter/api`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/reports.service.ts apps/api/src/routes/admin.routes.ts apps/api/src/test/reports.test.ts
git commit -m "feat(api): add admin multi-kasir daily, period, and CSV export endpoints"
```

---

### Task 4: Mobile SQLite v3 Migration, Offline Product Store, & Sync Engine

**Files:**

- Modify: `apps/mobile/src/lib/db.ts`
- Modify: `apps/mobile/src/features/products/store.ts`
- Create: `apps/mobile/src/features/products/api.ts`
- Modify: `apps/mobile/src/features/products/queries.ts`
- Modify: `apps/mobile/src/features/products/hooks.ts`
- Modify: `apps/mobile/src/features/sync/sync.ts`
- Modify: `apps/mobile/src/features/sync/store.ts`
- Modify: `apps/mobile/src/features/sync/hooks.ts`
- Modify: `apps/mobile/src/features/sync/components/sync-status.tsx`
- Modify: `apps/mobile/src/app/_layout.tsx`
- Create: `apps/mobile/src/test/product-store.test.ts`
- Modify: `apps/mobile/src/test/sync-engine.test.ts`

**Interfaces:**

- Consumes: `GET /api/products`, `POST /api/products/sync`, `SyncProductItemInput`, `ProductDto`, `roleHasPermission`
- Produces:
  - SQLite `DATABASE_VERSION = 3` (`products.sync_status`, `products.deleted_at`)
  - `listPendingProducts(): Promise<SyncProductItemInput[]>`, `markProductsSynced(ids: string[]): Promise<void>`, `applyServerCatalog(items: ProductDto[]): Promise<void>`, `countPendingProducts(): Promise<number>` di `apps/mobile/src/features/products/store.ts`
  - `fetchServerCatalog(signal?: AbortSignal): Promise<ProductDto[]>`, `pushProductsBatch(products: SyncProductItemInput[], signal?: AbortSignal): Promise<SyncProductsResult>` di `apps/mobile/src/features/products/api.ts`
  - `refreshCatalog(): Promise<void>` di `apps/mobile/src/features/products/queries.ts`
  - `runSync(userId: string, options?: { force?: boolean; rerunIfActive?: boolean; canManageProducts?: boolean; onBatchSynced?: () => void }): Promise<SyncRunResult>`

- [ ] **Step 1: Write failing tests in `apps/mobile/src/test/product-store.test.ts` and `apps/mobile/src/test/sync-engine.test.ts`**

- `product-store.test.ts`:
  - `migrateDb` dari v2 → v3 menambahkan kolom `sync_status` & `deleted_at` pada `products`.
  - `listProducts` memfilter `deleted_at IS NULL`; `createProduct` & `updateProduct` menyetel `sync_status = 'pending'`; `deleteProduct` menyetel `deleted_at` & `sync_status = 'pending'`.
  - `applyServerCatalog` melakukan upsert untuk baris server aktif, menghapus baris lokal yang `deletedAt !== null`, dan **tidak menimpa** baris lokal yang masih `sync_status = 'pending'`.
- `sync-engine.test.ts`:
  - Ketika `canManageProducts: true` (`admin`), `runSync` memanggil push transaksi → push pending produk (`pushProductsBatch`) → `markProductsSynced` → pull katalog (`fetchServerCatalog`) → `applyServerCatalog`.
  - Ketika `canManageProducts: false` (`user`/kasir), `runSync` **tidak** memanggil `pushProductsBatch` (sehingga tidak pernah memicu 403 walau ada baris lokal `pending`), tetapi tetap menarik `fetchServerCatalog` → `applyServerCatalog`.
  - Jika push transaksi gagal dengan `401` atau transient error, product sync tidak dilanjutkan.

- [ ] **Step 2: Run mobile tests to verify failure**

Run: `pnpm --filter @starter/mobile test -- product-store sync-engine`
Expected: FAIL.

- [ ] **Step 3: Implement SQLite v3 migration, product store/api/queries/hooks, and sync orchestration**

- `db.ts`: naikkan `DATABASE_VERSION = 3`; pada `version < 3` jalankan `ALTER TABLE products ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'; ALTER TABLE products ADD COLUMN deleted_at TEXT; CREATE INDEX IF NOT EXISTS idx_products_sync_status ON products (sync_status); PRAGMA user_version = 3;`.
- `products/store.ts`:
  - Tambah `syncStatus?: "pending" | "synced"` (opsional) di `Product`; `listProducts` hanya membaca `deleted_at IS NULL`.
  - `createProduct` & `updateProduct` menulis `sync_status = 'pending'`, `deleted_at = NULL`.
  - `deleteProduct` melakukan soft-delete `UPDATE products SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?`.
  - Tambah `countPendingProducts()`, `listPendingProducts(limit = 100)`, `markProductsSynced(ids)` (set `sync_status = 'synced'` dan `DELETE FROM products WHERE deleted_at IS NOT NULL AND sync_status = 'synced'`), dan `applyServerCatalog(items)` dalam `withExclusiveTransactionAsync`.
- `products/api.ts`: `fetchServerCatalog` (`GET /api/products`) & `pushProductsBatch` (`POST /api/products/sync`).
- `products/queries.ts`: `refreshCatalog()` memanggil `fetchServerCatalog()` dan `applyServerCatalog()` (aman gagal saat offline? Lempar error hanya bila dipanggil eksplisit oleh refresh; pada `runSync` ditangani sebagai transient/auth error sesuai pola `runSync`).
- `products/hooks.ts`: mutasi `useCreateProduct`, `useUpdateProduct`, `useDeleteProduct` memicu `triggerSync` (dengan `canManageProducts: true`) secara non-blocking setelah `onSuccess`, dan `useProducts` mendukung pull-to-refresh yang menarik server catalog saat online.
- `sync/sync.ts` & `sync/hooks.ts` & `_layout.tsx`:
  - `useAutoSync(enabled, userId, canManageProducts)` meneruskan `canManageProducts = roleHasPermission(session?.user.role, { products: ["manage"] })`.
  - `runSync` menjalankan: (1) loop push transaksi pending → (2) jika `canManageProducts`, loop push pending produk (`listPendingProducts` → `pushProductsBatch` → `markProductsSynced`) → (3) pull katalog (`fetchServerCatalog` → `applyServerCatalog`) + panggil `onBatchSynced` sehingga query produk & laporan otomatis ter-refresh.
  - `useSyncStatus()` menjumlahkan `pendingCount` transaksi + `pendingProducts` (khusus `canManageProducts`) sehingga `SyncStatusBanner` menampilkan jumlah antrean yang akurat.

- [ ] **Step 4: Run mobile tests and typecheck**

Run: `pnpm --filter @starter/mobile run typecheck; pnpm --filter @starter/mobile test`
Expected: PASS seluruh test suite `@starter/mobile`.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/lib/db.ts apps/mobile/src/features/products apps/mobile/src/features/sync apps/mobile/src/app/_layout.tsx apps/mobile/src/test/product-store.test.ts apps/mobile/src/test/sync-engine.test.ts
git commit -m "feat(mobile): add offline-first product sync and catalog pull in sync engine"
```

---

### Task 5: Mobile Multi-Kasir UI (Home, Read-Only Produk, Laporan Semua Kasir, & Admin Kelola Kasir)

**Files:**

- Modify: `apps/mobile/src/app/index.tsx`
- Modify: `apps/mobile/src/app/produk.tsx`
- Modify: `apps/mobile/src/features/products/components/product-item.tsx`
- Modify: `apps/mobile/src/features/reports/api.ts`
- Modify: `apps/mobile/src/features/reports/store.ts`
- Modify: `apps/mobile/src/features/reports/queries.ts`
- Modify: `apps/mobile/src/features/reports/hooks.ts`
- Modify: `apps/mobile/src/app/laporan.tsx`
- Modify: `apps/mobile/src/app/admin.tsx`
- Create: `apps/mobile/src/features/admin/users.ts` (atau hook di `apps/mobile/src/features/admin/hooks.ts`)
- Modify: `apps/mobile/src/test/laporan-screen.test.tsx`
- Create: `apps/mobile/src/test/produk-screen.test.tsx`

**Interfaces:**

- Consumes: `roleHasPermission`, `/api/admin/reports/*`, `authClient.admin.listUsers`, `authClient.admin.setRole`, `refreshCatalog`
- Produces:
  - `ReportScope = "mine" | "all"` pada `reports/api.ts`, `reports/queries.ts`, `reports/hooks.ts`, dan UI toggle di `laporan.tsx`
  - Read-only mode di `produk.tsx` & `product-item.tsx` untuk `user`
  - Seksi **Kelola Kasir** di `admin.tsx` untuk `admin`

- [ ] **Step 1: Write failing UI & report scope tests (`produk-screen.test.tsx`, `laporan-screen.test.tsx`, `report-period.test.ts`)**

- `produk-screen.test.tsx`:
  - Saat `role === "user"` (Kasir), tombol `add-product-toggle`, tombol ubah, dan tombol hapus **tidak** dirender, dan teks info mode lihat saja tampil (`produk-readonly-notice`).
  - Saat `role === "admin"` (Pemilik), tombol `add-product-toggle`, ubah, dan hapus dirender.
- `laporan-screen.test.tsx`:
  - Saat `role === "user"`, toggle `scope-mine` / `scope-all` **tidak** tampil.
  - Saat `role === "admin"`, toggle `scope-mine` / `scope-all` tampil, menekan `scope-all` memanggil hook/export dengan `scope: "all"`, dan kartu **Per Kasir** tampil di mode Periode.
- `report-period.test.ts`:
  - `loadMergedPeriodReport("week", "user-1", { scope: "all" })` memanggil `fetchPeriodReport(..., "all")` dan saat fallback offline membaca transaksi lokal lintas user pada perangkat.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm --filter @starter/mobile test -- produk-screen laporan-screen report-period`
Expected: FAIL.

- [ ] **Step 3: Implement UI RBAC, multi-kasir reports, and Admin Kelola Kasir**

- `apps/mobile/src/app/index.tsx`: tampilkan label role (`Pemilik` vs `Kasir`), perbarui deskripsi menu `Produk` untuk Kasir (`"Lihat daftar harga dan stok barang."`), dan buka kartu Admin (`"Kelola kasir, laporan toko, dan catatan."` → `/admin`) untuk `admin`.
- `apps/mobile/src/app/produk.tsx` & `product-item.tsx`: cek `roleHasPermission(session?.user.role, { products: ["manage"] })`; sembunyikan form/tombol tambah-ubah-hapus untuk `user`, tampilkan banner read-only (`testID="produk-readonly-notice"`), dan pada `RefreshControl.onRefresh` coba `refreshCatalog()` (diam saat offline) lalu `products.refetch()`.
- `apps/mobile/src/features/reports/{api,store,queries,hooks}.ts` & `laporan.tsx`:
  - Tambah `ReportScope = "mine" | "all"` pada `fetchDailyReport`, `fetchPeriodReport`, `fetchPeriodCsv`, `loadMergedDailyReport`, `loadMergedPeriodReport`, `exportPeriodReport`, `useDailyReport`, `usePeriodReport`.
  - Di `store.ts`: dukung `{ allUsers?: boolean }` agar offline fallback untuk `scope === "all"` membaca seluruh transaksi di perangkat.
  - Di `laporan.tsx`: tampilkan segmented toggle `Saya Saja | Semua Kasir` (`testID="scope-mine"`, `testID="scope-all"`) jika `roleHasPermission(session?.user.role, { reports: ["read-any"] })`, tampilkan `item.cashierName` pada baris transaksi saat `scope === "all"`, dan tampilkan kartu `Per Kasir` (`cashierBreakdown`) di `PeriodView`.
- `apps/mobile/src/features/admin/hooks.ts` & `apps/mobile/src/app/admin.tsx`:
  - Tambah `useAdminUsers()` (`authClient.admin.listUsers({ query: { limit: 100 } })`) dan `useSetUserRole()` (`authClient.admin.setRole({ userId, role })`), lalu invalidate query users.
  - Di `admin.tsx`: tampilkan seksi **Kelola Kasir** dengan daftar nama, email, badge role (`Pemilik` / `Kasir`), dan tombol ganti role (disabled untuk diri sendiri agar admin tidak sengaja menurunkan dirinya sendiri tanpa sengaja).

- [ ] **Step 4: Run full verification (lint, typecheck, build, doctor, tests)**

Run:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm --filter @starter/mobile test`
- `pnpm test` (verifikasi `@starter/api` + `@starter/mobile`)
- `pnpm build`
- `pnpm run doctor`
  Expected: Semua lint, typecheck, build, doctor, test API, dan test mobile PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src
git commit -m "feat(mobile): add multi-kasir RBAC UI, shared catalog view, and all-cashier reports"
```
