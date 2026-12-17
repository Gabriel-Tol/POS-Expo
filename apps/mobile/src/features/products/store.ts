import type {
  CreateProductInput,
  SyncProductItemInput,
  UpdateProductInput,
} from "@starter/shared/validators/products";
import { getDb } from "@/lib/db";
import { newId } from "@/lib/id";

// Local persistence for products. SQLite is the source of truth in Fase 1.
export type Product = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  createdAt: string;
  updatedAt: string;
  syncStatus?: "pending" | "synced";
};

type Row = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: "pending" | "synced";
};

function map(row: Row): Product {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    stock: row.stock,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: row.sync_status,
  };
}

export async function listProducts(search = ""): Promise<Product[]> {
  const db = await getDb();
  const term = search.trim();
  const rows = term
    ? await db.getAllAsync<Row>(
        "SELECT * FROM products WHERE deleted_at IS NULL AND name LIKE ? ORDER BY name COLLATE NOCASE",
        `%${term}%`,
      )
    : await db.getAllAsync<Row>(
        "SELECT * FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE",
      );
  return rows.map(map);
}

export async function createProduct(
  input: CreateProductInput,
): Promise<Product> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = newId();
  await db.runAsync(
    "INSERT INTO products (id, name, price, stock, created_at, updated_at, sync_status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
    id,
    input.name,
    input.price,
    input.stock,
    now,
    now,
  );
  const row = await db.getFirstAsync<Row>(
    "SELECT * FROM products WHERE id = ?",
    id,
  );
  return map(row!);
}

export async function updateProduct(
  id: string,
  input: UpdateProductInput,
): Promise<Product> {
  const db = await getDb();
  // One scoped statement: the row must still exist when it is written.
  const result = await db.runAsync(
    `UPDATE products SET
       name = COALESCE(?, name),
       price = COALESCE(?, price),
       stock = CASE WHEN ? THEN ? ELSE stock END,
       updated_at = ?,
       sync_status = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    input.name ?? null,
    input.price ?? null,
    input.stock !== undefined ? 1 : 0,
    input.stock ?? null,
    new Date().toISOString(),
    id,
  );
  if (result.changes === 0) throw new Error("Produk tidak ditemukan.");
  const row = await db.getFirstAsync<Row>(
    "SELECT * FROM products WHERE id = ?",
    id,
  );
  return map(row!);
}

export async function deleteProduct(id: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const result = await db.runAsync(
    "UPDATE products SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ? AND deleted_at IS NULL",
    now,
    now,
    id,
  );
  if (result.changes === 0) throw new Error("Produk tidak ditemukan.");
}

export async function countPendingProducts(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM products WHERE sync_status = 'pending'",
  );
  return row?.count ?? 0;
}

export async function listPendingProducts(
  limit = 100,
): Promise<SyncProductItemInput[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>(
    "SELECT * FROM products WHERE sync_status = 'pending' ORDER BY updated_at LIMIT ?",
    limit,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    price: row.price,
    stock: row.stock,
    deletedAt: row.deleted_at,
    updatedAt: row.updated_at,
  }));
}

export async function markProductsSynced(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const placeholders = ids.map(() => "?").join(",");
    // Mark pending products as synced
    await txn.runAsync(
      `UPDATE products SET sync_status = 'synced' WHERE id IN (${placeholders})`,
      ...ids,
    );
    // Purge synced tombstones (deleted_at IS NOT NULL)
    await txn.runAsync(
      `DELETE FROM products WHERE deleted_at IS NOT NULL AND sync_status = 'synced'`,
    );
  });
}

export async function applyServerCatalog(
  items: {
    id: string;
    name: string;
    price: number;
    stock: number | null;
    deletedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }[],
): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const item of items) {
      // Check if a local pending edit exists for this product
      const local = await txn.getFirstAsync<Row>(
        "SELECT id, sync_status FROM products WHERE id = ?",
        item.id,
      );
      if (local?.sync_status === "pending") {
        // Skip server update - local pending edit wins
        continue;
      }

      if (item.deletedAt !== null) {
        // Server deleted: soft-delete locally
        await txn.runAsync(
          `DELETE FROM products WHERE id = ? AND sync_status = 'synced'`,
          item.id,
        );
        continue;
      }

      // Upsert active product (synced or no local row)
      await txn.runAsync(
        `INSERT INTO products (id, name, price, stock, deleted_at, created_at, updated_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'synced')
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           price = excluded.price,
           stock = excluded.stock,
           deleted_at = excluded.deleted_at,
           updated_at = excluded.updated_at,
           sync_status = 'synced'`,
        item.id,
        item.name,
        item.price,
        item.stock,
        item.deletedAt,
        item.createdAt,
        item.updatedAt,
      );
    }
  });
}
