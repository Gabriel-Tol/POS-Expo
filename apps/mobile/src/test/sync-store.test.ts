import { describe, expect, it, jest } from "@jest/globals";
import type * as SQLite from "expo-sqlite";
import { migrateDb } from "@/lib/db";
import {
  countPendingTransactions,
  listPendingTransactions,
  markTransactionsSynced,
} from "@/features/sync/store";

const mockGetDb = jest.fn<() => Promise<unknown>>();
jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => {
  const actual = jest.requireActual<typeof import("@/lib/db")>("@/lib/db");
  return { ...actual, getDb: () => mockGetDb() };
});

function fakeMigrationDb(initialVersion: number) {
  const executed: string[] = [];
  const db = {
    getFirstAsync: jest.fn(async () => ({ user_version: initialVersion })),
    execAsync: jest.fn(async (sql: string) => {
      executed.push(sql);
    }),
    withExclusiveTransactionAsync: jest.fn(
      async (fn: (txn: typeof db) => Promise<void>) => fn(db),
    ),
  };
  return { db: db as unknown as SQLite.SQLiteDatabase, executed };
}

describe("migrateDb", () => {
  it("runs v1 through v4 migrations sequentially from user_version 0", async () => {
    const { db, executed } = fakeMigrationDb(0);
    await migrateDb(db);
    const joined = executed.join("\n");
    expect(joined).toContain("CREATE TABLE products");
    expect(joined).toContain("CREATE TABLE transactions");
    expect(joined).toContain("ADD COLUMN sync_status");
    expect(joined).toContain("ADD COLUMN user_id");
    expect(joined).toContain("ALTER TABLE products ADD COLUMN deleted_at");
    expect(joined).toContain("PRAGMA user_version = 3");
    expect(joined).toContain("CREATE TABLE cart_draft");
    expect(joined).toContain("PRAGMA user_version = 4");
  });

  it("upgrades existing v1 database to v4 without recreating tables", async () => {
    const { db, executed } = fakeMigrationDb(1);
    await migrateDb(db);
    const joined = executed.join("\n");
    expect(joined).not.toContain("CREATE TABLE transactions");
    expect(joined).toContain("ADD COLUMN sync_status");
    expect(joined).toContain("ADD COLUMN user_id");
    expect(joined).toContain("ALTER TABLE products ADD COLUMN sync_status");
    expect(joined).toContain("ALTER TABLE products ADD COLUMN deleted_at");
    expect(joined).toContain("CREATE TABLE cart_draft");
    expect(joined).toContain("PRAGMA user_version = 4");
  });

  it("upgrades v2 database to v4", async () => {
    const { db, executed } = fakeMigrationDb(2);
    await migrateDb(db);
    const joined = executed.join("\n");
    expect(joined).toContain("ALTER TABLE products ADD COLUMN sync_status");
    expect(joined).toContain("ALTER TABLE products ADD COLUMN deleted_at");
    expect(joined).toContain("CREATE TABLE cart_draft");
    expect(joined).toContain("PRAGMA user_version = 4");
  });

  it("adds the local store profile and migrates the cart when upgrading v4", async () => {
    const { db, executed } = fakeMigrationDb(4);
    await migrateDb(db);
    const joined = executed.join("\n");
    expect(joined).toContain("CREATE TABLE store_profile");
    expect(joined).toContain("INSERT INTO store_profile");
    expect(joined).toContain("ALTER TABLE cart_draft RENAME");
    expect(joined).toContain("PRAGMA user_version = 6");
  });

  it("does nothing when already at user_version 6", async () => {
    const { db, executed } = fakeMigrationDb(6);
    await migrateDb(db);
    expect(executed).toHaveLength(0);
  });
});

describe("sync store", () => {
  function statefulDb() {
    const txns = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        user_id: "user-a",
        no_receipt: "TRX-1",
        total: 12000,
        amount_paid: 20000,
        change: 8000,
        sold_at: "2026-12-07T01:00:00.000Z",
        sync_status: "pending",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        user_id: null as string | null,
        no_receipt: "TRX-2",
        total: 5000,
        amount_paid: 5000,
        change: 0,
        sold_at: "2026-12-07T02:00:00.000Z",
        sync_status: "pending",
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        user_id: "user-b",
        no_receipt: "TRX-3",
        total: 8000,
        amount_paid: 10000,
        change: 2000,
        sold_at: "2026-12-07T03:00:00.000Z",
        sync_status: "pending",
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        user_id: "user-a",
        no_receipt: "TRX-4",
        total: 10000,
        amount_paid: 10000,
        change: 0,
        sold_at: "2026-12-07T04:00:00.000Z",
        sync_status: "synced",
      },
    ];
    const items = [
      {
        transaction_id: txns[0].id,
        product_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        product_name: "Kopi",
        price: 12000,
        qty: 1,
      },
      {
        transaction_id: txns[1].id,
        product_id: null,
        product_name: "Teh",
        price: 5000,
        qty: 1,
      },
      {
        transaction_id: txns[2].id,
        product_id: null,
        product_name: "Roti",
        price: 8000,
        qty: 1,
      },
    ];

    return {
      txns,
      db: {
        getFirstAsync: async (sql: string, ...params: unknown[]) => {
          if (sql.includes("COUNT(*)")) {
            const userId = params[0] as string;
            const count = txns.filter(
              (t) =>
                t.sync_status === "pending" &&
                (t.user_id === userId || t.user_id === null),
            ).length;
            return { count };
          }
          return null;
        },
        getAllAsync: async (sql: string, ...params: unknown[]) => {
          if (sql.includes("FROM transactions")) {
            const userId = params[0] as string;
            const limit = params[1] as number;
            return txns
              .filter(
                (t) =>
                  t.sync_status === "pending" &&
                  (t.user_id === userId || t.user_id === null),
              )
              .slice(0, limit);
          }
          if (sql.includes("FROM transaction_items")) {
            const ids = new Set(params as string[]);
            return items.filter((i) => ids.has(i.transaction_id));
          }
          return [];
        },
        runAsync: async (sql: string, ...params: unknown[]) => {
          if (sql.includes("UPDATE transactions SET sync_status = 'synced'")) {
            const ids = new Set(params as string[]);
            for (const row of txns) {
              if (ids.has(row.id)) row.sync_status = "synced";
            }
          }
        },
      },
    };
  }

  it("isolates pending transactions per user while claiming legacy NULL rows", async () => {
    const { db } = statefulDb();
    mockGetDb.mockResolvedValue(db);

    expect(await countPendingTransactions("user-a")).toBe(2);
    expect(await countPendingTransactions("user-b")).toBe(2);

    const pendingA = await listPendingTransactions("user-a", 25);
    expect(pendingA.map((t) => t.noReceipt)).toEqual(["TRX-1", "TRX-2"]);
    expect(pendingA[0].items).toEqual([
      {
        productId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        productName: "Kopi",
        price: 12000,
        qty: 1,
      },
    ]);
  });

  it("marks acknowledged IDs synced and treats empty input as a no-op", async () => {
    const { db, txns } = statefulDb();
    mockGetDb.mockResolvedValue(db);

    await markTransactionsSynced([]);
    expect(txns.filter((t) => t.sync_status === "pending")).toHaveLength(3);

    await markTransactionsSynced([txns[0].id]);
    expect(txns[0].sync_status).toBe("synced");
    expect(txns[2].sync_status).toBe("pending");
  });
});
