import { describe, expect, it, jest } from "@jest/globals";
import {
  getDailyReport,
  getPeriodTransactions,
} from "@/features/reports/store";

const mockGetAllAsync = jest.fn<(...args: unknown[]) => Promise<unknown[]>>();

jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => ({
  getDb: async () => ({
    getAllAsync: (...args: unknown[]) => mockGetAllAsync(...args),
  }),
}));

describe("local report store", () => {
  it("summarizes sales from the selected local calendar day", async () => {
    mockGetAllAsync.mockReset();
    mockGetAllAsync
      .mockResolvedValueOnce([
        {
          id: "txn-1",
          no_receipt: "TRX-1",
          total: 24000,
          amount_paid: 25000,
          change: 1000,
          sold_at: "2026-12-14T03:00:00.000Z",
          sync_status: "pending",
        },
      ])
      .mockResolvedValueOnce([
        {
          transaction_id: "txn-1",
          product_name: "Kopi",
          price: 12000,
          qty: 2,
        },
      ]);

    const report = await getDailyReport(new Date(2026, 11, 14, 10));

    expect(report.totalOmzet).toBe(24000);
    expect(report.transactions[0]?.items).toEqual([
      { name: "Kopi", price: 12000, qty: 2 },
    ]);
  });

  it("reads all local transactions in a period without account filters", async () => {
    mockGetAllAsync.mockReset();
    mockGetAllAsync.mockResolvedValue([]);

    const result = await getPeriodTransactions(
      "2026-12-01T00:00:00.000Z",
      "2026-12-15T00:00:00.000Z",
    );

    expect(mockGetAllAsync).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ rows: [], itemRows: [] });
    expect(String(mockGetAllAsync.mock.calls[0]?.[0])).not.toContain("user_id");
    expect(String(mockGetAllAsync.mock.calls[1]?.[0])).not.toContain("user_id");
  });
});
