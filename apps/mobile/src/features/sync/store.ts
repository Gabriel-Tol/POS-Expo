import type {
  SyncTransactionInput,
  SyncTransactionItemInput,
} from "@starter/shared/validators/transactions";
import { countPendingProducts } from "@/features/products/store";
import { getDb } from "@/lib/db";

type PendingTxnRow = {
  id: string;
  no_receipt: string;
  total: number;
  amount_paid: number;
  change: number;
  sold_at: string;
};

type PendingItemRow = {
  transaction_id: string;
  product_id: string | null;
  product_name: string;
  price: number;
  qty: number;
};

export async function countPendingTransactions(
  userId: string,
): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM transactions
     WHERE sync_status = 'pending' AND (user_id = ? OR user_id IS NULL)`,
    userId,
  );
  return row?.count ?? 0;
}

export async function listPendingTransactions(
  userId: string,
  limit = 25,
): Promise<SyncTransactionInput[]> {
  const db = await getDb();
  // Legacy Fase 1 rows have user_id IS NULL and are claimed by the active user;
  // another user's tagged rows stay isolated on device.
  const rows = await db.getAllAsync<PendingTxnRow>(
    `SELECT id, no_receipt, total, amount_paid, change, sold_at
     FROM transactions
     WHERE sync_status = 'pending' AND (user_id = ? OR user_id IS NULL)
     ORDER BY sold_at ASC
     LIMIT ?`,
    userId,
    limit,
  );
  if (rows.length === 0) return [];

  const placeholders = rows.map(() => "?").join(", ");
  const itemRows = await db.getAllAsync<PendingItemRow>(
    `SELECT transaction_id, product_id, product_name, price, qty
     FROM transaction_items
     WHERE transaction_id IN (${placeholders})`,
    ...rows.map((r) => r.id),
  );

  const itemsByTxn = new Map<string, SyncTransactionItemInput[]>();
  for (const item of itemRows) {
    const list = itemsByTxn.get(item.transaction_id) ?? [];
    list.push({
      productId: item.product_id,
      productName: item.product_name,
      price: item.price,
      qty: item.qty,
    });
    itemsByTxn.set(item.transaction_id, list);
  }

  return rows.flatMap((row) => {
    const items = itemsByTxn.get(row.id) ?? [];
    if (items.length === 0) return [];
    return [
      {
        id: row.id,
        noReceipt: row.no_receipt,
        total: row.total,
        amountPaid: row.amount_paid,
        change: row.change,
        soldAt: row.sold_at,
        items,
      },
    ];
  });
}

export async function markTransactionsSynced(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const placeholders = ids.map(() => "?").join(", ");
  await db.runAsync(
    `UPDATE transactions SET sync_status = 'synced' WHERE id IN (${placeholders})`,
    ...ids,
  );
}

export { countPendingProducts };
