# Laporan Periode & Ekspor CSV (Fase 2A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan ringkasan laporan periode (7 Hari & Bulan Ini, termasuk Top 10 produk dan rincian per hari) serta ekspor CSV offline-ready di API dan layar Laporan mobile.

**Architecture:** `@starter/shared` menyediakan validator `periodReportQuerySchema` (rentang maks 93 hari + `utcOffsetMinutes`), DTO `PeriodReportDto`, dan formatter CSV aman dari formula injection (`formatTransactionsCsv`). API Express 5 menambahkan `GET /api/reports/summary` dan `GET /api/reports/export` di belakang `requireAuth` + `requireTrustedOrigin`, sedangkan mobile menggabungkan hasil server dengan baris lokal `sync_status = "pending"` (fallback penuh ke SQLite saat offline) dan membagikan CSV via `Share` / clipboard.

**Tech Stack:** TypeScript, Zod 4, Drizzle ORM + PostgreSQL, Express 5, Expo SDK 58, React Native (`Share`, `expo-clipboard`), TanStack Query, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-14-laporan-periode-ekspor-design.md`

## Global Constraints

- Nominal rupiah selalu integer; `averageTicket = transactionCount === 0 ? 0 : Math.round(totalOmzet / transactionCount)`.
- Semua endpoint laporan berada di belakang `requireAuth` dan `requireTrustedOrigin`; `userId` selalu berasal dari `getAuth(req).user.id`.
- Query divalidasi dengan Zod `.strict()` di `@starter/shared`; rentang `[from, to)` dibatasi `from < to` dan `<= 93 * 86_400_000 ms`, `utcOffsetMinutes` integer `-840..840` (default `0`).
- `dailyBreakdown` hanya menyertakan tanggal lokal yang memiliki minimal 1 transaksi (tanpa zero-fill), urut terbaru dulu; `topProducts` maksimal 10 item urut `qty` desc, `revenue` desc, `name` asc.
- Ekspor CSV (`exportPeriodReport`) fallback ke SQLite lokal **hanya** untuk error jaringan/`5xx` (atau `401` setelah `refreshSession()`); status `422` (seperti `EXPORT_TOO_LARGE` > 5.000 baris) wajib menampilkan error ke pengguna tanpa mengekspor data lokal yang tidak lengkap.
- Tidak menambah dependency native baru (tetap kompatibel dengan Expo Go).

## Review Focus

1. **CSV formula injection & RFC 4180 quoting**: Nama produk atau nomor struk diawali `=`, `+`, `-`, `@`, tab, atau CR (atau mengandung koma/tanda kutip/baris baru) wajib di-escape (`'` prefix + double-quote RFC 4180) — diuji di Task 1 (`reports-validator.test.ts`) dan Task 2 (`reports.test.ts`).
2. **Zona waktu lokal pada `dailyBreakdown` dan CSV `sold_at`**: Transaksi jam `18:00Z` (= `01:00` WIB hari berikutnya pada `utcOffsetMinutes = 420`) wajib masuk tanggal lokal yang benar di `GET /api/reports/summary`, `GET /api/reports/export`, dan `summarizePeriod` — diuji di Task 2 (`reports.test.ts`) dan Task 3 (`report-period.test.ts`).
3. **Batas rentang > 93 hari & `EXPORT_TOO_LARGE` > 5.000 baris**: Query > 93 hari ditolak `422 VALIDATION_ERROR`, dan ekspor > 5.000 baris ditolak `422 EXPORT_TOO_LARGE` tanpa fallback lokal yang menyesatkan — diuji di Task 1, Task 2, dan Task 3.
4. **Isolasi akun & filter `pending`-only saat merge periode**: Saat online, baris lokal `sync_status = "synced"` tidak boleh ikut ditambahkan ke `PeriodReportDto` server (hanya `pending` yang dijumlahkan), dan `userId = null` mengembalikan laporan kosong tanpa menyentuh SQLite — diuji di Task 3 (`report-period.test.ts` & `report-store.test.ts`).
5. **Fallback Share / Clipboard & error feedback ekspor di mobile**: Ketika `Share.share` gagal, ekspor menyalin CSV ke clipboard (`Clipboard.setStringAsync`) dan melaporkan status sukses; ketika `fetchPeriodCsv` menolak dengan `422`, error ditampilkan tanpa fallback — diuji di Task 3 (`report-period.test.ts`) dan Task 4 (`laporan-screen.test.tsx`).

