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
    getAllAsync: jest.fn(async () => rows),
    runAsync: jest.fn(async (sql: string, ...values: unknown[]) => {
      if (sql.includes("DELETE FROM cart_draft")) rows = [];
      if (sql.includes("INSERT INTO cart_draft")) {
        rows.push({
          product_id: values[0],
          name: values[1],
          price: values[2],
          qty: values[3],
          stock: values[4],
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
    await expect(readCartDraft()).resolves.toEqual([]);
  });

  it("roundtrips line snapshots and nullable stock", async () => {
    const { db } = draftDb();
    mockGetDb.mockResolvedValue(db);
    await writeCartDraft(lines);
    await expect(readCartDraft()).resolves.toEqual(lines);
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
    await writeCartDraft(lines);
    await writeCartDraft([lines[1]]);
    await expect(readCartDraft()).resolves.toEqual([lines[1]]);
  });
});
