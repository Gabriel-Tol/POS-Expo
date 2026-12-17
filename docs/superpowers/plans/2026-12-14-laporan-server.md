# Laporan dari Server (Penutup Fase 1.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan endpoint laporan harian dari PostgreSQL (`GET /api/reports/daily`) dan menggabungkan data server dengan transaksi `pending` lokal di layar Laporan mobile.

**Architecture:** API Express 5 memvalidasi rentang waktu ISO (`from`, `to` maks 24 jam) dengan Zod `.strict()`, membaca `transactions` + `transaction_items` milik `userId` dari sesi, dan mengembalikan `DailyReportDto`. Di mobile, `dailyReportQuery` selalu membaca SQLite lokal (`getDailyReport`) lalu mencoba `fetchDailyReport`; keduanya digabung per UUID (`mergeDailyReport`) memakai ulang `summarize()`, dan jika server gagal dijangkau layar tetap menampilkan data lokal tanpa error.

**Tech Stack:** TypeScript, Zod 4, Drizzle ORM + PostgreSQL, Express 5, Expo SDK 58, TanStack Query, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-14-laporan-server-design.md`

## Global Constraints

- Express 5 + Drizzle PostgreSQL (`pgTable`, query async); `userId` selalu berasal dari `getAuth(req).user.id`, tidak pernah dari query/payload client.
- Semua endpoint laporan berada di belakang `requireAuth` dan `requireTrustedOrigin` (serta `noStore` dari `apiRouter`).
- Nominal uang selalu integer rupiah di API, DTO, dan mobile; tanggal lintas jaringan berupa string ISO-8601.
- Query divalidasi dengan skema Zod `.strict()` di `@starter/shared` (`from < to`, selisih `<= 24 jam` / `86_400_000 ms`).
- Kegagalan jaringan/5xx saat fetch laporan server **tidak boleh** memunculkan error di layar Laporan; fallback diam-diam ke laporan lokal SQLite.
- Pengujian API dijalankan via `pnpm test` dari root repo (PostgreSQL disposable); pengujian mobile via `pnpm --filter @starter/mobile test`.

## Review Focus

1. **Batas rentang waktu invalid & melewati 24 jam**: `from >= to`, selisih `> 24 jam` (mis. 25 jam atau 7 hari), atau timezone offset tidak valid ditolak `422 VALIDATION_ERROR` agar endpoint harian tidak dipakai menarik seluruh riwayat sekaligus — diuji di Task 1 (`reports-validator.test.ts`) dan Task 2 (`reports.test.ts`).
2. **Isolasi akun di API dan SQLite perangkat bersama**: User B tidak boleh melihat transaksi User A lewat `GET /api/reports/daily` maupun dari cache SQLite lokal setelah ganti akun — diuji di Task 2 (`reports.test.ts`) dan Task 3 (`report-merge.test.ts`).
3. **Batas hari `from`/`to` eksklusif (`>= from AND < to`)**: Transaksi tepat pada `from` masuk hari itu, sedangkan transaksi tepat pada `to` (00:00 hari berikutnya) tidak ikut terhitung ganda — diuji di Task 2 (`reports.test.ts`).
4. **Duplikat UUID saat online + fallback saat offline**: Jika satu transaksi ada di lokal (`pending`) sekaligus di server, `mergeDailyReport` tidak boleh menghitung omzet dua kali (server menang dan status tampil `"synced"`), dan jika `fetchDailyReport` melempar `ApiError`, layar tetap mengembalikan laporan lokal — diuji di Task 3 (`report-merge.test.ts`).
5. **Transaksi tanpa item / `topProducts` deterministik**: Hari kosong mengembalikan `{ totalOmzet: 0, transactionCount: 0, topProducts: [], transactions: [] }`, dan `topProducts` dibatasi maksimal 3 item teratas urut `qty` menurun — diuji di Task 2 (`reports.test.ts`) dan Task 3 (`report-merge.test.ts`).

---

## File Structure

- `packages/shared/src/validators/reports.ts` — `dailyReportQuerySchema` & `DailyReportQueryInput`.
- `packages/shared/src/types/api.ts` — `DailyReportDto`.
- `packages/shared/package.json` — Subpath export `./validators/reports`.
- `apps/api/src/test/reports-validator.test.ts` — Unit test skema Zod `dailyReportQuerySchema`.
- `apps/api/src/services/reports.service.ts` — `getDailyReport(userId, input)` dari PostgreSQL.
- `apps/api/src/routes/reports.routes.ts` — Router `GET /daily`.
- `apps/api/src/routes/index.ts` — Mount `/reports`.
- `apps/api/src/test/reports.test.ts` — Integration test endpoint `GET /api/reports/daily`.
- `apps/mobile/src/features/reports/api.ts` — `fetchDailyReport(from, to, signal?)`.
- `apps/mobile/src/features/reports/report.ts` — `mergeDailyReport(local, server)` memakai ulang `summarize`.
- `apps/mobile/src/features/reports/store.ts` — Filter `user_id = ? OR user_id IS NULL` opsional di `getDailyReport(day, userId?)`.
- `apps/mobile/src/features/reports/queries.ts` & `hooks.ts` — `dailyReportQuery(day, userId)` merge lokal + server dengan fallback offline.
- `apps/mobile/src/test/report-merge.test.ts` — Unit test `mergeDailyReport` dan fallback `dailyReportQuery`.

---

### Task 1: Shared Report Query Validator & DTO (`packages/shared`)

**Files:**

- Create: `packages/shared/src/validators/reports.ts`
- Modify: `packages/shared/src/types/api.ts`
- Modify: `packages/shared/package.json`
- Test: `apps/api/src/test/reports-validator.test.ts`

**Interfaces:**

- Produces in `@starter/shared/validators/reports`:
  - `dailyReportQuerySchema`
  - Type: `DailyReportQueryInput` (`{ from: string; to: string }`)
- Produces in `@starter/shared/types`:
  - `DailyReportDto` (`{ totalOmzet: number; transactionCount: number; topProducts: { name: string; qty: number }[]; transactions: TransactionDto[] }`)

- [ ] **Step 1: Write the failing validator unit test**

Create `apps/api/src/test/reports-validator.test.ts`:

- Accepts a 24-hour local-day UTC ISO window (`from: "2026-12-13T17:00:00.000Z"`, `to: "2026-12-14T17:00:00.000Z"`).
- Rejects `from >= to` (equal or reversed), range `> 24h` (`to` = +25h), invalid datetime strings, and unknown keys (`userId`, `date`) via `.strict()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: FAIL (`Cannot find module '@starter/shared/validators/reports'`).

