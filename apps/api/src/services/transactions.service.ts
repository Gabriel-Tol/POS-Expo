import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type {
  Paginated,
  SyncTransactionsResult,
  TransactionDto,
  TransactionItemDto,
} from "@starter/shared/types";
import type {
  ListTransactionsInput,
  SyncTransactionsInput,
} from "@starter/shared/validators/transactions";
import { db } from "../db";
import { products, transactionItems, transactions } from "../db/schema";

const txnFields = {
  id: transactions.id,
  noReceipt: transactions.noReceipt,
  total: transactions.total,
  amountPaid: transactions.amountPaid,
  change: transactions.change,
  soldAt: transactions.soldAt,
  createdAt: transactions.createdAt,
};

// Idempotent batch ingestion keyed on client UUID. Items are inserted only for
// newly accepted transactions so retries never duplicate line items.
export async function syncTransactions(
  userId: string,
  input: SyncTransactionsInput,
): Promise<SyncTransactionsResult> {
  // Deduplicate by client UUID within the same batch so repeated IDs cannot
  // insert duplicate transaction_items for a single newly accepted transaction.
  const uniqueTransactions = Array.from(
    new Map(input.transactions.map((t) => [t.id, t])).values(),
  );

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(transactions)
      .values(
        uniqueTransactions.map((t) => ({
          id: t.id,
          userId,
          noReceipt: t.noReceipt,
          total: t.total,
          amountPaid: t.amountPaid,
          change: t.change,
          soldAt: new Date(t.soldAt),
        })),
      )
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id });

    const accepted = inserted.map((r) => r.id);
    const acceptedSet = new Set(accepted);

    const itemsToInsert = uniqueTransactions
      .filter((t) => acceptedSet.has(t.id))
      .flatMap((t) =>
        t.items.map((item) => ({
          transactionId: t.id,
          productId: item.productId,
          productName: item.productName,
          price: item.price,
          qty: item.qty,
        })),
      );
    if (itemsToInsert.length > 0) {
      await tx.insert(transactionItems).values(itemsToInsert);

      const qtyByProductId = new Map<string, number>();
      for (const item of itemsToInsert) {
        if (!item.productId) continue;
        qtyByProductId.set(
          item.productId,
          (qtyByProductId.get(item.productId) ?? 0) + item.qty,
        );
      }
      if (qtyByProductId.size > 0) {
        const now = new Date();
        for (const [productId, qty] of qtyByProductId) {
          await tx
            .update(products)
            .set({
              stock: sql`GREATEST(0, ${products.stock} - ${qty})`,
              updatedAt: now,
            })
            .where(and(eq(products.id, productId), isNotNull(products.stock)));
        }
      }
    }

    const missingIds = uniqueTransactions
      .map((t) => t.id)
      .filter((id) => !acceptedSet.has(id));
    if (missingIds.length === 0) return { accepted, duplicates: [] };

    // Only rows owned by this user count as duplicates; another user's UUID is
    // neither accepted nor leaked.
    const owned = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          inArray(transactions.id, missingIds),
          eq(transactions.userId, userId),
        ),
      );
    return { accepted, duplicates: owned.map((r) => r.id) };
  });
}

export async function listTransactions(
  userId: string,
  { limit, offset }: ListTransactionsInput,
): Promise<Paginated<TransactionDto>> {
  const rows = await db
    .select(txnFields)
    .from(transactions)
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.soldAt), desc(transactions.id))
    .limit(limit + 1)
    .offset(offset);

  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.id);
  const itemsByTxn = new Map<string, TransactionItemDto[]>();

  if (ids.length > 0) {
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
      .where(inArray(transactionItems.transactionId, ids));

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
    }
  }

  return {
    data: page.map((row) => ({
      id: row.id,
      noReceipt: row.noReceipt,
      total: row.total,
      amountPaid: row.amountPaid,
      change: row.change,
      soldAt: row.soldAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      items: itemsByTxn.get(row.id) ?? [],
    })),
    meta: { limit, offset, hasMore: rows.length > limit },
  };
}
