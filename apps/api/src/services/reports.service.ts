import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type {
  CsvTransactionItem,
  CsvTransactionRow,
} from "@starter/shared/csv";
import { formatTransactionsCsv, localDateKey } from "@starter/shared/csv";
import type {
  DailyReportDto,
  PeriodDailyRow,
  PeriodReportDto,
  TransactionDto,
  TransactionItemDto,
} from "@starter/shared/types";
import type {
  DailyReportQueryInput,
  PeriodReportQueryInput,
} from "@starter/shared/validators/reports";
import { db } from "../db";
import { transactionItems, transactions } from "../db/schema";
import { HttpError } from "../lib/http-error";

// An export builds one CSV row per transaction, so cap it before the response
// body can grow past what a phone share sheet should carry.
export const MAX_EXPORT_ROWS = 5000;

const txnFields = {
  id: transactions.id,
  noReceipt: transactions.noReceipt,
  total: transactions.total,
  amountPaid: transactions.amountPaid,
  change: transactions.change,
  soldAt: transactions.soldAt,
  createdAt: transactions.createdAt,
};

export async function getDailyReport(
  userId: string,
  { from, to }: DailyReportQueryInput,
): Promise<DailyReportDto> {
  const rows = await db
    .select(txnFields)
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        gte(transactions.soldAt, new Date(from)),
        lt(transactions.soldAt, new Date(to)),
      ),
    )
    .orderBy(desc(transactions.soldAt), desc(transactions.id));

  if (rows.length === 0) {
    return {
      totalOmzet: 0,
      transactionCount: 0,
      topProducts: [],
      transactions: [],
    };
  }

  const ids = rows.map((r) => r.id);
  const itemRows = await db
    .select({
      id: transactionItems.id,
      transactionId: transactionItems.transactionId,
      productId: transactionItems.productId,
      productName: transactionItems.productName,
      price: transactionItems.price,
      qty: transactionItems.qty,
    })
    .from(transactionItems)
    .where(inArray(transactionItems.transactionId, ids))
    .orderBy(asc(transactionItems.productName));

  const itemsByTxn = new Map<string, TransactionItemDto[]>();
  const qtyByName = new Map<string, number>();

  for (const item of itemRows) {
    const list = itemsByTxn.get(item.transactionId) ?? [];
    list.push({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      price: item.price,
      qty: item.qty,
    });
    itemsByTxn.set(item.transactionId, list);
    qtyByName.set(
      item.productName,
      (qtyByName.get(item.productName) ?? 0) + item.qty,
    );
  }

  const dtos: TransactionDto[] = rows.map((row) => ({
    id: row.id,
    noReceipt: row.noReceipt,
    total: row.total,
    amountPaid: row.amountPaid,
    change: row.change,
    soldAt: row.soldAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    items: itemsByTxn.get(row.id) ?? [],
  }));

  const totalOmzet = rows.reduce((sum, row) => sum + row.total, 0);
  const topProducts = [...qtyByName.entries()]
    .map(([name, qty]) => ({ name, qty }))
    .sort((a, b) => b.qty - a.qty || compareName(a.name, b.name))
    .slice(0, 3);

  return {
    totalOmzet,
    transactionCount: rows.length,
    topProducts,
    transactions: dtos,
  };
}

// Plain code-unit order: localeCompare varies with the host locale.
function compareName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type PeriodItemRow = {
  transactionId: string;
  productName: string;
  price: number;
  qty: number;
};

async function loadPeriodRows(
  userId: string,
  from: string,
  to: string,
  limit?: number,
) {
  const base = db
    .select(txnFields)
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        gte(transactions.soldAt, new Date(from)),
        lt(transactions.soldAt, new Date(to)),
      ),
    )
    .orderBy(asc(transactions.soldAt), asc(transactions.id));

  // One extra row is enough to detect that the cap was exceeded; bail
  // before pulling transaction_items when the export is already oversized.
  const rows = await (limit === undefined ? base : base.limit(limit + 1));
  if (rows.length === 0 || (limit !== undefined && rows.length > limit)) {
    return { rows, itemRows: [] as PeriodItemRow[] };
  }

  const itemRows = await db
    .select({
      transactionId: transactionItems.transactionId,
      productName: transactionItems.productName,
      price: transactionItems.price,
      qty: transactionItems.qty,
    })
    .from(transactionItems)
    .where(
      inArray(
        transactionItems.transactionId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(transactionItems.productName));

  return { rows, itemRows };
}

export async function getPeriodReport(
  userId: string,
  input: PeriodReportQueryInput,
): Promise<PeriodReportDto> {
  const { rows, itemRows } = await loadPeriodRows(
    userId,
    input.from,
    input.to,
  );
  if (rows.length === 0) {
    return {
      totalOmzet: 0,
      transactionCount: 0,
      averageTicket: 0,
      topProducts: [],
      dailyBreakdown: [],
    };
  }

  const daily = new Map<string, PeriodDailyRow>();
  for (const row of rows) {
    const date = localDateKey(row.soldAt, input.utcOffsetMinutes);
    const bucket = daily.get(date) ?? {
      date,
      totalOmzet: 0,
      transactionCount: 0,
    };
    bucket.totalOmzet += row.total;
    bucket.transactionCount += 1;
    daily.set(date, bucket);
  }

  const products = new Map<string, { qty: number; revenue: number }>();
  for (const item of itemRows) {
    const bucket = products.get(item.productName) ?? { qty: 0, revenue: 0 };
    bucket.qty += item.qty;
    bucket.revenue += item.price * item.qty;
    products.set(item.productName, bucket);
  }

  const totalOmzet = rows.reduce((sum, row) => sum + row.total, 0);
  const transactionCount = rows.length;

  return {
    totalOmzet,
    transactionCount,
    averageTicket: Math.round(totalOmzet / transactionCount),
    topProducts: [...products.entries()]
      .map(([name, stat]) => ({ name, qty: stat.qty, revenue: stat.revenue }))
      .sort(
        (a, b) =>
          b.qty - a.qty || b.revenue - a.revenue || compareName(a.name, b.name),
      )
      .slice(0, 10),
    dailyBreakdown: [...daily.values()].sort((a, b) =>
      compareName(b.date, a.date),
    ),
  };
}

export async function exportTransactionsCsv(
  userId: string,
  input: PeriodReportQueryInput,
  maxRows = MAX_EXPORT_ROWS,
): Promise<string> {
  const { rows, itemRows } = await loadPeriodRows(
    userId,
    input.from,
    input.to,
    maxRows,
  );
  if (rows.length > maxRows) {
    throw new HttpError(
      422,
      "EXPORT_TOO_LARGE",
      "Terlalu banyak transaksi untuk diekspor sekaligus. Persempit rentang tanggal.",
    );
  }

  const itemsByTxn = new Map<string, CsvTransactionItem[]>();
  for (const item of itemRows) {
    const list = itemsByTxn.get(item.transactionId) ?? [];
    list.push({
      productName: item.productName,
      price: item.price,
      qty: item.qty,
    });
    itemsByTxn.set(item.transactionId, list);
  }

  const csvRows: CsvTransactionRow[] = rows.map((row) => ({
    noReceipt: row.noReceipt,
    soldAt: row.soldAt.toISOString(),
    total: row.total,
    amountPaid: row.amountPaid,
    change: row.change,
    items: itemsByTxn.get(row.id) ?? [],
  }));

  return formatTransactionsCsv(csvRows, input.utcOffsetMinutes);
}
