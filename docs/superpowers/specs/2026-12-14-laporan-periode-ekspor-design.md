# Desain: Laporan Periode & Ekspor CSV (Fase 2A)

- **Tanggal**: 2026-12-14
- **Pendekatan terpilih**: 1 — Agregasi ringkasan periode di PostgreSQL + merge `pending` lokal + Ekspor CSV via `Share` / clipboard
- **PRD**: `docs/PRD-kasir.md` (v2.0: laporan lebih kaya — periode, produk terlaris — dan backup ekspor)

## Intent & Why

Setelah Fase 1.1 selesai, pemilik toko baru bisa melihat penjualan per satu hari saja. Untuk mengevaluasi usaha mingguan/bulanan, mengetahui produk terlaris lintas hari, dan mencadangkan pembukuan ke spreadsheet, dibutuhkan laporan rentang waktu dan ekspor CSV — tanpa mengubah skema database atau menunggu sistem multi-kasir.

## Goals

- Layar Laporan memiliki mode **Harian** (seperti sekarang), **7 Hari** (7 hari terakhir s.d. hari ini), dan **Bulan Ini** (tanggal 1 bulan berjalan s.d. hari ini).
- `GET /api/reports/summary` menghitung total omzet, jumlah transaksi, rata-rata per transaksi, breakdown harian, dan top 10 produk terlaris di PostgreSQL per `userId` untuk rentang `[from, to)` (maks 93 hari).
- Mode **7 Hari** dan **Bulan Ini** menggabungkan hasil server dengan transaksi SQLite yang masih `pending` (dan tetap jalan penuh saat offline dari SQLite lokal).
- `GET /api/reports/export` menghasilkan CSV transaksi (`no_receipt,sold_at,total,amount_paid,change,items`) aman dari CSV formula injection; di mobile tombol **Ekspor CSV** membagikan teks CSV lewat dialog `Share` bawaan (dan tetap berfungsi offline dari SQLite lokal).

## Non-Goals & Anti-Goals

- **Non-goals**: Multi-kasir / RBAC (`Fase 2B` terpisah), sync katalog produk, filter rentang tanggal kustom bebas, ekspor PDF/XLSX biner, lampiran file via `expo-file-system` / `expo-sharing`.
- **Anti-goals**: Menarik ribuan transaksi mentah untuk sekadar menampilkan ringkasan bulanan; menampilkan angka yang kehilangan transaksi `pending`; mengizinkan cell CSV mentah dimulai dengan `=`, `+`, `-`, `@` tanpa proteksi formula injection.

## Constraints

- Nominal rupiah tetap integer; `averageTicket` dibulatkan `Math.round(totalOmzet / transactionCount)` (0 jika `transactionCount === 0`).
- Semua endpoint di belakang `requireAuth` + `requireTrustedOrigin`; `userId` selalu dari sesi.
- Validasi query memakai Zod `.strict()` di `@starter/shared`; rentang `[from, to)` dibatasi maksimal 93 hari (`93 * 86_400_000 ms`).
- Zona waktu perangkat dikirim sebagai `utcOffsetMinutes` (integer `-840..840`, default `0`, nilai `-day.getTimezoneOffset()`, mis. `420` untuk WIB) agar grouping hari `dailyBreakdown` sesuai tanggal lokal toko.
- Tidak menambah dependency native baru agar tetap 100% kompatibel dengan Expo Go.

## Approaches

1. **Agregasi server + merge `pending` lokal + `Share` CSV teks (TERPILIH)**
   - Server menghitung ringkasan dengan query SQL/service untuk `[from, to)` dan menyediakan endpoint `/export` CSV. Client hanya menambahkan transaksi `pending` lokal ke ringkasan, dan membagikan CSV lewat `React Native Share` (plus fallback salin clipboard jika `Share` gagal/dibatalkan tidak perlu error).
   - _Trade-off_: Payload sangat kecil dan cepat untuk ratusan transaksi; hasil share berupa teks CSV (bukan file `.csv` terlampir).
