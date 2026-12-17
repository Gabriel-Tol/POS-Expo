import { describe, expect, it } from "@jest/globals";
import {
  dayKey,
  summarize,
  type ItemRow,
  type TxnRow,
} from "@/features/reports/report";

const txn = (id: string, total: number, soldAt: string): TxnRow => ({
  id,
  no_receipt: `TRX-${id}`,
  total,
  amount_paid: total,
  change: 0,
  sold_at: soldAt,
  sync_status: "pending",
});

const item = (
  transaction_id: string,
  product_name: string,
  qty: number,
  price = 1000,
): ItemRow => ({ transaction_id, product_name, price, qty });

describe("dayKey", () => {
  it("uses the local calendar day", () => {
    expect(dayKey(new Date(2026, 11, 7, 23, 59))).toBe("2026-12-07");
    expect(dayKey(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
  });
});

describe("summarize", () => {
  it("returns zeros for an empty day", () => {
    const report = summarize([], []);
    expect(report.totalOmzet).toBe(0);
    expect(report.transactionCount).toBe(0);
    expect(report.topProducts).toEqual([]);
    expect(report.transactions).toEqual([]);
  });

  it("totals the day and attaches items to their transaction", () => {
    const report = summarize(
      [
        txn("a", 12000, "2026-12-07T05:00:00.000Z"),
        txn("b", 5000, "2026-12-07T06:00:00.000Z"),
      ],
      [item("a", "Kopi", 1, 12000), item("b", "Teh", 1, 5000)],
    );
    expect(report.totalOmzet).toBe(17000);
    expect(report.transactionCount).toBe(2);
    expect(report.transactions[0].items).toEqual([
      { name: "Kopi", price: 12000, qty: 1 },
    ]);
  });

  it("ranks the best sellers by quantity, top three only", () => {
    const report = summarize(
      [txn("a", 1000, "2026-12-07T05:00:00.000Z")],
      [
        item("a", "Kopi", 5),
        item("a", "Teh", 9),
        item("a", "Roti", 2),
        item("a", "Gula", 1),
      ],
    );
    expect(report.topProducts).toEqual([
      { name: "Teh", qty: 9 },
      { name: "Kopi", qty: 5 },
      { name: "Roti", qty: 2 },
    ]);
  });
});
