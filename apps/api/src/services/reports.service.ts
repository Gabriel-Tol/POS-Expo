import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type {
  CsvTransactionItem,
  CsvTransactionRow,
} from "@starter/shared/csv";
import { formatTransactionsCsv, localDateKey } from "@starter/shared/csv";
import type {
  DailyReportDto,
  PeriodCashierRow,
  PeriodDailyRow,
  PeriodReportDto,
  TransactionDto,
  TransactionItemDto,
} from "@starter/shared/types";
import type {
  AdminDailyReportQueryInput,
  AdminPeriodReportQueryInput,
  DailyReportQueryInput,
  PeriodReportQueryInput,
} from "@starter/shared/validators/reports";
import { db } from "../db";
import { transactionItems, transactions, user } from "../db/schema";
import { HttpError } from "../lib/http-error";

// An export builds one CSV row per transaction, so cap it before the response
// body can grow past what a phone share sheet should carry.
export const MAX_EXPORT_ROWS = 5000;

const txnFields = {
  id: transactions.id,
  userId: transactions.userId,
  cashierName: user.name,
  noReceipt: transactions.noReceipt,
  total: transactions.total,
  amountPaid: transactions.amountPaid,
  change: transactions.change,
  soldAt: transactions.soldAt,
  createdAt: transactions.createdAt,
};

function buildReportWhere(from: string, to: string, userId?: string) {
  const bounds = [
    gte(transactions.soldAt, new Date(from)),
    lt(transactions.soldAt, new Date(to)),
  ];
  if (userId) bounds.unshift(eq(transactions.userId, userId));
  return and(...bounds);
}

async function computeDailyReport(
  from: string,
  to: string,
  userId?: string,
  includeCashier = false,
): Promise<DailyReportDto> {
  const rows = await db
    .select(txnFields)
    .from(transactions)
    .leftJoin(user, eq(transactions.userId, user.id))
    .where(buildReportWhere(from, to, userId))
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
    ...(includeCashier ? { cashierName: row.cashierName ?? "Kasir" } : {}),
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

export async function getDailyReport(
  userId: string,
  { from, to }: DailyReportQueryInput,
): Promise<DailyReportDto> {
  return computeDailyReport(from, to, userId, false);
}

export async function getAnyDailyReport({
  from,
  to,
  cashierId,
}: AdminDailyReportQueryInput): Promise<DailyReportDto> {
  return computeDailyReport(from, to, cashierId, true);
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
  from: string,
  to: string,
  userId?: string,
  limit?: number,
) {
  const base = db
    .select(txnFields)
    .from(transactions)
    .leftJoin(user, eq(transactions.userId, user.id))
    .where(buildReportWhere(from, to, userId))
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

async function computePeriodReport(
  input: PeriodReportQueryInput,
  userId?: string,
  includeCashierBreakdown = false,
): Promise<PeriodReportDto> {
  const { rows, itemRows } = await loadPeriodRows(
    input.from,
    input.to,
    userId,
  );
  if (rows.length === 0) {
    return {
      totalOmzet: 0,
      transactionCount: 0,
      averageTicket: 0,
      topProducts: [],
      dailyBreakdown: [],
      ...(includeCashierBreakdown ? { cashierBreakdown: [] } : {}),
    };
  }

  const daily = new Map<string, PeriodDailyRow>();
  const cashiers = new Map<string, PeriodCashierRow>();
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

    if (includeCashierBreakdown) {
      const cashier = cashiers.get(row.userId) ?? {
        userId: row.userId,
        name: row.cashierName ?? "Kasir",
        totalOmzet: 0,
        transactionCount: 0,
      };
      cashier.totalOmzet += row.total;
      cashier.transactionCount += 1;
      cashiers.set(row.userId, cashier);
    }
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
    ...(includeCashierBreakdown
      ? {
          cashierBreakdown: [...cashiers.values()].sort(
            (a, b) =>
              b.totalOmzet - a.totalOmzet ||
              b.transactionCount - a.transactionCount ||
              compareName(a.name, b.name),
          ),
        }
      : {}),
  };
}

export async function getPeriodReport(
  userId: string,
  input: PeriodReportQueryInput,
): Promise<PeriodReportDto> {
  return computePeriodReport(input, userId, false);
}

export async function getAnyPeriodReport(
  input: AdminPeriodReportQueryInput,
): Promise<PeriodReportDto> {
  return computePeriodReport(input, input.cashierId, true);
}

async function computeExportCsv(
  input: PeriodReportQueryInput,
  userId?: string,
  includeCashier = false,
  maxRows = MAX_EXPORT_ROWS,
): Promise<string> {
  const { rows, itemRows } = await loadPeriodRows(
    input.from,
    input.to,
    userId,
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
    ...(includeCashier ? { cashierName: row.cashierName ?? "Kasir" } : {}),
    soldAt: row.soldAt.toISOString(),
    total: row.total,
    amountPaid: row.amountPaid,
    change: row.change,
    items: itemsByTxn.get(row.id) ?? [],
  }));

  return formatTransactionsCsv(
    csvRows,
    input.utcOffsetMinutes,
    true,
    includeCashier,
  );
}

export async function exportTransactionsCsv(
  userId: string,
  input: PeriodReportQueryInput,
  maxRows = MAX_EXPORT_ROWS,
): Promise<string> {
  return computeExportCsv(input, userId, false, maxRows);
}

export async function exportAnyTransactionsCsv(
  input: AdminPeriodReportQueryInput,
  maxRows = MAX_EXPORT_ROWS,
): Promise<string> {
  return computeExportCsv(input, input.cashierId, true, maxRows);
}
