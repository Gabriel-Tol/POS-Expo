import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./user";

export const transactions = pgTable(
  "transactions",
  {
    // Client-supplied UUID is the sole idempotency key across retries.
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    noReceipt: varchar("no_receipt", { length: 40 }).notNull(),
    total: integer("total").notNull(),
    amountPaid: integer("amount_paid").notNull(),
    change: integer("change").notNull(),
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("transactions_user_sold_id_idx").on(
      table.userId,
      table.soldAt.desc(),
      table.id.desc(),
    ),
  ],
);

export const transactionItems = pgTable(
  "transaction_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    productId: uuid("product_id"),
    productName: varchar("product_name", { length: 120 }).notNull(),
    price: integer("price").notNull(),
    qty: integer("qty").notNull(),
  },
  (table) => [index("transaction_items_txn_idx").on(table.transactionId)],
);
