import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type * as SQLite from "expo-sqlite";
import { saveTransaction } from "@/features/kasir/store";

const mockGetDb = jest.fn<() => Promise<unknown>>();
jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => ({ getDb: () => mockGetDb() }));
jest.mock("@/lib/id", () => ({
  newId: () => "11111111-1111-4111-8111-111111111111",
}));

function checkoutDb(stock: number) {
  let draftCleared = false;
  const statements: string[] = [];
  const db = {
    withExclusiveTransactionAsync: jest.fn(
      async (callback: (txn: typeof db) => Promise<void>) => callback(db),
    ),
    getFirstAsync: jest.fn(async () => ({ stock })),
    runAsync: jest.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes("DELETE FROM cart_draft")) draftCleared = true;
    }),
  };
  return {
    db: db as unknown as SQLite.SQLiteDatabase,
    statements,
    isDraftCleared: () => draftCleared,
  };
}

const input = {
  amountPaid: 12000,
  lines: [
    {
      productId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Kopi",
      price: 12000,
      qty: 1,
    },
  ],
};

describe("saveTransaction cart draft lifecycle", () => {
  beforeEach(() => {
    mockGetDb.mockReset();
  });

  it("clears the draft in the sale transaction after recording the sale", async () => {
    const { db, statements, isDraftCleared } = checkoutDb(3);
    mockGetDb.mockResolvedValue(db);

    await saveTransaction(input, "user-a");

    expect(isDraftCleared()).toBe(true);
    expect(statements.at(-1)).toContain(
      "DELETE FROM cart_draft WHERE user_id = ?",
    );
  });

  it("leaves the draft untouched when checkout fails for insufficient stock", async () => {
    const { db, statements, isDraftCleared } = checkoutDb(0);
    mockGetDb.mockResolvedValue(db);

    await expect(saveTransaction(input, "user-a")).rejects.toThrow(
      'Stok "Kopi" tersisa 0.',
    );
    expect(isDraftCleared()).toBe(false);
    expect(
      statements.some((sql) => sql.includes("DELETE FROM cart_draft")),
    ).toBe(false);
  });
});
