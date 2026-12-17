# Desain: Laporan dari Server (Penutup Fase 1.1)

- **Tanggal**: 2026-12-14
- **Pendekatan terpilih**: A — menutup sisa Fase 1.1 dengan endpoint laporan server + merge dengan data lokal
- **PRD**: `docs/PRD-kasir.md` (Integration Points → Laporan; US-4)

## Intent & Why

Saat ini layar Laporan hanya membaca SQLite perangkat. Akibatnya: penjualan dari perangkat/kasir lain tidak pernah terlihat, dan angka server tidak pernah bisa dipakai untuk verifikasi. Fase 1.1 menyebut "laporan dari server" — bagian ini yang belum dibuat.

## Goals

- `GET /api/reports/daily` menghitung omzet harian dari PostgreSQL per akun (`user_id`), di belakang `requireAuth` + `requireTrustedOrigin`.
- Layar Laporan menampilkan **gabungan** data server + baris lokal yang masih `pending` (union by UUID), sehingga:
  - angka tetap 100% benar saat offline (KPI 4, US-4),
  - penjualan perangkat lain ikut terlihat saat online,
  - tidak ada kedipan "transaksi hilang" selama menunggu sync.
- Gagal fetch server (offline/5xx) → jatuh ke data lokal saja, tanpa error di layar.

## Non-Goals

- Laporan periode (minggu/bulan), produk terlaris lintas hari, ekspor backup → Fase 2.
- Perubahan cara simpan transaksi/sync yang sudah jalan.
- RBAC/multi-kasir.

## Constraints

- Integer rupiah; filter `userId` selalu dari sesi, tidak pernah dari query.
- Body/query divalidasi Zod `.strict()` dari `packages/shared`.
- Hari lokal = zona perangkat, jadi batas `from`/`to` dihitung di client (bukan `date=YYYY-MM-DD` seperti saran PRD — server tidak tahu zona perangkat).
- Rentang maksimal 1 hari per request (batas aman, di bawah cap query).

## Approaches

1. **Server saja saat online, lokal saja saat offline** — paling sederhana, tapi transaksi `pending` hilang dari layar sampai sync selesai → melanggar US-4. Ditolak.
2. **Merge union by UUID (TERPILIH)** — client mengirim rentang hari lokalnya, server mengembalikan daftar transaksi hari itu + itemnya, client menggabungkan dengan baris lokal (server menang untuk id yang sama, baris `pending` lokal ikut masuk), lalu memakai ulang fungsi murni `summarize()` yang sudah ada. Satu jalur perhitungan untuk online maupun offline.
3. **Client kirim daftar id yang sudah dikenal** supaya server hanya membalas yang kurang — menghemat byte, tapi menambah state protokol yang tidak perlu; jumlah baris per hari puluhan, tidak sepadan. Ditolak.

## Rancangan

### Kontrak (`packages/shared`)

- `validators/reports.ts`: `dailyReportQuerySchema` = `{ from: z.iso.datetime(), to: z.iso.datetime() }` `.strict()` + `superRefine` (`from < to`, selisih ≤ 24 jam). Subpath export `./validators/reports`.
- `types/api.ts`: `DailyReportDto` (pola sama dengan `DailyReport` lokal: `totalOmzet`, `transactionCount`, `topProducts[]`, `transactions[]` dengan `items[]`, semua angka integer, tanggal string ISO).

### API (`apps/api`)

- `services/reports.service.ts`: `getDailyReport(userId, { from, to })` — 2 query Drizzle (`transactions` where `user_id` + rentang, `transaction_items` where `transaction_id in …`), bangun `DailyReportDto` (urut `sold_at` desc, `hasMore` tidak perlu).
- `routes/reports.routes.ts`: `GET /` → `requireAuth`, `requireTrustedOrigin`, parse query, `res.json({ data })`. Mounted di `routes/index.ts` sebagai `/reports`.
- Test `apps/api/src/test/reports.test.ts`: 401, origin 403, query invalid (422), isolasi akun A/B, total omzet benar dengan beberapa transaksi + item, hari kosong → `totalOmzet 0`.

### Mobile (`apps/mobile`)

- `features/reports/api.ts`: `fetchDailyReport(from, to)` → `apiFetch<DataResponse<DailyReportDto>>`.
- `features/reports/queries.ts`: `dailyReportQuery` menjadi merge:
  1. `local = getDailyReport(day)` (selalu jalan, sumber kebenaran offline),
  2. coba `server = fetchDailyReport(...)`, gagal → pakai `local`,
  3. `summarize(unionByUuid(server.transactions, local.transactions), …)` — baris `pending` lokal tidak ada di server sehingga ikut masuk; id sama → salinan server dipakai.
  - `retry` tidak perlu (kondisi offline sudah ditangani `catch`), `networkMode: "offlineFirst"` dipertahankan.
- `reportsKeys.all` sudah di-invalidate setelah sync → angka otomatis refresh begitu `pending` berubah `synced`.
- Test `apps/mobile/src/test/report-merge.test.ts`: merge memakai ulang `summarize` (union benar, duplikat id tidak dobel, server-only row masuk, local-pending row masuk, fetch gagal → lokal saja).

### Verifikasi

`pnpm lint`, `pnpm typecheck`, `pnpm test` (API + mobile), `pnpm build`, `pnpm run doctor`. Maestro tetap tidak bisa jalan lokal (tanpa emulator) — risiko yang diketahui.

## What's left to the builder

Semua di atas: TDD per task, commit per task, ledger SDD seperti Fase 1.1.
