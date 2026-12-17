# Design Doc — Sinkronisasi Transaksi (Fase 1.1)

## Intent & Why

Fase 1 sudah membuat kasir berfungsi penuh secara offline-first di SQLite (`apps/mobile/src/lib/db.ts`). Risiko saat ini: semua transaksi penjualan hanya ada di perangkat, sehingga jika HP rusak, hilang, atau data aplikasi terhapus, riwayat omzet ikut hilang.

Fase 1.1 menambahkan sinkronisasi transaksi penjualan ke server PostgreSQL via Express API (US-5 di `docs/PRD-kasir.md`), sambil menjaga alur kasir tetap 100% offline-first.

## Goals, Non-Goals & Anti-Goals

**Goals**

- Setiap transaksi baru tersimpan di SQLite lokal dengan `sync_status = 'pending'`.
- Saat perangkat online dan user login, transaksi `pending` otomatis dikirim ke API dalam batch, dan hanya berubah menjadi `synced` setelah server mengakui (`accepted` atau `duplicates`).
- Endpoint server idempoten berdasarkan `id` (UUID transaksi dari client) sehingga retry tidak pernah menggandakan omzet.
- Retry otomatis dengan exponential backoff saat gagal kirim; kegagalan jaringan atau server **tidak pernah** menghapus data lokal.
- Indikator status sync tampil di Home (`index.tsx`) dan Laporan (`laporan.tsx`): `"Menunggu sync (n)"` + tombol sync manual atau `"Tersinkron"`, plus penanda kecil `"Pending"` pada baris transaksi yang belum tersinkron di Laporan.

**Non-Goals**

- Tidak ada sinkronisasi katalog produk (produk tetap lokal di SQLite).
- Tidak ada endpoint laporan server (layar Laporan tetap membaca dari SQLite lokal).
- Tidak ada multi-kasir / RBAC baru (semua transaksi milik akun yang login).

**Anti-Goals**

- Memblokir layar kasir saat checkout ketika jaringan lambat atau offline.
- Menulis atau menimpa transaksi milik user lain ketika terjadi tabrakan UUID.

## Constraints

- **Monorepo starter**: Express 5 + Drizzle/PostgreSQL (`apps/api`), Expo SDK 58 + Expo Router + NativeWind + TanStack Query + `expo-sqlite` (`apps/mobile`), shared Zod & DTO (`packages/shared`).
- **Keamanan API**: Semua route transaksi dipasang di belakang `requireAuth` dan `requireTrustedOrigin` (`expo-origin` / origin tepercaya), memakai `jsonBody` (batas 100 kB), validasi Zod ketat (`.strict()`, tanpa `userId` dari client), dan filter `userId` dari session terverifikasi di SQL.
- **Uang**: Integer rupiah di DB, validator, dan API; tidak boleh float.
- **SQLite upgrade aman**: Perangkat yang sudah menjalankan Fase 1 memiliki `PRAGMA user_version = 1`. Migrasi ke `user_version = 2` harus menggunakan `ALTER TABLE` agar transaksi lama tetap utuh (default `'pending'`).

## Approaches

1. **Sync transaksi saja (dipilih)** — Server hanya menyimpan `transactions` dan `transaction_items` milik user; client mengirim batch `pending` dan menandai `synced` berdasarkan respons server. Laporan & produk tetap lokal. Paling sederhana, bebas konflik katalog dua arah, memenuhi semua acceptance criteria US-5.
2. Full v1.1 (CRUD produk + sync 2 arah + laporan server) — ditolak karena berisiko menimpa produk offline dan menduplikasi logika laporan.
3. Push produk satu arah — ditolak karena tidak dibutuhkan untuk mengamankan data penjualan.

## Decisions

### 1. Skema PostgreSQL (`apps/api/src/db/schema/transactions.ts`)

