import type { DailyReportDto } from "@starter/shared/types";

// Pure report math — no SQLite here — so the aggregation is unit-testable.
export type TxnRow = {
  id: string;
  no_receipt: string;
  total: number;
  amount_paid: number;
  change: number;
  sold_at: string;
  sync_status: "pending" | "synced";
};
export type ItemRow = {
  transaction_id: string;
  product_name: string;
  price: number;
  qty: number;
};

export type ReportItem = { name: string; price: number; qty: number };
export type ReportTransaction = TxnRow & { items: ReportItem[] };
export type DailyReport = {
  totalOmzet: number;
  transactionCount: number;
  topProducts: { name: string; qty: number }[];
  transactions: ReportTransaction[];
};

// Local calendar day (YYYY-MM-DD) — used as the query key for a day.
export function dayKey(day: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${p(day.getMonth() + 1)}-${p(day.getDate())}`;
}

export function dayWindow(day: Date): { from: string; to: string } {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function summarize(rows: TxnRow[], itemRows: ItemRow[]): DailyReport {
  const itemsByTxn = new Map<string, ReportItem[]>();
  const qtyByName = new Map<string, number>();
  for (const row of itemRows) {
    const item: ReportItem = {
      name: row.product_name,
      price: row.price,
      qty: row.qty,
    };
    const list = itemsByTxn.get(row.transaction_id) ?? [];
    list.push(item);
    itemsByTxn.set(row.transaction_id, list);
    qtyByName.set(row.product_name, (qtyByName.get(row.product_name) ?? 0) + row.qty);
  }

  const transactions = rows.map((row) => ({
    ...row,
    items: itemsByTxn.get(row.id) ?? [],
  }));

  return {
    totalOmzet: rows.reduce((sum, row) => sum + row.total, 0),
    transactionCount: rows.length,
    topProducts: [...qtyByName.entries()]
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))
      .slice(0, 3),
    transactions,
  };
}

export function mergeDailyReport(
  local: DailyReport,
  server: DailyReportDto | null,
): DailyReport {
  if (!server) return local;

  const byId = new Map<string, { txn: TxnRow; items: ItemRow[] }>();

  for (const txn of local.transactions) {
    if (txn.sync_status !== "pending") continue;
    const { items, ...row } = txn;
    byId.set(txn.id, {
      txn: row,
      items: items.map((item) => ({
        transaction_id: txn.id,
        product_name: item.name,
        price: item.price,
        qty: item.qty,
      })),
    });
  }

  for (const txn of server.transactions) {
    byId.set(txn.id, {
      txn: {
        id: txn.id,
        no_receipt: txn.noReceipt,
        total: txn.total,
        amount_paid: txn.amountPaid,
        change: txn.change,
        sold_at: txn.soldAt,
        sync_status: "synced",
      },
      items: txn.items.map((item) => ({
        transaction_id: txn.id,
        product_name: item.productName,
        price: item.price,
        qty: item.qty,
      })),
    });
  }

  const merged = [...byId.values()].sort(
    (a, b) =>
      Date.parse(b.txn.sold_at) - Date.parse(a.txn.sold_at) ||
      (b.txn.id > a.txn.id ? 1 : b.txn.id < a.txn.id ? -1 : 0),
  );
  return summarize(
    merged.map((entry) => entry.txn),
    merged.flatMap((entry) => entry.items),
  );
}
