import { describe, expect, it, jest } from "@jest/globals";
import type * as SQLite from "expo-sqlite";
import type { CartLine } from "@/features/kasir/cart";
import {
  enqueueCartDraftWrite,
  readCartDraft,
  writeCartDraft,
} from "@/features/kasir/cart-store";

const mockGetDb = jest.fn<() => Promise<unknown>>();
jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => ({ getDb: () => mockGetDb() }));

const lines: CartLine[] = [
  { productId: "p1", name: "Kopi", price: 12000, qty: 2, stock: 5 },
  { productId: "p2", name: "Teh", price: 5000, qty: 1, stock: null },
];

function draftDb() {
  let rows: Record<string, unknown>[] = [];
  const db = {
    getAllAsync: jest.fn(async (_sql: string, userId: string) =>
      rows.filter((row) => row.user_id === userId),
    ),
    runAsync: jest.fn(async (sql: string, ...values: unknown[]) => {
      if (sql.includes("DELETE FROM cart_draft")) rows = [];
      if (sql.includes("INSERT INTO cart_draft")) {
        rows.push({
          user_id: values[0],
          product_id: values[1],
          name: values[2],
          price: values[3],
          qty: values[4],
          stock: values[5],
        });
      }
    }),
    withExclusiveTransactionAsync: jest.fn(
      async (callback: (txn: typeof db) => Promise<void>) => callback(db),
    ),
  };
  return { db: db as unknown as SQLite.SQLiteDatabase };
}

describe("cart draft store", () => {
  it("reads empty draft when there are no saved lines", async () => {
    const { db } = draftDb();
    mockGetDb.mockResolvedValue(db);
    await expect(readCartDraft("user-a")).resolves.toEqual([]);
  });

  it("roundtrips line snapshots and nullable stock", async () => {
    const { db } = draftDb();
    mockGetDb.mockResolvedValue(db);
    await writeCartDraft("user-a", lines);
    await expect(readCartDraft("user-a")).resolves.toEqual(lines);
    await expect(readCartDraft("user-b")).resolves.toEqual([]);
  });

  it("reports a failed queued write to checkout callers", async () => {
    const failure = new Error("disk full");
    const queue = enqueueCartDraftWrite(Promise.resolve(), async () => {
      throw failure;
    });

    await expect(queue).rejects.toBe(failure);
  });

  it("replaces the saved draft", async () => {
    const { db } = draftDb();
    mockGetDb.mockResolvedValue(db);
    await writeCartDraft("user-a", lines);
    await writeCartDraft("user-a", [lines[1]]);
    await expect(readCartDraft("user-a")).resolves.toEqual([lines[1]]);
  });
});
