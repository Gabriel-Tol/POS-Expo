import { getDb } from "@/lib/db";
import {
  dayWindow,
  summarize,
  type DailyReport,
  type ItemRow,
  type TxnRow,
} from "./report";

export type { DailyReport, ItemRow, TxnRow };

export async function getDailyReport(day: Date): Promise<DailyReport> {
  const { from, to } = dayWindow(day);
  const db = await getDb();

  const [rows, itemRows] = await Promise.all([
    db.getAllAsync<TxnRow>(
      `SELECT id, no_receipt, total, amount_paid, change, sold_at, sync_status
       FROM transactions WHERE sold_at >= ? AND sold_at < ? ORDER BY sold_at DESC`,
      from,
      to,
    ),
    db.getAllAsync<ItemRow>(
      `SELECT i.transaction_id, i.product_name, i.price, i.qty
       FROM transaction_items i
       JOIN transactions t ON t.id = i.transaction_id
       WHERE t.sold_at >= ? AND t.sold_at < ?
       ORDER BY i.product_name`,
      from,
      to,
    ),
  ]);
  return summarize(rows, itemRows);
}

export async function getPeriodTransactions(
  from: string,
  to: string,
): Promise<{ rows: TxnRow[]; itemRows: ItemRow[] }> {
  const db = await getDb();

  const [rows, itemRows] = await Promise.all([
    db.getAllAsync<TxnRow>(
      `SELECT id, no_receipt, total, amount_paid, change, sold_at, sync_status
       FROM transactions WHERE sold_at >= ? AND sold_at < ? ORDER BY sold_at ASC`,
      from,
      to,
    ),
    db.getAllAsync<ItemRow>(
      `SELECT i.transaction_id, i.product_name, i.price, i.qty
       FROM transaction_items i
       JOIN transactions t ON t.id = i.transaction_id
       WHERE t.sold_at >= ? AND t.sold_at < ?
       ORDER BY i.product_name`,
      from,
      to,
    ),
  ]);
  return { rows, itemRows };
}
