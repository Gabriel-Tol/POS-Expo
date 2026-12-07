# Plan — Implementasi Fase 1 Kasir (offline-first)

Warna: `#F8F9FA` (background) · `#4A90D9` (accent/ring) · `#1A73E8` (primary).

- [x] Setup: deps, `.env.local`, Docker PostgreSQL, migrasi
- [x] `npx expo install expo-sqlite` (+ plugin di `app.config.ts`)
- [x] Tema: `src/global.css` + `src/lib/theme.ts` (3 warna)
- [x] `src/lib/db.ts` (SQLite + migrasi DDL), `src/lib/money.ts`, `src/lib/id.ts`
- [x] Fitur Produk: store → queries → hooks → form/item → layar `produk.tsx`
- [x] Fitur Kasir: kartu (cart.ts), store simpan transaksi + stok → layar `kasir.tsx`
- [x] Fitur Laporan: ringkasan harian → layar `laporan.tsx`
- [x] Home (`index.tsx`): ganti placeholder; daftarkan layar di `_layout.tsx`
- [x] Hapus `.maestro/starter.yaml`, tambah `.maestro/kasir.yaml`
- [x] Test unit (money, cart, ringkasan laporan, product form) — 24 lulus
- [x] `pnpm check` (lint/typecheck/18 API + 24 mobile test), `pnpm build`, `pnpm run doctor`
- [ ] `pnpm test:e2e` — butuh emulator/simulator + Maestro terpasang

Verifikasi: `pnpm check` lulus kecuali 2 test root `tests/variant.test.mjs` yang gagal karena `EPERM` symlink di Windows (pre-existing, terbukti gagal juga tanpa perubahan ini).

Catatan: endpoint API produk/transaksi sengaja ditunda ke Fase 1.1 (sync) sesuai PRD — Fase 1 menyimpan semua data di SQLite lokal.
