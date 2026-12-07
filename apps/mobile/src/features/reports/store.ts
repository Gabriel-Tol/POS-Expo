import { getDb } from "@/lib/db";
import { summarize, type DailyReport } from "./report";

export type { DailyReport };

// Sales of one local calendar day, read from SQLite (works offline).
export async function getDailyReport(day: Date): Promise<DailyReport> {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const from = start.toISOString();
  const to = end.toISOString();

  const db = await getDb();
  const [rows, itemRows] = await Promise.all([
    db.getAllAsync<{
      id: string;
      no_receipt: string;
      total: number;
      amount_paid: number;
      change: number;
      sold_at: string;
      sync_status: "pending" | "synced";
    }>(
      `SELECT id, no_receipt, total, amount_paid, change, sold_at, sync_status
       FROM transactions WHERE sold_at >= ? AND sold_at < ?
       ORDER BY sold_at DESC`,
      from,
      to,
    ),
    db.getAllAsync<{
      transaction_id: string;
      product_name: string;
      price: number;
      qty: number;
    }>(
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