2. **Tarik semua transaksi mentah periode ke HP + paket `expo-file-system` / `expo-sharing`**
   - Client mengunduh semua transaksi + item sebulan lalu menghitung dan menulis file `.csv` di HP.
   - _Trade-off_: File lampiran lebih rapi untuk dibuka langsung di Excel, namun payload jauh lebih besar dan butuh tambahan dependensi native. Ditolak untuk menjaga kesederhanaan Fase 2A.

## Rancangan

### 1. Kontrak (`packages/shared`)

- `packages/shared/src/validators/reports.ts`: tambah `periodReportQuerySchema` (`from: z.iso.datetime()`, `to: z.iso.datetime()`, `utcOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0)`, `.strict()`, `from < to`, selisih `<= 93 * 86_400_000`).
- `packages/shared/src/types/api.ts`: tambah `PeriodProductStat` (`{ name: string; qty: number; revenue: number }`), `PeriodDailyRow` (`{ date: string; totalOmzet: number; transactionCount: number }`), dan `PeriodReportDto` (`{ totalOmzet: number; transactionCount: number; averageTicket: number; topProducts: PeriodProductStat[]; dailyBreakdown: PeriodDailyRow[] }`).
- Tambah helper murni CSV (`packages/shared/src/csv.ts` atau di `packages/shared` subpath `./csv`? Lebih sederhana: di `apps/api` dan `apps/mobile` atau di `@starter/shared/reports` — biar satu sumber kebenaran formatting + escaping, letakkan `formatTransactionsCsv` di `packages/shared/src/csv.ts` dan ekspor sebagai `./csv`).

### 2. API (`apps/api`)

- `apps/api/src/services/reports.service.ts`:
  - `getPeriodReport(userId, { from, to, utcOffsetMinutes })`:
    - Query `transactions` milik `userId` dalam `[from, to)` + itemnya (`transactionItems`) atau agregasi terstruktur; hitung `totalOmzet`, `transactionCount`, `averageTicket`, `dailyBreakdown` (dikelompokkan ke tanggal lokal `YYYY-MM-DD` memakai `soldAt.getTime() + utcOffsetMinutes * 60_000`, urut tanggal terbaru dulu), dan `topProducts` (urut `qty` desc, `revenue` desc, `name` asc, maks 10).
    - Catatan builder: pakai query DB efisien (`transactions` + `transactionItems` untuk rentang ≤ 93 hari, atau SQL group-by jika jumlah baris besar — untuk skala toko kecil, 2 query dengan kolom minimal sudah <5 ms dan mudah digabung tanpa raw SQL timezone string; pastikan batas query tetap aman).
  - `exportTransactionsCsv(userId, { from, to, utcOffsetMinutes })`:
    - Query transaksi + item milik `userId` dalam `[from, to)` urut `soldAt` asc (batas aman 5.000 transaksi; jika melebihi lempar `HttpError(422, "EXPORT_TOO_LARGE", ...)`), format via `formatTransactionsCsv` (1 baris per transaksi: `no_receipt,sold_at_local,total,amount_paid,change,items`).
- `apps/api/src/routes/reports.routes.ts`:
  - `GET /summary` → validasi `periodReportQuerySchema`, balas `{ data: PeriodReportDto }`.
  - `GET /export` → validasi `periodReportQuerySchema`, set header `Content-Type: text/csv; charset=utf-8` dan `Content-Disposition: attachment; filename="laporan-kasir.csv"`, kirim string CSV.

### 3. Mobile (`apps/mobile`)

