import { getDb } from "@/lib/db";
import type { CartLine } from "./cart";

export function enqueueCartDraftWrite(
  previous: Promise<void>,
  write: () => Promise<void>,
): Promise<void> {
  return previous.catch(() => undefined).then(write);
}

type CartDraftRow = {
  user_id: string;
  product_id: string;
  name: string;
  price: number;
  qty: number;
  stock: number | null;
};

export async function readCartDraft(userId: string): Promise<CartLine[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<CartDraftRow>(
    "SELECT user_id, product_id, name, price, qty, stock FROM cart_draft WHERE user_id = ? ORDER BY position",
    userId,
  );
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    price: row.price,
    qty: row.qty,
    stock: row.stock,
  }));
}

export async function writeCartDraft(
  userId: string,
  lines: CartLine[],
): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync("DELETE FROM cart_draft WHERE user_id = ?", userId);
    for (const [position, line] of lines.entries()) {
      await txn.runAsync(
        "INSERT INTO cart_draft (user_id, product_id, name, price, qty, stock, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
        userId,
        line.productId,
        line.name,
        line.price,
        line.qty,
        line.stock,
        position,
      );
    }
  });
}