- `transactions`:
  - `id`: `uuid("id").primaryKey()` (UUID dari client, wajib diisi client).
  - `userId`: `text("user_id").notNull().references(() => user.id, { onDelete: "cascade" })`.
  - `noReceipt`: `varchar("no_receipt", { length: 40 }).notNull()`.
  - `total`: `integer("total").notNull()`.
  - `amountPaid`: `integer("amount_paid").notNull()`.
  - `change`: `integer("change").notNull()`.
  - `soldAt`: `timestamp("sold_at", { withTimezone: true }).notNull()`.
  - `createdAt`: `timestamp("created_at", { withTimezone: true }).defaultNow().notNull()`.
  - Index: `(userId, soldAt DESC, id DESC)` untuk listing. _(Keputusan desain: tidak memakai unique index pada `(userId, noReceipt)` agar dua perangkat di akun yang sama pada milidetik sama tidak memicu error 500 `23505`; `id` UUID client adalah satu-satunya kunci idempoten.)_
- `transactionItems`:
  - `id`: `uuid("id").defaultRandom().primaryKey()`.
  - `transactionId`: `uuid("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" })`.
  - `productId`: `uuid("product_id")` (nullable, tanpa FK karena produk tidak disinkronkan).
  - `productName`: `varchar("product_name", { length: 120 }).notNull()`.
  - `price`: `integer("price").notNull()`.
  - `qty`: `integer("qty").notNull()`.
- Export keduanya dari `apps/api/src/db/schema/index.ts`, generate + jalankan migrasi Drizzle (`pnpm db:generate`, `pnpm db:migrate`).

### 2. Kontrak Bersama (`packages/shared`)

- `packages/shared/src/validators/transactions.ts` (diekspor via `package.json` `./validators/transactions`):
  - `syncTransactionItemSchema`: `.strict()` — `{ productId: uuid.nullable(), productName: trim 1..120, price: int > 0, qty: int > 0 }`.
  - `syncTransactionSchema`: `.strict()` — `{ id: uuid, noReceipt: trim 1..40, total: int > 0, amountPaid: int >= 0, change: int >= 0, soldAt: iso datetime, items: array(1..100) }`, dengan `.refine` memverifikasi `total === sum(price * qty)`, `amountPaid >= total`, dan `change === amountPaid - total`.
  - `syncTransactionsSchema`: `.strict()` — `{ transactions: array(syncTransactionSchema).min(1).max(25) }` (batas 25 per batch agar payload selalu jauh di bawah cap 100 kB `jsonBody`).
  - `listTransactionsSchema`: `{ limit: 1..100 (default 20), offset: 0..1_000_000 (default 0) }`.
- `packages/shared/src/types/api.ts`:
  - `TransactionItemDto`, `TransactionDto`, `SyncTransactionsResult` (`{ accepted: string[]; duplicates: string[] }`).

### 3. API Service & Routes (`apps/api/src`)

- `services/transactions.service.ts`:
  - `syncTransactions(userId, input)` dijalankan dalam `db.transaction`:
    1. Insert ke `transactions` dengan `onConflictDoNothing({ target: transactions.id })` dan `.returning({ id: transactions.id })` → kumpulan `accepted`.
    2. Insert `transactionItems` **hanya** untuk transaksi yang masuk `accepted` (agar retry tidak menduplikasi item).
    3. Untuk `id` yang tidak masuk `accepted` (konflik PK `id`), cek mana yang sudah ada di `transactions` dengan `userId` yang sama → masukkan ke `duplicates`.
    4. Jika ada `id` yang konflik PK tapi milik `userId` lain, **tidak** dimasukkan ke `accepted` maupun `duplicates` (dan tidak membocorkan info apa pun; UUID tersebut tidak diakui untuk akun pemanggil).
  - `listTransactions(userId, { limit, offset })`: list terpaginasi milik `userId` (beserta itemnya), untuk verifikasi HTTP di test dan kesiapan v2.0.
- `routes/transactions.routes.ts`:
  - `router.use(requireAuth, requireTrustedOrigin)`.
  - `POST /sync` (`jsonBody`): validasi `syncTransactionsSchema`, panggil `syncTransactions(userId, input)`, balas `200 { data: { accepted, duplicates } }`.
  - `GET /`: validasi `listTransactionsSchema`, panggil `listTransactions(userId, query)`, balas `200 { data, meta }`.
  - Daftarkan di `routes/index.ts` sebagai `/transactions`.

### 4. SQLite Migrasi v2 & Sync Engine (`apps/mobile`)