---

## File Structure

- `packages/shared/src/validators/reports.ts` — Tambah `periodReportQuerySchema` & `PeriodReportQueryInput`.
- `packages/shared/src/types/api.ts` — Tambah `PeriodProductStat`, `PeriodDailyRow`, `PeriodReportDto`.
- `packages/shared/src/csv.ts` — `CsvTransactionRow`, `formatLocalDateTime`, `formatTransactionsCsv`, `csvRowsToBody`.
- `packages/shared/package.json` — Subpath export `./csv`.
- `apps/api/src/test/reports-validator.test.ts` — Unit test `periodReportQuerySchema` dan `formatTransactionsCsv`.
- `apps/api/src/services/reports.service.ts` — Tambah `getPeriodReport` & `exportTransactionsCsv` (+ `MAX_EXPORT_ROWS = 5000`).
- `apps/api/src/routes/reports.routes.ts` — Tambah `GET /summary` & `GET /export`.
- `apps/api/src/test/reports.test.ts` — Integration test `/api/reports/summary` & `/api/reports/export`.
- `apps/mobile/src/lib/api/client.ts` — Ekstrak `requestApi` bersama dan ekspor `apiFetchText`.
- `apps/mobile/src/features/reports/api.ts` — Tambah `fetchPeriodReport` & `fetchPeriodCsv`.
- `apps/mobile/src/features/reports/report.ts` — Tambah `PeriodMode`, `periodWindow`, `summarizePeriod`, `mergePeriodReport`, `buildPeriodCsv`.
- `apps/mobile/src/features/reports/store.ts` — Tambah `getPeriodTransactions(from, to, userId)`.
- `apps/mobile/src/features/reports/queries.ts` & `hooks.ts` — Tambah `reportsKeys.period`, `loadMergedPeriodReport`, `periodReportQuery`, `usePeriodReport`, `exportPeriodReport`.
- `apps/mobile/src/app/laporan.tsx` — Mode tab `Harian` | `7 Hari` | `Bulan Ini`, ringkasan periode, Top 10 produk, rincian per hari, tombol `Ekspor CSV`.
- `apps/mobile/src/test/report-period.test.ts` — Unit test `periodWindow`, `summarizePeriod`, `mergePeriodReport`, `loadMergedPeriodReport`, `exportPeriodReport`.
- `apps/mobile/src/test/report-store.test.ts` — Tambah unit test `getPeriodTransactions`.
- `apps/mobile/src/test/laporan-screen.test.tsx` — Render test mode tab dan aksi Ekspor CSV di `LaporanScreen`.

---

### Task 1: Shared Period Validator, DTO & CSV Formatter (`packages/shared`)

**Files:**

- Modify: `packages/shared/src/validators/reports.ts`
- Modify: `packages/shared/src/types/api.ts`
- Create: `packages/shared/src/csv.ts`
- Modify: `packages/shared/package.json`
- Modify: `apps/api/src/test/reports-validator.test.ts`

**Interfaces:**

- Produces in `@starter/shared/validators/reports`:
  - `periodReportQuerySchema`
  - Type: `PeriodReportQueryInput` (`{ from: string; to: string; utcOffsetMinutes: number }`)
- Produces in `@starter/shared/types`:
  - `PeriodProductStat` (`{ name: string; qty: number; revenue: number }`)
  - `PeriodDailyRow` (`{ date: string; totalOmzet: number; transactionCount: number }`)
  - `PeriodReportDto` (`{ totalOmzet: number; transactionCount: number; averageTicket: number; topProducts: PeriodProductStat[]; dailyBreakdown: PeriodDailyRow[] }`)
- Produces in `@starter/shared/csv`:
  - Type: `CsvTransactionRow` (`{ noReceipt: string; soldAt: string; total: number; amountPaid: number; change: number; items: { productName: string; price: number; qty: number }[] }`)
  - `localDateKey(isoOrDate: string | Date, utcOffsetMinutes: number): string` (`YYYY-MM-DD`)
  - `formatTransactionsCsv(rows: CsvTransactionRow[], utcOffsetMinutes: number, includeHeader?: boolean): string`

