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

export const products = pgTable(
  "products",
  {
    // Client-supplied UUID keeps offline-created products stable across syncs.
    id: uuid("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    price: integer("price").notNull(),
    stock: integer("stock"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("products_updated_idx").on(table.updatedAt),
    index("products_name_idx").on(table.name),
  ],
);