- [ ] **Step 3: Implement shared validator, DTO, and package export**

1. Create `packages/shared/src/validators/reports.ts`:
   - `dailyReportQuerySchema = z.object({ from: z.iso.datetime(), to: z.iso.datetime() }).strict().superRefine(...)` checking `Date.parse(from) < Date.parse(to)` and `Date.parse(to) - Date.parse(from) <= 86_400_000`.
2. Add `"./validators/reports": "./src/validators/reports.ts"` to `packages/shared/package.json`.
3. Add `DailyReportDto` to `packages/shared/src/types/api.ts`.

- [ ] **Step 4: Run test and typecheck to verify pass**

Run: `pnpm --filter @starter/shared run typecheck; pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/test/reports-validator.test.ts
git commit -m "feat(shared): add daily report query schema and DTO"
```

---

### Task 2: Daily Report API Service & Route (`apps/api`)

**Files:**

- Create: `apps/api/src/services/reports.service.ts`
- Create: `apps/api/src/routes/reports.routes.ts`
- Modify: `apps/api/src/routes/index.ts`
- Test: `apps/api/src/test/reports.test.ts`

**Interfaces:**

- Consumes: `transactions`, `transactionItems` (`apps/api/src/db/schema`), `dailyReportQuerySchema`, `DailyReportQueryInput` (Task 1), `DailyReportDto` (Task 1).
- Produces:
  - `getDailyReport(userId: string, input: DailyReportQueryInput): Promise<DailyReportDto>`
  - HTTP `GET /api/reports/daily?from=<ISO>&to=<ISO>` returning `{ data: DailyReportDto }`.

- [ ] **Step 1: Write the failing API integration tests**

Create `apps/api/src/test/reports.test.ts` (using `helpers.ts`):