- [ ] **Step 1: Write the failing unit tests in `apps/api/src/test/reports-validator.test.ts`**

Add tests asserting:

- `periodReportQuerySchema` accepts a 31-day or 93-day window with `utcOffsetMinutes: "420"` (coerced to `420`) and defaults `utcOffsetMinutes` to `0`.
- `periodReportQuerySchema` rejects window `> 93` days, `from >= to`, `utcOffsetMinutes` outside `[-840, 840]`, and unknown keys.
- `formatTransactionsCsv` outputs header `no_receipt,sold_at,total,amount_paid,change,items`, shifts `soldAt` by `utcOffsetMinutes` (`2026-12-13T18:00:00.000Z` at `+420` -> `2026-12-14 01:00`), formats items `"2x Kopi Susu (24000); 1x Teh (5000)"`, and escapes CSV formula injection (`=SUM(A1)`, `+1`, `-1`, `@cmd`, `\tfoo`) with a leading `'` inside RFC 4180 quotes when needed; `includeHeader = false` omits the header row.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: FAIL (`periodReportQuerySchema` and `@starter/shared/csv` not found).

- [ ] **Step 3: Implement validator, DTOs, `csv.ts`, and package export**

1. `packages/shared/src/validators/reports.ts`: add `periodReportQuerySchema` (`MAX_PERIOD_WINDOW_MS = 93 * 24 * 60 * 60 * 1000`, `utcOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0)`).
2. `packages/shared/src/types/api.ts`: add `PeriodProductStat`, `PeriodDailyRow`, `PeriodReportDto`.
3. `packages/shared/src/csv.ts`: implement `localDateKey`, `formatLocalTimestamp`, `escapeCsvCell` (prefixes `'` if string starts with `=`, `+`, `-`, `@`, `\t`, `\r` after optional leading spaces, and quotes if containing `,`, `"`, `\n`, `\r`), and `formatTransactionsCsv`.
4. `packages/shared/package.json`: add `"./csv": "./src/csv.ts"`.

- [ ] **Step 4: Run typecheck and unit test to verify pass**

Run: `pnpm --filter @starter/shared run typecheck; pnpm --filter @starter/api exec vitest run src/test/reports-validator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/test/reports-validator.test.ts
git commit -m "feat(shared): add period report query schema, DTO, and safe CSV formatter"
```

---

### Task 2: Period Summary & CSV Export API Endpoints (`apps/api`)

**Files:**

- Modify: `apps/api/src/services/reports.service.ts`
- Modify: `apps/api/src/routes/reports.routes.ts`
- Modify: `apps/api/src/test/reports.test.ts`

**Interfaces:**

- Consumes: `periodReportQuerySchema`, `PeriodReportQueryInput`, `PeriodReportDto`, `localDateKey`, `formatTransactionsCsv` (Task 1).
- Produces:
  - `MAX_EXPORT_ROWS = 5000`
  - `getPeriodReport(userId: string, input: PeriodReportQueryInput): Promise<PeriodReportDto>`
  - `exportTransactionsCsv(userId: string, input: PeriodReportQueryInput, maxRows?: number): Promise<string>`
  - `GET /api/reports/summary?from=…&to=…&utcOffsetMinutes=…` -> `{ data: PeriodReportDto }`
  - `GET /api/reports/export?from=…&to=…&utcOffsetMinutes=…` -> `text/csv; charset=utf-8` body

- [ ] **Step 1: Write the failing API integration tests in `apps/api/src/test/reports.test.ts`**

Add tests for `/api/reports/summary` and `/api/reports/export`:

