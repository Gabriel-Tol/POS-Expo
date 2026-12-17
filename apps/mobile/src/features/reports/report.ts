import type {
  DailyReportDto,
  PeriodDailyRow,
  PeriodReportDto,
} from "@starter/shared/types";
import {
  formatTransactionsCsv,
  localDateKey,
  type CsvTransactionRow,
} from "@starter/shared/csv";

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
    qtyByName.set(
      row.product_name,
      (qtyByName.get(row.product_name) ?? 0) + row.qty,
    );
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

export type PeriodMode = "week" | "month";

// Plain code-unit order so results never depend on the host locale.
function compareName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// [from, to) in device-local time: a rolling 7 days, or the 1st through
// tomorrow. Calendar fields are used instead of ±86 400 000 ms so a DST
// change cannot shift the boundary off local midnight.
export function periodWindow(
  mode: PeriodMode,
  now: Date = new Date(),
): { from: string; to: string; utcOffsetMinutes: number } {
  const from =
    mode === "week"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
      : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    utcOffsetMinutes: -now.getTimezoneOffset(),
  };
}

export function summarizePeriod(
  rows: TxnRow[],
  itemRows: ItemRow[],
  utcOffsetMinutes: number,
): PeriodReportDto {
  const products = new Map<string, { qty: number; revenue: number }>();
  for (const item of itemRows) {
    const bucket = products.get(item.product_name) ?? { qty: 0, revenue: 0 };
    bucket.qty += item.qty;
    bucket.revenue += item.price * item.qty;
    products.set(item.product_name, bucket);
  }

  const daily = new Map<string, PeriodDailyRow>();
  for (const row of rows) {
    const date = localDateKey(row.sold_at, utcOffsetMinutes);
    const bucket = daily.get(date) ?? {
      date,
      totalOmzet: 0,
      transactionCount: 0,
    };
    bucket.totalOmzet += row.total;
    bucket.transactionCount += 1;
    daily.set(date, bucket);
  }

  const totalOmzet = rows.reduce((sum, row) => sum + row.total, 0);
  return {
    totalOmzet,
    transactionCount: rows.length,
    averageTicket: rows.length === 0 ? 0 : Math.round(totalOmzet / rows.length),
    topProducts: rankProducts(products),
    dailyBreakdown: rankDaily(daily),
  };
}

function rankProducts(
  products: Map<string, { qty: number; revenue: number }>,
): PeriodReportDto["topProducts"] {
  return [...products.entries()]
    .map(([name, stat]) => ({ name, qty: stat.qty, revenue: stat.revenue }))
    .sort(
      (a, b) =>
        b.qty - a.qty || b.revenue - a.revenue || compareName(a.name, b.name),
    )
    .slice(0, 10);
}

function rankDaily(daily: Map<string, PeriodDailyRow>): PeriodDailyRow[] {
  return [...daily.values()].sort((a, b) => compareName(b.date, a.date));
}

// The period summary carries no transaction ids, so a local row that reached
// the server just before a crash would be counted twice until the next sync
// marks it `synced` — accepted here to keep the payload a few hundred bytes
// instead of thousands of ids.
export function mergePeriodReport(
  rows: TxnRow[],
  itemRows: ItemRow[],
  server: PeriodReportDto | null,
  utcOffsetMinutes: number,
): PeriodReportDto {
  if (!server) return summarizePeriod(rows, itemRows, utcOffsetMinutes);

  const pendingIds = new Set(
    rows.filter((row) => row.sync_status === "pending").map((row) => row.id),
  );
  const pendingRows = rows.filter((row) => pendingIds.has(row.id));
  const pendingItems = itemRows.filter((item) =>
    pendingIds.has(item.transaction_id),
  );

  const totalOmzet =
    server.totalOmzet + pendingRows.reduce((sum, row) => sum + row.total, 0);
  const transactionCount = server.transactionCount + pendingRows.length;

  const products = new Map<string, { qty: number; revenue: number }>();
  for (const stat of server.topProducts) {
    products.set(stat.name, { qty: stat.qty, revenue: stat.revenue });
  }
  for (const item of pendingItems) {
    const bucket = products.get(item.product_name) ?? { qty: 0, revenue: 0 };
    bucket.qty += item.qty;
    bucket.revenue += item.price * item.qty;
    products.set(item.product_name, bucket);
  }

  const daily = new Map<string, PeriodDailyRow>();
  for (const row of server.dailyBreakdown) {
    daily.set(row.date, { ...row });
  }
  for (const row of pendingRows) {
    const date = localDateKey(row.sold_at, utcOffsetMinutes);
    const bucket = daily.get(date) ?? {
      date,
      totalOmzet: 0,
      transactionCount: 0,
    };
    bucket.totalOmzet += row.total;
    bucket.transactionCount += 1;
    daily.set(date, bucket);
  }

  return {
    totalOmzet,
    transactionCount,
    averageTicket:
      transactionCount === 0 ? 0 : Math.round(totalOmzet / transactionCount),
    topProducts: rankProducts(products),
    dailyBreakdown: rankDaily(daily),
  };
}

export function buildPeriodCsv(
  rows: TxnRow[],
  itemRows: ItemRow[],
  utcOffsetMinutes: number,
  includeHeader = true,
): string {
  const itemsByTxn = new Map<string, CsvTransactionRow["items"]>();
  for (const item of itemRows) {
    const list = itemsByTxn.get(item.transaction_id) ?? [];
    list.push({
      productName: item.product_name,
      price: item.price,
      qty: item.qty,
    });
    itemsByTxn.set(item.transaction_id, list);
  }

  return formatTransactionsCsv(
    rows.map((row) => ({
      noReceipt: row.no_receipt,
      soldAt: row.sold_at,
      total: row.total,
      amountPaid: row.amount_paid,
      change: row.change,
      items: itemsByTxn.get(row.id) ?? [],
    })),
    utcOffsetMinutes,
    includeHeader,
  );
}
