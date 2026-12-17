import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  listTransactionsSchema,
  syncTransactionsSchema,
} from "@starter/shared/validators/transactions";

function validTxn(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    noReceipt: "TRX-261207-001",
    total: 24000,
    amountPaid: 50000,
    change: 26000,
    soldAt: "2026-12-07T08:00:00.000Z",
    items: [
      {
        productId: randomUUID(),
        productName: "Kopi",
        price: 12000,
        qty: 2,
      },
    ],
    ...overrides,
  };
}

describe("syncTransactionsSchema", () => {
  it("accepts a valid batch of transactions including null productId", () => {
    const parsed = syncTransactionsSchema.safeParse({
      transactions: [
        validTxn({
          items: [
            { productId: null, productName: "Kopi", price: 12000, qty: 2 },
          ],
        }),
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects mismatched total, underpayment, and mismatched change", () => {
    expect(
      syncTransactionsSchema.safeParse({
        transactions: [validTxn({ total: 10000 })],
      }).success,
    ).toBe(false);

    expect(
      syncTransactionsSchema.safeParse({
        transactions: [validTxn({ amountPaid: 20000, change: 0 })],
      }).success,
    ).toBe(false);

    expect(
      syncTransactionsSchema.safeParse({
        transactions: [validTxn({ amountPaid: 50000, change: 1000 })],
      }).success,
    ).toBe(false);
  });

  it("enforces batch bounds (1..25) and strict objects", () => {
    expect(syncTransactionsSchema.safeParse({ transactions: [] }).success).toBe(
      false,
    );

    expect(
      syncTransactionsSchema.safeParse({
        transactions: Array.from({ length: 26 }, () => validTxn()),
      }).success,
    ).toBe(false);

    expect(
      syncTransactionsSchema.safeParse({
        transactions: [validTxn({ userId: "injected" })],
      }).success,
    ).toBe(false);

    expect(
      syncTransactionsSchema.safeParse({
        transactions: [validTxn()],
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("rejects non-integer money and invalid productId", () => {
    expect(
      syncTransactionsSchema.safeParse({
        transactions: [
          validTxn({
            items: [
              { productId: null, productName: "Kopi", price: 12000.5, qty: 2 },
            ],
          }),
        ],
      }).success,
    ).toBe(false);

    expect(
      syncTransactionsSchema.safeParse({
        transactions: [
          validTxn({
            items: [
              {
                productId: "not-a-uuid",
                productName: "Kopi",
                price: 12000,
                qty: 2,
              },
            ],
          }),
        ],
      }).success,
    ).toBe(false);
  });
});

describe("listTransactionsSchema", () => {
  it("applies defaults and rejects out-of-range pagination", () => {
    expect(listTransactionsSchema.parse({})).toEqual({ limit: 20, offset: 0 });
    expect(listTransactionsSchema.safeParse({ limit: 101 }).success).toBe(
      false,
    );
  });
});
