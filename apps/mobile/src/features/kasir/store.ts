import {
  checkoutSchema,
  type CheckoutInput,
} from "@starter/shared/validators/products";
import { getDb } from "@/lib/db";
import { newId } from "@/lib/id";

export type Receipt = {
  id: string;
  noReceipt: string;
  total: number;
  amountPaid: number;
  change: number;
  soldAt: string;
  items: { name: string; price: number; qty: number }[];
};

function receiptNo(date: Date): string {
  // TRX-YYMMDD-HHMMSSmmm: unique enough for a single-device cashier.
  const p = (n: number, len = 2) => String(n).padStart(len, "0");
  return `TRX-${p(date.getFullYear() % 100)}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${p(date.getMilliseconds(), 3)}`;
}

// Writes the sale and the stock decrements in one SQLite transaction: either
// everything is saved or nothing is. SQLite is the source of truth (Fase 1).
export async function saveTransaction(
  input: CheckoutInput,
  userId: string | null = null,
): Promise<Receipt> {
  const parsed = checkoutSchema.parse(input);
  const total = parsed.lines.reduce(
    (sum, line) => sum + line.price * line.qty,
    0,
  );
  if (parsed.amountPaid < total)
    throw new Error("Uang diterima kurang dari total.");

  const db = await getDb();
  const now = new Date();
  const soldAt = now.toISOString();
  const id = newId();
  const noReceipt = receiptNo(now);

  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const line of parsed.lines) {
      const row = await txn.getFirstAsync<{ stock: number | null }>(
        "SELECT stock FROM products WHERE id = ?",
        line.productId,
      );
      if (!row) throw new Error(`Produk "${line.name}" sudah tidak ada.`);
      if (row.stock !== null) {
        if (row.stock < line.qty)
          throw new Error(`Stok "${line.name}" tersisa ${row.stock}.`);
        await txn.runAsync(
          "UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?",
          line.qty,
          soldAt,
          line.productId,
        );
      }
    }
    await txn.runAsync(
      "INSERT INTO transactions (id, user_id, no_receipt, total, amount_paid, change, sold_at, created_at, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')",
      id,
      userId,
      noReceipt,
      total,
      parsed.amountPaid,
      parsed.amountPaid - total,
      soldAt,
      soldAt,
    );
    for (const line of parsed.lines) {
      await txn.runAsync(
        "INSERT INTO transaction_items (id, transaction_id, product_id, product_name, price, qty) VALUES (?, ?, ?, ?, ?, ?)",
        newId(),
        id,
        line.productId,
        line.name,
        line.price,
        line.qty,
      );
    }
    if (userId) {
      await txn.runAsync("DELETE FROM cart_draft WHERE user_id = ?", userId);
    }
  });

  return {
    id,
    noReceipt,
    total,
    amountPaid: parsed.amountPaid,
    change: parsed.amountPaid - total,
    soldAt,
    items: parsed.lines.map((line) => ({
      name: line.name,
      price: line.price,
      qty: line.qty,
    })),
  };
}