- `src/lib/db.ts`:
  - `DATABASE_VERSION = 2`.
  - Migrasi bertahap berdasarkan `user_version`:
    - `v < 1`: buat tabel awal (`products`, `transactions`, `transaction_items`), set `user_version = 1`.
    - `v < 2`: jalankan `ALTER TABLE transactions ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'; ALTER TABLE transactions ADD COLUMN user_id TEXT; CREATE INDEX IF NOT EXISTS idx_transactions_sync_status ON transactions (sync_status); PRAGMA user_version = 2;`.
  - Bungkus migrasi dalam `withExclusiveTransactionAsync` agar atomik.
- `src/features/kasir/store.ts`:
  - `saveTransaction` eksplisit menulis `sync_status = 'pending'` dan `user_id` dari session aktif (bila ada). _(Keputusan desain: mengikat transaksi baru ke `user_id` agar jika ada pergantian akun di perangkat yang sama, transaksi pending milik Akun A tidak ikut terkirim ke akun Akun B. Transaksi lama Fase 1 dengan `user_id IS NULL` tetap di-sync oleh akun yang sedang login.)_
- `src/features/reports/report.ts` & `store.ts`:
  - Ikut baca `sync_status` (`"pending" | "synced"`) agar layar Laporan bisa menampilkan penanda `"Pending"` pada baris yang belum tersinkron.
- `src/features/sync/`:
  - `store.ts`: `listPendingTransactions(userId, limit = 25)` (filter `sync_status = 'pending' AND (user_id = ? OR user_id IS NULL)`), `markTransactionsSynced(ids)`, `countPendingTransactions(userId)`.
  - `api.ts`: `pushTransactionsBatch(transactions)` via `apiFetch("/api/transactions/sync", { method: "POST", body: { transactions } })`.
  - `sync.ts`: engine singleton (`runSync(userId)`) dengan:
    - Mutex/lock promise agar tidak terjadi dua proses sync paralel.
    - Loop batch (maks 25 per request) sampai habis atau gagal.
    - Hanya menandai `synced` untuk ID di `accepted` + `duplicates`.
    - _(Keputusan desain anti-loop)_: jika respons `200` tidak mengakui satu pun ID yang dikirim (`accepted.length + duplicates.length === 0`) atau masih menyisakan ID tak diakui di batch itu, hentikan loop segera dan set `lastError` (jangan tight-loop). Jika terjadi error `4xx` selain `401` (mis. `422`), hentikan retry otomatis sampai user memicu sync manual atau ada transaksi baru; untuk network/`5xx`, gunakan exponential backoff (`5s → 15s → 45s → 120s max`). Untuk `401`, hentikan retry dan biarkan handler `queryClient` menyegarkan session. Data lokal tidak pernah dihapus saat gagal.
  - `hooks.ts`:
    - `usePendingSyncCount()`: `useQuery` membaca SQLite dengan `networkMode: "offlineFirst"`.
    - `useSyncStatus()`: menggabungkan `pendingCount`, `isSyncing`, `lastError`, `syncNow()`.
    - `useAutoSync(enabled)`: memicu `runSync()` saat user login & app aktif, saat `Network` berubah menjadi online, dan saat timer backoff jatuh tempo.
- `src/features/kasir/hooks.ts`:
  - Setelah `useCheckout()` berhasil menyimpan ke SQLite, invalidate `syncKeys.all` dan panggil `triggerSync()` di background (fire-and-forget, tidak memblokir UI kasir).
- `src/app/_layout.tsx`:
  - Jalankan `useAutoSync(signedIn)` di dalam wrapper saat user sudah login.
- `src/app/index.tsx` & `src/app/laporan.tsx`:
  - Tampilkan komponen kecil `SyncStatusBanner` (di `src/features/sync/components/sync-status.tsx`):
    - `pendingCount > 0` → `"Menunggu sync (n)"` + tombol `"Sync"` (atau `"Menyinkronkan…"`), plus pesan error ringkas jika ada kegagalan terakhir.
    - `pendingCount === 0` → `"Tersinkron"`.

## Left to the Builder

- Rincian copy teks kecil (label icon/accessibilityLabel), penataan class Tailwind untuk `SyncStatusBanner`, serta struktur test di `apps/api/src/test/transactions.test.ts` (auth 401, origin 403, validasi 422, idempoten kirim 2× = 1 baris + items tidak dobel, isolasi lintas akun) dan unit test `apps/mobile/src/test/` untuk sync store/engine.
