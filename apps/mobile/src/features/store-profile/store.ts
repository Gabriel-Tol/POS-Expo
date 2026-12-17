import { getDb } from "@/lib/db";

export async function getStoreName(): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ store_name: string }>(
    "SELECT store_name FROM store_profile WHERE id = 1",
  );
  return row?.store_name ?? null;
}

export async function saveStoreName(name: string): Promise<void> {
  const storeName = name.trim();
  if (!storeName) throw new Error("Nama toko wajib diisi.");

  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO store_profile (id, store_name, created_at, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET store_name = excluded.store_name, updated_at = excluded.updated_at`,
    storeName,
    now,
    now,
  );
}
