# Sinkronisasi Transaksi (Fase 1.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sinkronkan transaksi penjualan lokal SQLite ke server PostgreSQL secara otomatis dan idempoten saat online, lengkap dengan indikator status di Home dan Laporan.

**Architecture:** Express 5 + Drizzle menyimpan `transactions` dan `transaction_items` per `userId` dengan endpoint batch idempoten (`POST /api/transactions/sync`). Di sisi mobile, SQLite bermigrasi ke `user_version = 2` (menambah `sync_status` & `user_id`), sementara engine sync mengirim batch maks 25 transaksi dengan lock single-flight, exponential backoff untuk gangguan sementara, dan penghentian otomatis untuk penolakan permanen.

**Tech Stack:** TypeScript, Zod 4, Drizzle ORM + PostgreSQL, Express 5, Expo SDK 58 (`expo-sqlite`, `expo-network`), TanStack Query, NativeWind, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-07-sync-transaksi-design.md`

## Global Constraints

- Express 5 + Drizzle PostgreSQL (`pgTable`, `timestamp` dengan `withTimezone: true`, query async); tidak boleh mengubah tabel inti Better Auth.
- Semua endpoint API berada di belakang `requireAuth` dan `requireTrustedOrigin`; mutasi memakai `jsonBody` (cap 100 kB); `userId` selalu diambil dari `getAuth(req).user.id`, tidak pernah dari payload client.
- Nominal uang selalu integer rupiah (bukan float) di SQLite, PostgreSQL, validator Zod, dan DTO API.
- Kontrak Zod ketat (`.strict()`), batch sync dibatasi maksimal 25 transaksi per request agar aman di bawah 100 kB.
- Migrasi SQLite `user_version = 1 → 2` wajib mempertahankan transaksi Fase 1 (`ALTER TABLE`, default `'pending'`, tanpa hapus data).
- Kegagalan sync (jaringan/server/`4xx`) **tidak pernah** menghapus data transaksi lokal.
- Pengujian API memakai `pnpm test` dari root repo (menyediakan `STARTER_TEST_RUN` & PostgreSQL disposable); pengujian mobile bisa langsung `pnpm --filter @starter/mobile test`.

## Review Focus

1. **Multi-user di satu perangkat (account switching)**: Transaksi offline milik User A tidak boleh ter-upload ke akun User B saat berganti akun, sementara transaksi lama Fase 1 (`user_id IS NULL`) tetap ikut tersinkron untuk akun aktif — diuji di Task 4 (`sync-store.test.ts`).
2. **Konflik `(userId, noReceipt)` pada milidetik sama dari dua perangkat**: Nomor struk tidak dibuat unique di PostgreSQL sehingga hanya `id` UUID yang jadi kunci idempoten dan batch tidak pernah crash `23505` — diuji di Task 3 (`transactions.test.ts`).
3. **Tabrakan UUID lintas akun & respons parsial/kosong**: Jika server tidak mengakui suatu UUID milik akun lain (tidak masuk `accepted` maupun `duplicates`), server tidak membocorkan baris akun lain dan client berhenti looping tanpa tight-loop — diuji di Task 3 (`transactions.test.ts`) dan Task 5 (`sync-engine.test.ts`).
4. **Ketidaksesuaian total/kembalian pada payload API**: Server menolak `total !== Σ(price * qty)`, `amountPaid < total`, atau `change !== amountPaid - total` dengan `422 VALIDATION_ERROR` — diuji di Task 1 (`transactions-validator.test.ts`) dan Task 3 (`transactions.test.ts`).
5. **Retry idempoten tidak menggandakan `transaction_items`**: Mengirim batch yang sama 2× menghasilkan tepat 1 baris transaksi dan 1 set item di PostgreSQL, serta mengembalikan UUID di `duplicates` pada kiriman kedua — diuji di Task 3 (`transactions.test.ts`).

---

## File Structure

- `packages/shared/src/validators/transactions.ts` — Skema Zod `syncTransactionItemSchema`, `syncTransactionSchema`, `syncTransactionsSchema`, `listTransactionsSchema`.
- `packages/shared/src/types/api.ts` — DTO `TransactionItemDto`, `TransactionDto`, `SyncTransactionsResult`.
- `packages/shared/package.json` — Subpath export `./validators/transactions`.
- `apps/api/src/db/schema/transactions.ts` — Tabel Drizzle `transactions` & `transactionItems`.
- `apps/api/src/db/schema/index.ts` — Re-export schema transaksi.
- `apps/api/drizzle/*` — Migrasi SQL + metadata yang di-generate Drizzle Kit.
- `apps/api/src/services/transactions.service.ts` — `syncTransactions` dan `listTransactions`.
- `apps/api/src/routes/transactions.routes.ts` — Router `/api/transactions` (`POST /sync`, `GET /`).
- `apps/api/src/routes/index.ts` — Mount `/transactions`.
- `apps/api/src/test/transactions-validator.test.ts` — Unit test skema validasi transaksi.
- `apps/api/src/test/transactions.test.ts` — API integration test (auth, origin, validasi, idempoten, isolasi akun).
- `apps/mobile/src/lib/db.ts` — Migrasi SQLite bertahap ke `DATABASE_VERSION = 2`.
- `apps/mobile/src/features/kasir/store.ts` — Simpan `user_id` & `sync_status = 'pending'`.
- `apps/mobile/src/features/kasir/hooks.ts` — Teruskan `userId`, invalidate `syncKeys.all`, trigger sync background.
- `apps/mobile/src/features/reports/report.ts` & `store.ts` — Sertakan `sync_status` pada transaksi laporan.
- `apps/mobile/src/features/sync/store.ts` — Query/update status pending SQLite per `userId`.
- `apps/mobile/src/features/sync/api.ts` — `pushTransactionsBatch` via `apiFetch`.
- `apps/mobile/src/features/sync/sync.ts` — Engine `runSync`, mutex, backoff, anti-loop, subscription state.
- `apps/mobile/src/features/sync/hooks.ts` — `syncKeys`, `useSyncStatus`, `useAutoSync`.
- `apps/mobile/src/features/sync/components/sync-status.tsx` — `SyncStatusBanner`.
- `apps/mobile/src/app/_layout.tsx` — Jalankan `useAutoSync` saat user login.
- `apps/mobile/src/app/index.tsx` & `apps/mobile/src/app/laporan.tsx` — Tampilkan `SyncStatusBanner` & badge `"Pending"`.
- `apps/mobile/src/test/sync-store.test.ts` & `apps/mobile/src/test/sync-engine.test.ts` — Unit test SQLite migrasi/store dan sync engine.
- `apps/mobile/.maestro/kasir.yaml` — Tambah verifikasi indikator sync setelah transaksi online.

---

### Task 1: Shared Zod Contract & DTO Types (`packages/shared`)

**Files:**

- Create: `packages/shared/src/validators/transactions.ts`
- Modify: `packages/shared/src/types/api.ts`
- Modify: `packages/shared/package.json`
- Test: `apps/api/src/test/transactions-validator.test.ts`

**Interfaces:**

- Produces in `@starter/shared/validators/transactions`:
  - `syncTransactionItemSchema`, `syncTransactionSchema`, `syncTransactionsSchema`, `listTransactionsSchema`
  - Types: `SyncTransactionItemInput`, `SyncTransactionInput`, `SyncTransactionsInput`, `ListTransactionsInput`
- Produces in `@starter/shared/types`:
  - `TransactionItemDto`, `TransactionDto`, `SyncTransactionsResult`

- [ ] **Step 1: Write the failing validator unit test**

Create `apps/api/src/test/transactions-validator.test.ts` asserting:

- Valid batch with 1 transaction passes (`id` UUID, `noReceipt` `"TRX-261207-001"`, `total: 24000`, `amountPaid: 50000`, `change: 26000`, `soldAt: "2026-12-07T08:00:00.000Z"`, `items: [{ productId: uuid, productName: "Kopi", price: 12000, qty: 2 }]`).
- Rejects `total` mismatch (`total: 10000` when `12000 * 2 = 24000`), `amountPaid < total`, `change !== amountPaid - total`.
- Rejects empty `transactions: []` and `transactions` length `26` (> 25).
- Rejects unknown keys (`userId` on transaction or batch) because of `.strict()`.
- Rejects non-integer / float `price: 12000.5` or `productId: null` only if non-UUID string (allows `null`).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/transactions-validator.test.ts`
Expected: FAIL (`Cannot find module '@starter/shared/validators/transactions'`).

- [ ] **Step 3: Implement shared validators, DTOs, and package export**

1. Create `packages/shared/src/validators/transactions.ts`:
   - `syncTransactionItemSchema` (`.strict()`): `productId: z.string().uuid().nullable()`, `productName: z.string().trim().min(1).max(120)`, `price: z.number().int().positive()`, `qty: z.number().int().positive()`.
   - `syncTransactionSchema` (`.strict()`): `id: z.string().uuid()`, `noReceipt: z.string().trim().min(1).max(40)`, `total: z.number().int().positive()`, `amountPaid: z.number().int().min(0)`, `change: z.number().int().min(0)`, `soldAt: z.iso.datetime()`, `items: z.array(syncTransactionItemSchema).min(1).max(100)`, with `.superRefine` checking `total === sum(price * qty)`, `amountPaid >= total`, `change === amountPaid - total`.
   - `syncTransactionsSchema` (`.strict()`): `transactions: z.array(syncTransactionSchema).min(1).max(25)`.
   - `listTransactionsSchema` (`.strict()`): `limit: z.coerce.number().int().min(1).max(100).default(20)`, `offset: z.coerce.number().int().min(0).max(1_000_000).default(0)`.
2. Export `"./validators/transactions": "./src/validators/transactions.ts"` in `packages/shared/package.json`.
3. Add `TransactionItemDto`, `TransactionDto`, and `SyncTransactionsResult` (`{ accepted: string[]; duplicates: string[] }`) to `packages/shared/src/types/api.ts`.

- [ ] **Step 4: Run test and typecheck to verify pass**

Run: `pnpm --filter @starter/shared run typecheck` and `pnpm --filter @starter/api exec vitest run src/test/transactions-validator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/test/transactions-validator.test.ts
git commit -m "feat(shared): add transaction sync zod schemas and DTO types"
```

---

### Task 2: PostgreSQL Schema & Drizzle Migration (`apps/api`)

**Files:**

- Create: `apps/api/src/db/schema/transactions.ts`
- Modify: `apps/api/src/db/schema/index.ts`
- Create: `apps/api/drizzle/*` (generated migration + meta snapshot)

**Interfaces:**

- Produces in `apps/api/src/db/schema`: `transactions`, `transactionItems` pgTables.

- [ ] **Step 1: Define Drizzle schema in `apps/api/src/db/schema/transactions.ts`**

- `transactions` table (`pgTable("transactions", ...)`):
  - `id: uuid("id").primaryKey()` (no `defaultRandom()` — client supplies UUID)
  - `userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" })`
  - `noReceipt: varchar("no_receipt", { length: 40 }).notNull()`
  - `total: integer("total").notNull()`
  - `amountPaid: integer("amount_paid").notNull()`
  - `change: integer("change").notNull()`
  - `soldAt: timestamp("sold_at", { withTimezone: true }).notNull()`
  - `createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()`
  - Index `transactions_user_sold_id_idx` on `(table.userId, table.soldAt.desc(), table.id.desc())` (NO unique index on `noReceipt`).
- `transactionItems` table (`pgTable("transaction_items", ...)`):
  - `id: uuid("id").defaultRandom().primaryKey()`
  - `transactionId: uuid("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" })`
  - `productId: uuid("product_id")` (nullable, no FK)
  - `productName: varchar("product_name", { length: 120 }).notNull()`
  - `price: integer("price").notNull()`
  - `qty: integer("qty").notNull()`
  - Index `transaction_items_txn_idx` on `(table.transactionId)`.
- Re-export `* from "./transactions"` in `apps/api/src/db/schema/index.ts`.

- [ ] **Step 2: Generate Drizzle migration and inspect SQL**

Run: `pnpm db:generate`
Read the generated `.sql` file in `apps/api/drizzle/` and confirm it only creates `transactions` and `transaction_items` with `timestamp with time zone`, foreign keys to `user(id)` and `transactions(id)`, and no destructive changes to existing tables.

- [ ] **Step 3: Apply migration and verify typecheck**

Run: `pnpm db:migrate` and `pnpm --filter @starter/api run typecheck`
Expected: `PostgreSQL migrations applied.` and clean typecheck.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/db/schema apps/api/drizzle
git commit -m "feat(api): add transactions and transaction_items schema and migration"
```

---

### Task 3: Transactions Service & Routes (`apps/api`)

**Files:**

- Create: `apps/api/src/services/transactions.service.ts`
- Create: `apps/api/src/routes/transactions.routes.ts`
- Modify: `apps/api/src/routes/index.ts`
- Test: `apps/api/src/test/transactions.test.ts`

**Interfaces:**

- Consumes: `transactions`, `transactionItems` (Task 2); `syncTransactionsSchema`, `listTransactionsSchema` (Task 1).
- Produces:
  - `syncTransactions(userId: string, input: SyncTransactionsInput): Promise<SyncTransactionsResult>`
  - `listTransactions(userId: string, input: ListTransactionsInput): Promise<Paginated<TransactionDto>>`
  - HTTP `POST /api/transactions/sync`, `GET /api/transactions`

- [ ] **Step 1: Write the failing API integration tests**

Create `apps/api/src/test/transactions.test.ts` (following `notes.test.ts` helpers):

- Rejects unauthenticated `GET /api/transactions` and `POST /api/transactions/sync` with `401 UNAUTHORIZED` + `no-store`.
- Rejects untrusted `Origin` / missing `expo-origin` with `403 FORBIDDEN_ORIGIN`.
- Rejects invalid bodies (`{}`, `transactions: []`, `total` mismatch, unknown `userId`, `>25` items) with `422 VALIDATION_ERROR`.
- `POST /api/transactions/sync` persists transactions + items and returns `200 { data: { accepted: [id1], duplicates: [] } }`; `GET /api/transactions` returns them sorted newest `soldAt` first with `items` attached and `userId` excluded.
- Re-sending the same `id1` (plus a new `id2`) returns `{ accepted: [id2], duplicates: [id1] }` and `GET /api/transactions` still has exactly 2 transactions and 1 set of items on `id1` (idempotent).
- Two transactions with identical `noReceipt` for the same user (different `id`s) both succeed without `500`.
- Cross-account isolation: if User B submits User A's existing transaction `id`, server returns `200 { data: { accepted: [], duplicates: [] } }` (not accepted, not leaked as duplicate) and User A's row is unchanged; `GET /api/transactions` as User B returns `[]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test` (or wait — run `node scripts/test.mjs unit` / check vitest filter after registering? Running `pnpm --filter @starter/api run typecheck` or `pnpm test` from root will fail because routes don't exist yet).
Expected: FAIL (`404` on `/api/transactions/sync`).

- [ ] **Step 3: Implement `transactions.service.ts`, `transactions.routes.ts`, and mount in `routes/index.ts`**

1. In `apps/api/src/services/transactions.service.ts`:
   - `syncTransactions(userId, input)` inside `db.transaction(async (tx) => ...)`:
     - Insert `input.transactions` into `transactions` with `.onConflictDoNothing({ target: transactions.id }).returning({ id: transactions.id })`.
     - Build `acceptedSet` from returned IDs; insert `transactionItems` ONLY for transactions in `acceptedSet`.
     - For `missingIds` (not in `acceptedSet`), query `transactions` where `and(inArray(transactions.id, missingIds), eq(transactions.userId, userId))` to collect `duplicates`. Return `{ accepted, duplicates }`.
   - `listTransactions(userId, { limit, offset })`:
     - Query `transactions` (`where eq(transactions.userId, userId)`, `orderBy(desc(transactions.soldAt), desc(transactions.id))`, `limit(limit + 1)`, `offset(offset)`), fetch `transactionItems` for those IDs via `inArray(transactionItems.transactionId, ids)`, attach items, return `{ data, meta: { limit, offset, hasMore } }` without exposing `userId`.
2. In `apps/api/src/routes/transactions.routes.ts`:
   - `router.use(requireAuth, requireTrustedOrigin)`.
   - `POST /sync` with `jsonBody`, `syncTransactionsSchema.parse(req.body)`, returns `{ data: result }`.
   - `GET /` with `listTransactionsSchema.parse(req.query)`, returns `listTransactions(...)`.
3. Register `apiRouter.use("/transactions", transactionsRouter)` in `apps/api/src/routes/index.ts`.

- [ ] **Step 4: Run API tests and typecheck to verify pass**

Run: `pnpm --filter @starter/api run typecheck` and `pnpm test` (wait — let's verify all 18+ existing API tests + new transactions tests pass; note root `variant.test.mjs` is known Windows EPERM so check vitest output directly if `node scripts/test.mjs unit` runs both).
Expected: All `@starter/api` vitest files pass including `transactions.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/transactions.service.ts apps/api/src/routes/transactions.routes.ts apps/api/src/routes/index.ts apps/api/src/test/transactions.test.ts
git commit -m "feat(api): add idempotent transaction sync and listing endpoints"
```

---

### Task 4: SQLite v2 Migration, Store Ownership & Sync Store (`apps/mobile`)

**Files:**

- Modify: `apps/mobile/src/lib/db.ts`
- Modify: `apps/mobile/src/features/kasir/store.ts`
- Modify: `apps/mobile/src/features/kasir/hooks.ts`
- Modify: `apps/mobile/src/features/reports/report.ts`
- Modify: `apps/mobile/src/features/reports/store.ts`
- Create: `apps/mobile/src/features/sync/store.ts`
- Test: `apps/mobile/src/test/sync-store.test.ts`

**Interfaces:**

- Consumes: `getDb()` (`apps/mobile/src/lib/db.ts`), `SyncTransactionInput` (`@starter/shared/validators/transactions`).
- Produces:
  - `migrateDb(db: SQLite.SQLiteDatabase): Promise<void>` (exported for testing v0→v2 and v1→v2!)
  - `saveTransaction(input: CheckoutInput, userId?: string | null): Promise<Receipt>`
  - `TxnRow` with `sync_status: "pending" | "synced"`
  - In `src/features/sync/store.ts`:
    - `listPendingTransactions(userId: string, limit?: number): Promise<SyncTransactionInput[]>`
    - `markTransactionsSynced(ids: string[]): Promise<void>`
    - `countPendingTransactions(userId: string): Promise<number>`

- [ ] **Step 1: Write the failing unit tests in `apps/mobile/src/test/sync-store.test.ts`**

Mock `@/lib/db` (in-memory fake or lightweight mock SQLite adapter recording SQL/state — actually let's check if Node/Jest has a real SQLite or simple stateful mock! Wait: Node 22 built-in `node:sqlite` or a minimal in-memory fake DB implementing `execAsync`, `runAsync`, `getFirstAsync`, `getAllAsync`, `withExclusiveTransactionAsync` — wait: check Node version or write a small fake `SQLiteDatabase`! Actually let's test `migrateDb` SQL steps + `listPendingTransactions` / `markTransactionsSynced` / `countPendingTransactions` behavior):

- Asserts `migrateDb`:
  - When `user_version` is `0`, executes v1 `CREATE TABLE` DDL AND v2 `ALTER TABLE` + index + sets `user_version = 2`.
  - When `user_version` is `1`, skips `CREATE TABLE` and runs ONLY `ALTER TABLE transactions ADD COLUMN sync_status ...`, `ALTER TABLE transactions ADD COLUMN user_id ...`, index, `user_version = 2`.
  - When `user_version` is `2`, runs nothing.
- Asserts `listPendingTransactions("user-a", 25)` queries `sync_status = 'pending' AND (user_id = ? OR user_id IS NULL)` (isolating User B's pending rows while including legacy `NULL` rows) and attaches items shaped for `SyncTransactionInput`.
- Asserts `markTransactionsSynced([])` is a no-op, and `markTransactionsSynced(["id-1", "id-2"])` updates `sync_status = 'synced'` for only those IDs.

- [ ] **Step 2: Run mobile Jest test to verify it fails**

Run: `pnpm --filter @starter/mobile test src/test/sync-store.test.ts`
Expected: FAIL (`Cannot find module '@/features/sync/store'` / `migrateDb` not exported).

- [ ] **Step 3: Implement `migrateDb` v2, update `kasir` & `reports`, and create `sync/store.ts`**

1. `apps/mobile/src/lib/db.ts`:
   - Set `DATABASE_VERSION = 2`.
   - Export `async function migrateDb(db: SQLite.SQLiteDatabase)` using `withExclusiveTransactionAsync`:
     - Read `PRAGMA user_version`.
     - If `version < 1`, run v1 table creation + `PRAGMA user_version = 1`.
     - If `version < 2`, run `ALTER TABLE transactions ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'; ALTER TABLE transactions ADD COLUMN user_id TEXT; CREATE INDEX IF NOT EXISTS idx_transactions_sync_status ON transactions (sync_status); PRAGMA user_version = 2;`.
   - Call `await migrateDb(db)` inside `open()`.
2. `apps/mobile/src/features/kasir/store.ts`:
   - Update `saveTransaction(input: CheckoutInput, userId: string | null = null): Promise<Receipt>` to insert `user_id` and `sync_status = 'pending'` into `transactions`.
3. `apps/mobile/src/features/reports/report.ts` and `store.ts`:
   - Add `sync_status: "pending" | "synced"` to `TxnRow` (update `report.test.ts` fixture helper `txn(...)` with `sync_status: "pending"`).
   - Select `sync_status` in `getDailyReport`.
4. `apps/mobile/src/features/sync/store.ts`:
   - Implement `countPendingTransactions(userId: string): Promise<number>`.
   - Implement `listPendingTransactions(userId: string, limit = 25): Promise<SyncTransactionInput[]>` (groups `transaction_items` per transaction, drops rows with 0 items just in case, maps fields cleanly).
   - Implement `markTransactionsSynced(ids: string[]): Promise<void>` using parameterized `IN (?, ...)`.

- [ ] **Step 4: Run mobile tests to verify pass**

Run: `pnpm --filter @starter/mobile test`
Expected: All mobile Jest suites pass.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/lib/db.ts apps/mobile/src/features/kasir/store.ts apps/mobile/src/features/reports apps/mobile/src/features/sync/store.ts apps/mobile/src/test
git commit -m "feat(mobile): add SQLite v2 sync columns, store ownership, and sync store"
```

---

### Task 5: Sync Engine, Hooks & Auto-Sync Runner (`apps/mobile`)

**Files:**

- Create: `apps/mobile/src/features/sync/api.ts`
- Create: `apps/mobile/src/features/sync/sync.ts`
- Create: `apps/mobile/src/features/sync/hooks.ts`
- Modify: `apps/mobile/src/features/kasir/hooks.ts`
- Modify: `apps/mobile/src/app/_layout.tsx`
- Test: `apps/mobile/src/test/sync-engine.test.ts`

**Interfaces:**

- Consumes: `listPendingTransactions`, `markTransactionsSynced`, `countPendingTransactions` (Task 4); `apiFetch`, `ApiError` (`@/lib/api/client`); `SyncTransactionsResult` (`@starter/shared/types`); `authClient` (`@/lib/auth-client`).
- Produces:
  - `syncKeys`: `{ all: ["sync"] as const, pendingCount: (userId: string) => ["sync", "pendingCount", userId] as const }`
  - `runSync(userId: string): Promise<{ synced: number; stoppedReason: "idle" | "offline" | "unacknowledged" | "auth" | "client_error" | "transient_error" }>`
  - `triggerSync(userId: string): Promise<void>` (respects active backoff unless `force: true`)
  - `useSyncStatus(): { pendingCount: number; isSyncing: boolean; lastError: string | null; syncNow: () => Promise<void> }`
  - `useAutoSync(enabled: boolean, userId?: string): void`

- [ ] **Step 1: Write the failing unit tests in `apps/mobile/src/test/sync-engine.test.ts`**

Mock `@/features/sync/store` and `@/features/sync/api`:

- Pushes pending transactions in batches (e.g. 2 batches of 25 + 5), marks `accepted` and `duplicates` as `synced`, and stops with `stoppedReason: "idle"`.
- Concurrent `runSync(userId)` calls share the in-flight promise (API called once per batch, never parallel duplicate pushes).
- Anti-loop: if API returns `200` with `accepted: []` and `duplicates: []` (or omits an ID sent in the batch), stops immediately with `stoppedReason: "unacknowledged"`, marks only acknowledged IDs, sets `lastError`, and does NOT loop again.
- On `ApiError(422, ...)`, sets `lastError`, does not delete local rows, returns `stoppedReason: "client_error"`, and does not schedule auto-retry.
- On `ApiError(401, ...)`, returns `stoppedReason: "auth"` without scheduling retry.
- On network/500 error, schedules exponential backoff (`5_000`, `15_000`, `45_000`, `120_000` cap) and preserves all local rows.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/mobile test src/test/sync-engine.test.ts`
Expected: FAIL (`Cannot find module '@/features/sync/sync'`).

- [ ] **Step 3: Implement `api.ts`, `sync.ts`, `hooks.ts`, wire `kasir/hooks.ts` and `_layout.tsx`**

1. `apps/mobile/src/features/sync/api.ts`:
   - `pushTransactionsBatch(transactions: SyncTransactionInput[])`: `apiFetch<DataResponse<SyncTransactionsResult>>("/api/transactions/sync", { method: "POST", body: { transactions } })` returning `.data`.
2. `apps/mobile/src/features/sync/sync.ts`:
   - Module state (`isSyncing`, `lastError`, `retryAttempt`, `nextRetryAt`, `inFlight`, listeners Set for `useSyncExternalStore`).
   - `runSync(userId: string, options?: { force?: boolean; onBatchSynced?: () => void })`:
     - If `!userId`, return `{ synced: 0, stoppedReason: "auth" }`.
     - If `inFlight`, return `inFlight`.
     - If `!options?.force && Date.now() < nextRetryAt`, return `{ synced: 0, stoppedReason: "transient_error" }`.
     - Loop `while (true)`:
       - `batch = await listPendingTransactions(userId, 25)` — if `batch.length === 0`, reset `retryAttempt = 0`, `lastError = null`, return `"idle"`.
       - Call `pushTransactionsBatch(batch)`.
       - `acknowledged = [...res.accepted, ...res.duplicates]`.
       - If `acknowledged.length > 0`, `await markTransactionsSynced(acknowledged)` and `options?.onBatchSynced?.()`.
       - If `acknowledged.length < batch.length`, set `lastError = "Sebagian transaksi belum dapat disinkronkan."`, return `"unacknowledged"` (breaks loop — never tight-loops!).
     - Catch errors:
       - `ApiError` with `status === 401`: stop, return `"auth"`.
       - `ApiError` with `status >= 400 && status < 500`: set `lastError`, return `"client_error"` (no backoff auto-retry).
       - Other errors (5xx / network): increment `retryAttempt`, compute `delay = Math.min(5_000 * 3 ** (attempt - 1), 120_000)`, set `nextRetryAt`, `lastError`, return `"transient_error"`.
   - `resetSyncBackoff()` (called when connection comes online or new checkout happens).
   - Export `subscribeSyncState` and `getSyncState` for `useSyncExternalStore`.
3. `apps/mobile/src/features/sync/hooks.ts`:
   - `syncKeys`, `usePendingSyncCount(userId)` (`networkMode: "offlineFirst"`).
   - `useSyncStatus()`: reads active `userId` from `authClient.useSession()`, combines `usePendingSyncCount`, `useSyncExternalStore`, and `syncNow()` (calls `runSync(userId, { force: true, onBatchSynced: invalidate })`).
   - `useAutoSync(enabled: boolean, userId?: string)`:
     - On mount/login when `enabled && userId`, calls `runSync(userId)`.
     - Subscribes to `Network.addNetworkStateListener` (`isConnected !== false` → `resetSyncBackoff()`, `runSync`) and `AppState` (`"active"` → `runSync`).
     - Sets a single `setTimeout` when `nextRetryAt > Date.now()` so backoff retries fire automatically while online.
4. `apps/mobile/src/features/kasir/hooks.ts`:
   - Read `userId` from `authClient.useSession()` (`session?.user.id ?? null`), pass to `saveTransaction(input, userId)`.
   - On `onSuccess`: invalidate `productsKeys.all`, `reportsKeys.all`, `syncKeys.all`; if `userId`, call `resetSyncBackoff()` and `void runSync(userId, { onBatchSynced: () => { queryClient.invalidateQueries({ queryKey: syncKeys.all }); queryClient.invalidateQueries({ queryKey: reportsKeys.all }); } })` (fire-and-forget).
5. `apps/mobile/src/app/_layout.tsx`:
   - Call `useAutoSync(signedIn, userId)` in `RootLayout` (or a child component inside `QueryClientProvider`).

- [ ] **Step 4: Run mobile tests and typecheck to verify pass**

Run: `pnpm --filter @starter/mobile test` and `pnpm --filter @starter/mobile run typecheck`
Expected: All mobile tests and typecheck pass.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/features/sync apps/mobile/src/features/kasir/hooks.ts apps/mobile/src/app/_layout.tsx apps/mobile/src/test/sync-engine.test.ts
git commit -m "feat(mobile): add offline-first transaction sync engine and auto-sync hooks"
```

---

### Task 6: Sync Status UI, Maestro Flow & Final Verification

**Files:**

- Create: `apps/mobile/src/features/sync/components/sync-status.tsx`
- Modify: `apps/mobile/src/app/index.tsx`
- Modify: `apps/mobile/src/app/laporan.tsx`
- Modify: `apps/mobile/.maestro/kasir.yaml`
- Test: `apps/mobile/src/test/sync-status.test.tsx`

**Interfaces:**

- Consumes: `useSyncStatus()` (Task 5), `ReportTransaction.sync_status` (Task 4).
- Produces: `SyncStatusBanner` component rendered on Home and Laporan.

- [ ] **Step 1: Write the failing UI test in `apps/mobile/src/test/sync-status.test.tsx`**

Mock `@/features/sync/hooks`:

- When `pendingCount === 0` and `!isSyncing`, renders `"Tersinkron"`.
- When `pendingCount === 3`, renders `"Menunggu sync (3)"` and pressing `"Sync sekarang"` invokes `syncNow`.
- When `lastError` is present, renders the error alert text.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/mobile test src/test/sync-status.test.tsx`
Expected: FAIL (`Cannot find module '@/features/sync/components/sync-status'`).

- [ ] **Step 3: Implement `SyncStatusBanner` and wire into `index.tsx`, `laporan.tsx`, and `.maestro/kasir.yaml`**

1. `apps/mobile/src/features/sync/components/sync-status.tsx`:
   - Compact card (`rounded-xl border border-border bg-card px-4 py-3`) using `Icon` (`Cloud`, `CloudUpload`, `RefreshCw`), `Text`, and `Button` (`variant="outline"`, `size="sm"`, `testID="sync-now"`, `aria-label="Sinkronkan transaksi"`).
   - Shows `"Tersinkron"` (`testID="sync-status-text"`) when `pendingCount === 0 && !isSyncing`, `"Menyinkronkan…"` while `isSyncing`, or `"Menunggu sync (${pendingCount})"` + `"Sync sekarang"` button when `pendingCount > 0`.
   - Renders `lastError` when non-null (`role="alert"`).
2. `apps/mobile/src/app/index.tsx`:
   - Place `<SyncStatusBanner />` right below the header greeting (still keeping `"Welcome, {user.name}."`, menus, admin card, `"Open the Notes example"`, `"Sign out"` intact).
3. `apps/mobile/src/app/laporan.tsx`:
   - Render `<SyncStatusBanner />` in `ListHeaderComponent` above `Summary`.
   - On each transaction row, show `"Pending"` pill/text if `item.sync_status === "pending"` (or `"Tersinkron"`).
4. `apps/mobile/.maestro/kasir.yaml`:
   - After navigating to `# The report shows today's single sale`, also allow asserting `sync-status-text` is visible (e.g. `"Tersinkron"` or `"Menunggu sync"`).

- [ ] **Step 4: Run full verification checks**

Run:

- `pnpm --filter @starter/mobile test`
- `pnpm check` (confirm lint, typecheck, all `@starter/api` and `@starter/mobile` tests pass; note pre-existing Windows symlink EPERM on `tests/variant.test.mjs` if unchanged)
- `pnpm build`
- `pnpm run doctor`

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/features/sync/components/sync-status.tsx apps/mobile/src/app/index.tsx apps/mobile/src/app/laporan.tsx apps/mobile/.maestro/kasir.yaml apps/mobile/src/test/sync-status.test.tsx
git commit -m "feat(mobile): display transaction sync status and manual sync trigger"
```

---

## Self-Review

- **Spec coverage:**
  - PostgreSQL schema (`transactions`, `transaction_items`, no unique on `noReceipt`, FK to `user`): Task 2.
  - Shared Zod validators (`.strict()`, integer rupiah, total/change check, max 25/batch) + DTOs: Task 1.
  - API endpoints (`POST /api/transactions/sync` idempotent + cross-account UUID safe, `GET /api/transactions` paginated, auth + origin): Task 3.
  - SQLite v2 upgrade (`ALTER TABLE` preserving v1 rows, `user_id` isolation, `sync_status`): Task 4.
  - Sync engine (mutex, batch loop, `accepted`+`duplicates`, anti-loop on unacknowledged/`4xx`, backoff on 5xx/network, auto-sync triggers + checkout trigger): Task 5.
  - UI indicator on Home & Laporan + `"Pending"` badge + tests + Maestro update: Task 6.
- **Type consistency:** `SyncTransactionInput`, `SyncTransactionsResult`, `TransactionDto`, `migrateDb`, `listPendingTransactions`, `markTransactionsSynced`, `countPendingTransactions`, `runSync`, `syncKeys`, `useSyncStatus`, `useAutoSync`, `SyncStatusBanner` match identically across Tasks 1–6.
- **Review Focus coverage:** All 5 failure modes are pinned to explicit tests in Tasks 1, 3, 4, and 5.
