import { asc, gte, sql } from "drizzle-orm";
import type { ProductDto, SyncProductsResult } from "@starter/shared/types";
import type {
  ListProductsQueryInput,
  SyncProductItemInput,
  SyncProductsInput,
} from "@starter/shared/validators/products";
import { db } from "../db";
import { products } from "../db/schema";

export async function listProducts(
  query: ListProductsQueryInput,
): Promise<ProductDto[]> {
  const rows = await db
    .select()
    .from(products)
    .where(
      query.since ? gte(products.updatedAt, new Date(query.since)) : undefined,
    )
    .orderBy(asc(products.name), asc(products.id));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    price: row.price,
    stock: row.stock,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function syncProducts(
  userId: string,
  input: SyncProductsInput,
): Promise<SyncProductsResult> {
  // Keep only the newest entry per product ID if a batch contains duplicates.
  const deduped = new Map<string, SyncProductItemInput>();
  for (const item of input.products) {
    const prev = deduped.get(item.id);
    if (!prev || Date.parse(item.updatedAt) >= Date.parse(prev.updatedAt)) {
      deduped.set(item.id, item);
    }
  }
  const uniqueItems = Array.from(deduped.values());

  await db.transaction(async (tx) => {
    await tx
      .insert(products)
      .values(
        uniqueItems.map((item) => ({
          id: item.id,
          name: item.name,
          price: item.price,
          stock: item.stock,
          deletedAt: item.deletedAt ? new Date(item.deletedAt) : null,
          updatedAt: new Date(item.updatedAt),
          updatedBy: userId,
        })),
      )
      .onConflictDoUpdate({
        target: products.id,
        set: {
          name: sql`excluded.name`,
          price: sql`excluded.price`,
          stock: sql`excluded.stock`,
          deletedAt: sql`excluded.deleted_at`,
          updatedAt: sql`excluded.updated_at`,
          updatedBy: sql`excluded.updated_by`,
        },
        // Last-Write-Wins: never overwrite newer server state with a stale edit.
        setWhere: sql`${products.updatedAt} <= excluded.updated_at`,
      });
  });

  return { accepted: uniqueItems.map((item) => item.id) };
}