- Unauthenticated requests to `/api/reports/summary` and `/api/reports/export` return `401 UNAUTHORIZED` with `no-store`.
- Invalid query (`> 93` days, `utcOffsetMinutes: 900`, unknown key) returns `422 VALIDATION_ERROR`.
- Empty window returns `{ data: { totalOmzet: 0, transactionCount: 0, averageTicket: 0, topProducts: [], dailyBreakdown: [] } }` and header-only CSV.
- Multi-day window across User A and User B with `utcOffsetMinutes: 420` (WIB):
  - Transaction at `2026-12-13T18:00:00.000Z` groups under `2026-12-14` in `dailyBreakdown` (sorted newest `date` first).
  - `averageTicket` is `Math.round(totalOmzet / transactionCount)`.
  - `topProducts` aggregates `qty` and `revenue` (`price * qty`), sorted `qty` desc, `revenue` desc, `name` asc, capped at 10 when >10 distinct products exist.
  - User B's transactions are excluded from User A's `/summary` and `/export`.
  - `/export` returns `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="laporan-kasir.csv"`, and escapes a formula-prefixed product name (`=CMD`) as `'=CMD`.
- Direct service test (or `exportTransactionsCsv(..., 2)` call) throws `HttpError(422, "EXPORT_TOO_LARGE", ...)` when matching rows exceed `maxRows`.

- [ ] **Step 2: Run API tests to verify they fail**

Run: `pnpm test`
Expected: FAIL (`404` on `/api/reports/summary` and `/api/reports/export`).

- [ ] **Step 3: Implement `getPeriodReport`, `exportTransactionsCsv`, and routes**

1. `apps/api/src/services/reports.service.ts`:
   - `getPeriodReport(userId, { from, to, utcOffsetMinutes })`: query `transactions` in `[from, to)` for `userId`, fetch `transactionItems`, group `dailyBreakdown` by `localDateKey(row.soldAt, utcOffsetMinutes)` (sorted `b.date.localeCompare(a.date)`), compute `topProducts` (top 10) and `averageTicket`.
   - `exportTransactionsCsv(userId, { from, to, utcOffsetMinutes }, maxRows = MAX_EXPORT_ROWS)`: query `transactions` ordered `asc(transactions.soldAt), asc(transactions.id)` with `.limit(maxRows + 1)`; if `rows.length > maxRows`, throw `new HttpError(422, "EXPORT_TOO_LARGE", "Terlalu banyak transaksi untuk diekspor sekaligus. Persempit rentang tanggal.")`; fetch `transactionItems` ordered `asc(transactionItems.productName)` and call `formatTransactionsCsv(..., utcOffsetMinutes)`.
2. `apps/api/src/routes/reports.routes.ts`:
   - `reportsRouter.get("/summary", ...)`
   - `reportsRouter.get("/export", ...)` setting `content-type` (`text/csv; charset=utf-8`) and `content-disposition` (`attachment; filename="laporan-kasir.csv"`).

- [ ] **Step 4: Run API typecheck and `pnpm test` to verify pass**

