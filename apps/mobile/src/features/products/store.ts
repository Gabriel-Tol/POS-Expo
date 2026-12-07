import type {
  CreateProductInput,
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
};

type Row = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  created_at: string;
  updated_at: string;
};

function map(row: Row): Product {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    stock: row.stock,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listProducts(search = ""): Promise<Product[]> {
  const db = await getDb();
  const term = search.trim();
  const rows = term
    ? await db.getAllAsync<Row>(
        "SELECT * FROM products WHERE name LIKE ? ORDER BY name COLLATE NOCASE",
        `%${term}%`,
      )
    : await db.getAllAsync<Row>(
        "SELECT * FROM products ORDER BY name COLLATE NOCASE",
      );
  return rows.map(map);
}

export async function createProduct(input: CreateProductInput): Promise<Product> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = newId();
  await db.runAsync(
    "INSERT INTO products (id, name, price, stock, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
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
       updated_at = ?
     WHERE id = ?`,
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
  const result = await db.runAsync("DELETE FROM products WHERE id = ?", id);
  if (result.changes === 0) throw new Error("Produk tidak ditemukan.");
}
