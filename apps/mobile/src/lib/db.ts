import * as SQLite from "expo-sqlite";

// The cashier works offline first: SQLite is the source of truth for products,
// transactions, and stock. Transactions sync to PostgreSQL in the background.
const DATABASE_NAME = "app.db";
const DATABASE_VERSION = 6;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function migrateDb(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  const current = row?.user_version ?? 0;
  if (current >= DATABASE_VERSION) return;

  await db.withExclusiveTransactionAsync(async (txn) => {
    let version = current;
    if (version < 1) {
      // No FK from transaction_items.product_id on purpose: products are
      // snapshot-named in items, so deleting a product keeps old receipts intact.
      await txn.execAsync(`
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
        PRAGMA user_version = 1;
      `);
      version = 1;
    }

    if (version < 2) {
      await txn.execAsync(`
        ALTER TABLE transactions ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE transactions ADD COLUMN user_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_transactions_sync_status ON transactions (sync_status);
        PRAGMA user_version = 2;
      `);
      version = 2;
    }

    if (version < 3) {
      await txn.execAsync(`
        ALTER TABLE products ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE products ADD COLUMN deleted_at TEXT;
        CREATE INDEX IF NOT EXISTS idx_products_sync_status ON products (sync_status);
        PRAGMA user_version = 3;
      `);
      version = 3;
    }

    if (version < 4) {
      await txn.execAsync(`
        CREATE TABLE cart_draft (
          user_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          name TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price > 0),
          qty INTEGER NOT NULL CHECK (qty > 0),
          stock INTEGER,
          position INTEGER NOT NULL,
          PRIMARY KEY (user_id, product_id)
        );
        PRAGMA user_version = 4;
      `);
      version = 4;
    }

    if (version < 5) {
      await txn.execAsync(`
        CREATE TABLE store_profile (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          store_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO store_profile (id, store_name, created_at, updated_at)
          SELECT 1, 'Toko Saya', datetime('now'), datetime('now')
          WHERE EXISTS (SELECT 1 FROM products)
             OR EXISTS (SELECT 1 FROM transactions);
        PRAGMA user_version = 5;
      `);
      version = 5;
    }

    if (version < 6) {
      await txn.execAsync(`
        ALTER TABLE cart_draft RENAME TO cart_draft_legacy;
        CREATE TABLE cart_draft (
          product_id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price > 0),
          qty INTEGER NOT NULL CHECK (qty > 0),
          stock INTEGER,
          position INTEGER NOT NULL
        );
        INSERT INTO cart_draft (product_id, name, price, qty, stock, position)
          SELECT product_id, name, price, qty, stock, position
          FROM (
            SELECT product_id, name, price, qty, stock, position,
              ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY position DESC) AS row_number
            FROM cart_draft_legacy
          )
          WHERE row_number = 1;
        PRAGMA user_version = 6;
      `);
    }
  });
}

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await db.execAsync("PRAGMA journal_mode = WAL;");
  await migrateDb(db);
  await db.execAsync("PRAGMA foreign_keys = ON;");
  return db;
}

// One shared connection, opened once per app run.
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= open();
  return dbPromise;
}
