import { getDb } from "@/lib/db";
import { dayWindow, summarize, type DailyReport } from "./report";

export type { DailyReport };

// Sales of one local calendar day, read from SQLite (works offline).
export async function getDailyReport(
  day: Date,
  userId?: string | null,
): Promise<DailyReport> {
  if (!userId) return summarize([], []);

  const { from, to } = dayWindow(day);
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
       FROM transactions
       WHERE sold_at >= ? AND sold_at < ? AND (user_id = ? OR user_id IS NULL)
       ORDER BY sold_at DESC`,
      from,
      to,
      userId,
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
       WHERE t.sold_at >= ? AND t.sold_at < ? AND (t.user_id = ? OR t.user_id IS NULL)
       ORDER BY i.product_name`,
      from,
      to,
      userId,
    ),
  ]);
  return summarize(rows, itemRows);
}