Run: `pnpm --filter @starter/api run typecheck; pnpm test`
Expected: All `@starter/api` tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/reports.service.ts apps/api/src/routes/reports.routes.ts apps/api/src/test/reports.test.ts
git commit -m "feat(api): add GET /api/reports/summary and /api/reports/export endpoints"
```

---

### Task 3: Mobile Period Math, SQLite Read, Offline Merge & CSV Export (`apps/mobile`)

**Files:**

- Modify: `apps/mobile/src/lib/api/client.ts`
- Modify: `apps/mobile/src/features/reports/api.ts`
- Modify: `apps/mobile/src/features/reports/report.ts`
- Modify: `apps/mobile/src/features/reports/store.ts`
- Modify: `apps/mobile/src/features/reports/queries.ts`
- Modify: `apps/mobile/src/features/reports/hooks.ts`
- Create: `apps/mobile/src/test/report-period.test.ts`
- Modify: `apps/mobile/src/test/report-store.test.ts`

**Interfaces:**

- Consumes: `PeriodReportDto` (`@starter/shared/types`), `localDateKey`, `formatTransactionsCsv`, `CsvTransactionRow` (`@starter/shared/csv`).
- Produces:
  - `apiFetchText(path: string, opts?: ApiRequest): Promise<string>` (`@/lib/api/client`)
  - `fetchPeriodReport(from: string, to: string, utcOffsetMinutes: number, signal?: AbortSignal): Promise<PeriodReportDto>`
  - `fetchPeriodCsv(from: string, to: string, utcOffsetMinutes: number, signal?: AbortSignal): Promise<string>`
  - `PeriodMode = "week" | "month"`
  - `periodWindow(mode: PeriodMode, now?: Date): { from: string; to: string; utcOffsetMinutes: number }`
  - `summarizePeriod(rows: TxnRow[], itemRows: ItemRow[], utcOffsetMinutes: number): PeriodReportDto`
  - `mergePeriodReport(localPendingRows: TxnRow[], localPendingItems: ItemRow[], server: PeriodReportDto, utcOffsetMinutes: number): PeriodReportDto`
  - `getPeriodTransactions(from: string, to: string, userId?: string | null): Promise<{ rows: TxnRow[]; itemRows: ItemRow[] }>`
  - `loadMergedPeriodReport(mode: PeriodMode, userId?: string | null, signal?: AbortSignal, now?: Date): Promise<PeriodReportDto>`
  - `usePeriodReport(mode: PeriodMode)`
  - `exportPeriodReport(mode: PeriodMode, userId: string): Promise<{ ok: true; method: "shared" | "copied" } | { ok: false; message: string }>`

- [ ] **Step 1: Write the failing unit tests in `report-period.test.ts` and `report-store.test.ts`**

1. In `apps/mobile/src/test/report-period.test.ts`:
   - `periodWindow("week", new Date(2026, 11, 14, 15, 30))` starts at local `2026-12-08 00:00`, ends at `2026-12-15 00:00` (7 full days).
   - `periodWindow("month", new Date(2026, 11, 14, 15, 30))` starts at local `2026-12-01 00:00`, ends at `2026-12-15 00:00`.
   - `mergePeriodReport`: adds only local `pending` rows to `server` (updates `totalOmzet`, `transactionCount`, `averageTicket`, `topProducts`, `dailyBreakdown`); ignores any `"synced"` local rows; groups `pending` UTC timestamps by `utcOffsetMinutes` (`420`).
   - `loadMergedPeriodReport`: falls back to `summarizePeriod` over all local rows on `NETWORK_ERROR`; calls `refreshSession()` on `401`; skips reads when `userId` is null.
   - `exportPeriodReport`:
     - Online with 1 local `pending` row appends only that `pending` row (no header) to server CSV and calls `Share.share`.
     - `fetchPeriodCsv` rejects with `422 EXPORT_TOO_LARGE` -> returns `{ ok: false, message }` without falling back to local SQLite or calling `Share.share`.
     - `fetchPeriodCsv` rejects with `NETWORK_ERROR` -> builds CSV from `getPeriodTransactions` and calls `Share.share`.
     - `Share.share` throws -> falls back to `Clipboard.setStringAsync` and returns `{ ok: true, method: "copied" }`.
2. In `apps/mobile/src/test/report-store.test.ts`:
   - `getPeriodTransactions` returns empty when `userId` is null without querying SQLite, and filters `(user_id = ? OR user_id IS NULL)` when `userId` is present.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @starter/mobile test src/test/report-period.test.ts src/test/report-store.test.ts`
Expected: FAIL (`periodWindow`, `getPeriodTransactions`, etc. not exported).

- [ ] **Step 3: Implement `client.ts`, `api.ts`, `report.ts`, `store.ts`, `queries.ts`, and `hooks.ts`**

1. `apps/mobile/src/lib/api/client.ts`: extract internal `sendApiRequest(path, { method, query, body, signal, accept })` returning `Response` (handling network error & `!response.ok` -> `ApiError` via `.json().catch(() => null)`), keep `apiFetch`, and export `apiFetchText(path, opts)` calling `response.text()`.
2. `apps/mobile/src/features/reports/api.ts`: add `fetchPeriodReport` and `fetchPeriodCsv`.
3. `apps/mobile/src/features/reports/report.ts`: add `PeriodMode`, `periodWindow`, `summarizePeriod`, `mergePeriodReport`, and `buildPeriodCsv(rows, itemRows, utcOffsetMinutes, includeHeader?)`.
4. `apps/mobile/src/features/reports/store.ts`: add `getPeriodTransactions(from, to, userId)`.
5. `apps/mobile/src/features/reports/queries.ts` & `hooks.ts`: add `reportsKeys.period`, `loadMergedPeriodReport`, `periodReportQuery`, `usePeriodReport(mode)`, and `exportPeriodReport(mode, userId)` (using `Share.share` and `Clipboard.setStringAsync` from `expo-clipboard`).

