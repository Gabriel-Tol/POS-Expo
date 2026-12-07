import * as SQLite from "expo-sqlite";

// The cashier works offline first: SQLite is the source of truth for products,
// transactions, and stock. The API sync layer arrives in Fase 1.1.
const DATABASE_NAME = "app.db";
const DATABASE_VERSION = 1;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await db.execAsync("PRAGMA journal_mode = WAL;");
  const row = await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  if ((row?.user_version ?? 0) < DATABASE_VERSION) {
    // No FK from transaction_items.product_id on purpose: products are
    // snapshot-named in items, so deleting a product keeps old receipts intact.
    await db.execAsync(`
      CREATE TABLE products (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        price INTEGER NOT NULL CHECK (price > 0),
        stock INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY NOT NULL,
        no_receipt TEXT NOT NULL UNIQUE,
        total INTEGER NOT NULL,
        amount_paid INTEGER NOT NULL,
        change INTEGER NOT NULL,
        sold_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE transaction_items (
        id TEXT PRIMARY KEY NOT NULL,
        transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        product_id TEXT,
        product_name TEXT NOT NULL,
        price INTEGER NOT NULL,
        qty INTEGER NOT NULL
      );
      CREATE INDEX idx_transactions_sold_at ON transactions (sold_at);
      PRAGMA user_version = ${DATABASE_VERSION};
    `);
  }
  await db.execAsync("PRAGMA foreign_keys = ON;");
  return db;
}

// One shared connection, opened once per app run.
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= open();
  return dbPromise;
}