- `apps/mobile/src/features/reports/report.ts`:
  - `periodWindow(mode: "week" | "month", now?: Date)`:
    - `"week"`: dari awal hari `now - 6 hari` (00:00 lokal) s.d. akhir hari `now` (`+1 hari 00:00` lokal).
    - `"month"`: dari tanggal 1 bulan `now` (00:00 lokal) s.d. akhir hari `now` (`+1 hari 00:00` lokal). Jika tanggal > 31 atau rentang > 93 hari tidak mungkin terjadi (maks 31 hari).
  - `mergePeriodReport(localPendingOnly, server, utcOffsetMinutes)`:
    - Hanya baris lokal berstatus `pending` yang ditambahkan ke angka `server` saat online (mencegah kebocoran baris `synced` antar akun); saat offline (`server === null`), gunakan seluruh transaksi lokal (`pending` + `synced`) milik `userId`.
    - _Keputusan desain (trade-off)_: `PeriodReportDto` sengaja dibuat ringkas tanpa mengirim ratusan/ribuan UUID transaksi, sehingga penggabungan `pending` bersifat aditif (`server + pending`). Jika app crash tepat setelah server menerima batch namun sebelum SQLite ditandai `synced`, duplikasi sementara otomatis hilang begitu auto-sync berikutnya menerima `duplicates` dan menandai baris itu `synced`.
    - `dailyBreakdown` hanya menyertakan tanggal yang memiliki minimal 1 transaksi (hari tanpa penjualan tidak di-zero-fill agar daftar di layar mobile tetap ringkas).
- `apps/mobile/src/features/reports/store.ts`:
  - `getPeriodTransactions(from, to, userId)`: baca SQLite transaksi + item dalam `[from, to)` dengan isolasi `user_id = ? OR user_id IS NULL` (jika `!userId`, kembalikan kosong).
- `apps/mobile/src/features/reports/api.ts`, `queries.ts`, `hooks.ts`:
  - `fetchPeriodReport(from, to, utcOffsetMinutes, signal?)` dan `fetchPeriodCsv(from, to, utcOffsetMinutes, signal?)` (memakai `apiFetch` atau helper teks dengan `expo-origin` + cookie — builder cek apakah `apiFetch` mendukung response non-JSON `text/csv`, jika tidak tambahkan opsi `parse: "text"` atau fungsi kecil di `api/client.ts`).
  - `usePeriodReport(mode: "week" | "month")` dengan `enabled: Boolean(userId)` dan fallback offline ke SQLite.
  - `exportPeriodReport(mode, userId)`: coba `fetchPeriodCsv` dari server + tempel baris `pending` lokal. Fallback ke `getPeriodTransactions` SQLite **hanya** untuk error jaringan / `5xx`; error `422` (mis. `EXPORT_TOO_LARGE` > 5.000 baris) ditampilkan ke pengguna dan ekspor dibatalkan, sementara `401` memicu `refreshSession()` lalu fallback lokal agar pengguna tidak kehilangan akses ekspor offline. Hasil CSV dibagikan lewat `Share.share({ message: csv, title })` (jika `Share.share` gagal, salin ke clipboard dengan `Clipboard.setStringAsync` dan beri feedback ke user).
- `apps/mobile/src/app/laporan.tsx`:
  - Tambah tab segmented di atas: `Harian` | `7 Hari` | `Bulan Ini`.
  - Pada mode `7 Hari` / `Bulan Ini`: kartu ringkasan (Omzet, Transaksi, Rata-rata), tombol **Ekspor CSV**, daftar **Top 10 Produk Terlaris** (qty + omzet), dan **Rincian Per Hari** (tanggal lokal, jumlah transaksi, omzet).

### Verifikasi

- API tests (`reports-validator.test.ts`, `reports.test.ts`): validasi `periodReportQuerySchema` (<= 93 hari, offset bounds), `GET /api/reports/summary` (401, 422, isolasi akun, `dailyBreakdown` sesuai `utcOffsetMinutes`, `topProducts` maks 10 & rata-rata akurat), `GET /api/reports/export` (`text/csv`, formula injection escaping `=SUM` -> `'=SUM`).
- Mobile tests (`report-period.test.ts`): `periodWindow("week"|"month")`, `mergePeriodReport` (server + pending saja, tidak double-count, `synced` lokal diabaikan saat online), `formatTransactionsCsv` escaping, offline fallback tanpa error.
- Penuh: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm run doctor`, `pnpm test`.

## What's left to the builder

- Pilihan detail tata letak komponen di `laporan.tsx` (tetap ikuti komponen UI NativeWind yang sudah ada).
- Implementasi `apiFetch` text/CSV response tanpa merusak pemanggil JSON yang ada.
- Pembuatan plan detail dan eksekusi TDD.