- Rejects unauthenticated `GET /api/reports/daily` with `401 UNAUTHORIZED` and `no-store`.
- Rejects invalid query (`missing params`, `from >= to`, `> 24h`) with `422 VALIDATION_ERROR`.
- Empty window returns `200 { data: { totalOmzet: 0, transactionCount: 0, topProducts: [], transactions: [] } }`.
- Syncs 2 transactions inside `[from, to)` (including one right at `from`) and 1 transaction right at `to` (exclusive upper bound), plus 1 transaction for another user (`User B`):
  - `GET /api/reports/daily` for User A returns only the 2 in-window User A transactions sorted newest `soldAt` first, accurate `totalOmzet`, `transactionCount: 2`, `topProducts` sorted by `qty` desc (max 3), and excludes `userId`.
  - `GET /api/reports/daily` for User B returns only User B's transaction.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/reports.test.ts` (note: fails with `404` or missing `STARTER_TEST_RUN` if run outside root `pnpm test`; run `pnpm test` from root to confirm `404` against disposable PostgreSQL).
Expected: FAIL (`404` on `/api/reports/daily`).

- [ ] **Step 3: Implement `reports.service.ts`, `reports.routes.ts`, and mount in `routes/index.ts`**

1. `apps/api/src/services/reports.service.ts`:
   - `getDailyReport(userId, { from, to })`:
     - Query `transactions` where `and(eq(transactions.userId, userId), gte(transactions.soldAt, new Date(from)), lt(transactions.soldAt, new Date(to)))`, ordered `desc(transactions.soldAt), desc(transactions.id)`.
     - If `rows.length > 0`, query `transactionItems` where `inArray(transactionItems.transactionId, ids)`, ordered by `asc(transactionItems.productName)`.
     - Compute `totalOmzet`, `transactionCount: rows.length`, `topProducts` (top 3 by `qty` desc), and map `transactions` to `TransactionDto[]` (ISO strings, no `userId`).
2. `apps/api/src/routes/reports.routes.ts`:
   - `reportsRouter.use(requireAuth, requireTrustedOrigin)`
   - `reportsRouter.get("/daily", async (req, res) => { const query = dailyReportQuerySchema.parse(req.query); res.json({ data: await getDailyReport(getAuth(req).user.id, query) }); })`
3. Mount `apiRouter.use("/reports", reportsRouter)` in `apps/api/src/routes/index.ts`.

- [ ] **Step 4: Run API tests and typecheck to verify pass**