- [ ] **Step 4: Run mobile tests and typecheck to verify pass**

Run: `pnpm --filter @starter/mobile run typecheck; pnpm --filter @starter/mobile test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/lib/api/client.ts apps/mobile/src/features/reports apps/mobile/src/test/report-period.test.ts apps/mobile/src/test/report-store.test.ts
git commit -m "feat(mobile): add period report aggregation, offline merge, and CSV export"
```

---

### Task 4: Laporan Screen Period Tabs, Summary & Export Button (`apps/mobile`)

**Files:**

- Modify: `apps/mobile/src/app/laporan.tsx`
- Create: `apps/mobile/src/test/laporan-screen.test.tsx`

**Interfaces:**

- Consumes: `useDailyReport`, `usePeriodReport`, `exportPeriodReport` (`@/features/reports/hooks`), `PeriodMode`, `periodWindow` (`@/features/reports/report`).

- [ ] **Step 1: Write the failing screen test in `apps/mobile/src/test/laporan-screen.test.tsx`**

Test `LaporanScreen`:

- Renders mode tabs `Harian`, `7 Hari`, `Bulan Ini` (defaults to `Harian`).
- Pressing `7 Hari` renders period summary (`Total omzet`, `Rata-rata/transaksi`), `Top 10 Produk` (or `Paling laris`), `Rincian per hari`, and `Ekspor CSV` button.
- Pressing `Ekspor CSV` calls `exportPeriodReport("week", "user-1")` and renders feedback banner when `{ ok: false, message }` or `{ ok: true, method: "copied" }` is returned.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @starter/mobile test src/test/laporan-screen.test.tsx`
Expected: FAIL (`7 Hari` tab / `Ekspor CSV` not rendered).

- [ ] **Step 3: Update `apps/mobile/src/app/laporan.tsx`**

- Keep existing `Harian` view intact when `mode === "day"`.
- Add 3-option segmented tab bar (`Harian`, `7 Hari`, `Bulan Ini`) at the top of the screen.
- When `mode === "week" | "month"`: show date range subtitle, `SyncStatusBanner`, period summary card (`Total omzet`, `transactionCount transaksi`, `Rata-rata Rp…`), `Ekspor CSV` button with inline status/error text, `Paling laris (Top 10)` list (showing `qty terjual` and `formatRupiah(revenue)`), and `Rincian per hari` list (formatted local date, transaction count, daily omzet) or empty state.

- [ ] **Step 4: Run full verification**

Run:

- `pnpm --filter @starter/mobile test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `pnpm run doctor`
- `pnpm test`

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/app/laporan.tsx apps/mobile/src/test/laporan-screen.test.tsx
git commit -m "feat(mobile): add 7-day and monthly report tabs with CSV export to Laporan screen"
```

---

## Self-Review

- **Spec coverage:**
  - Shared `periodReportQuerySchema` + `PeriodReportDto` + safe CSV formatter: Task 1.
  - API `GET /api/reports/summary` & `GET /api/reports/export` (`EXPORT_TOO_LARGE`, formula injection escaping, `utcOffsetMinutes`): Task 2.
  - Mobile `apiFetchText`, `periodWindow`, `summarizePeriod`, `mergePeriodReport` (`pending`-only online merge), `getPeriodTransactions` (`userId` guard), `exportPeriodReport` (`422` surface / `401` refresh + fallback / `Share` + clipboard): Task 3.
  - Mobile UI tabs (`Harian`, `7 Hari`, `Bulan Ini`), Top 10 produk, rincian per hari, tombol `Ekspor CSV`: Task 4.
- **Type consistency:** `PeriodMode`, `PeriodReportDto`, `PeriodReportQueryInput`, `CsvTransactionRow`, `getPeriodReport`, `exportTransactionsCsv`, `fetchPeriodReport`, `fetchPeriodCsv`, `periodWindow`, `summarizePeriod`, `mergePeriodReport`, `getPeriodTransactions`, `usePeriodReport`, `exportPeriodReport` match across Tasks 1–4.
- **Review Focus coverage:** All 5 failure modes are explicitly pinned to tests across Tasks 1–4.
