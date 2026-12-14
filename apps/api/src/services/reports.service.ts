import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type {
  DailyReportDto,
  TransactionDto,
  TransactionItemDto,
} from "@starter/shared/types";
import type { DailyReportQueryInput } from "@starter/shared/validators/reports";
import { db } from "../db";
import { transactionItems, transactions } from "../db/schema";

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
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))
    .slice(0, 3);

  return {
    totalOmzet,
    transactionCount: rows.length,
    topProducts,
    transactions: dtos,
  };
}