Run: `pnpm --filter @starter/api run typecheck` and `pnpm test` (verify all `@starter/api` vitest files pass including `reports.test.ts`).
Expected: All `@starter/api` tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/reports.service.ts apps/api/src/routes/reports.routes.ts apps/api/src/routes/index.ts apps/api/src/test/reports.test.ts
git commit -m "feat(api): add GET /api/reports/daily endpoint"
```

---

### Task 3: Mobile Server Report Fetch & Local Merge (`apps/mobile`)

**Files:**

- Create: `apps/mobile/src/features/reports/api.ts`
- Modify: `apps/mobile/src/features/reports/report.ts`
- Modify: `apps/mobile/src/features/reports/store.ts`
- Modify: `apps/mobile/src/features/reports/queries.ts`
- Modify: `apps/mobile/src/features/reports/hooks.ts`
- Test: `apps/mobile/src/test/report-merge.test.ts`

**Interfaces:**

- Consumes: `apiFetch` (`@/lib/api/client`), `DataResponse`, `DailyReportDto` (`@starter/shared/types`), `authClient` (`@/lib/auth-client`).
- Produces:
  - `fetchDailyReport(from: string, to: string, signal?: AbortSignal): Promise<DailyReportDto>`
  - `dayWindow(day: Date): { from: string; to: string }`
  - `mergeDailyReport(local: DailyReport, server: DailyReportDto | null): DailyReport`
  - `getDailyReport(day: Date, userId?: string | null): Promise<DailyReport>`
  - `reportsKeys.daily(key: string, userId?: string | null)`

- [ ] **Step 1: Write the failing unit tests in `apps/mobile/src/test/report-merge.test.ts`**

Assert:

- `dayWindow(new Date(2026, 11, 14, 15, 30))` returns exact local midnight `[start.toISOString(), end.toISOString()]` spaced by 24h.
- `mergeDailyReport(local, null)` returns `local` unchanged.
- `mergeDailyReport(local, server)` with:
  - `id1` present in both `local` (`sync_status: "pending"`) and `server` → counted once, `sync_status` becomes `"synced"`;
  - `id2` present only in `local` (`pending`) → kept as `"pending"` and included in `totalOmzet` & `topProducts`;
  - `id3` present only in `server` (e.g. another device) → included as `"synced"` and sorted newest `sold_at` first.
- `dailyReportQuery` / `loadMergedDailyReport` returns `local` without throwing when `fetchDailyReport` rejects (offline/5xx).

- [ ] **Step 2: Run mobile Jest test to verify it fails**

Run: `pnpm --filter @starter/mobile test src/test/report-merge.test.ts`
Expected: FAIL (`mergeDailyReport` / `@/features/reports/api` not found).

- [ ] **Step 3: Implement `api.ts`, `mergeDailyReport`, `store.ts` user filter, and `queries.ts`/`hooks.ts`**

1. Create `apps/mobile/src/features/reports/api.ts`:
   - `fetchDailyReport(from: string, to: string, signal?: AbortSignal)`: calls `apiFetch<DataResponse<DailyReportDto>>("/api/reports/daily", { query: { from, to }, signal })` and returns `.data`.
2. Modify `apps/mobile/src/features/reports/report.ts`:
   - Add `dayWindow(day: Date): { from: string; to: string }`.
   - Add `mergeDailyReport(local: DailyReport, server: DailyReportDto | null): DailyReport`: maps `server.transactions` to `TxnRow` (`sync_status: "synced"`) + `ItemRow`, merges by `id` (server overrides local on matching `id`), sorts rows by `sold_at` desc, and delegates aggregation to `summarize(mergedRows, mergedItems)`.
3. Modify `apps/mobile/src/features/reports/store.ts`:
   - `getDailyReport(day: Date, userId?: string | null)`: reuse `dayWindow(day)`; when `userId` is truthy, filter `(user_id = ? OR user_id IS NULL)` on `transactions` (and `t.user_id = ? OR t.user_id IS NULL` on items query) so shared-device accounts stay isolated.
4. Modify `apps/mobile/src/features/reports/queries.ts` and `hooks.ts`:
   - `loadMergedDailyReport(day: Date, userId?: string | null, signal?: AbortSignal)`: loads `local = await getDailyReport(day, userId)`, if `userId` is present tries `fetchDailyReport(from, to, signal)` inside `try/catch` (returning `local` on failure, rethrowing only if `signal?.aborted`), and returns `mergeDailyReport(local, server)`.
   - `reportsKeys.daily(key: string, userId?: string | null)` includes `userId ?? "anon"`.
   - `useDailyReport(day: Date)` reads `session?.user.id ?? null` via `authClient.useSession()` and passes to `dailyReportQuery(day, userId)`.

- [ ] **Step 4: Run full verification**

Run:

- `pnpm --filter @starter/mobile test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `pnpm run doctor`
- `pnpm test` (confirm all `@starter/api` and `@starter/mobile` tests pass)

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/features/reports apps/mobile/src/test/report-merge.test.ts
git commit -m "feat(mobile): merge server daily report with offline local pending rows"
```

---

## Self-Review

- **Spec coverage:**
  - Shared `dailyReportQuerySchema` + `DailyReportDto`: Task 1.
  - `GET /api/reports/daily` (`requireAuth`, `requireTrustedOrigin`, SQL `userId` isolation, `from`/`to` range): Task 2.
  - Mobile `fetchDailyReport`, union-by-UUID `mergeDailyReport` reusing `summarize()`, offline fallback without error, `userId` isolation: Task 3.
- **Type consistency:** `DailyReportQueryInput`, `DailyReportDto`, `getDailyReport`, `fetchDailyReport`, `dayWindow`, `mergeDailyReport`, `loadMergedDailyReport`, `reportsKeys` match across Tasks 1–3.
- **Review Focus coverage:** All 5 failure modes are pinned to explicit tests in Tasks 1, 2, and 3.
