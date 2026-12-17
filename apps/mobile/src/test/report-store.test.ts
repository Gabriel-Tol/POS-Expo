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

describe("getDailyReport", () => {
  it("returns empty report without querying SQLite when userId is absent", async () => {
    mockGetAllAsync.mockClear();
    const report = await getDailyReport(new Date(2026, 11, 14, 10, 0), null);
    expect(mockGetAllAsync).not.toHaveBeenCalled();
    expect(report).toEqual({
      totalOmzet: 0,
      transactionCount: 0,
      topProducts: [],
      transactions: [],
    });
  });

  it("scopes local SQLite queries to the active user (plus legacy NULL rows)", async () => {
    mockGetAllAsync.mockClear();
    mockGetAllAsync.mockResolvedValue([]);

    await getDailyReport(new Date(2026, 11, 14, 10, 0), "user-b");

    expect(mockGetAllAsync).toHaveBeenCalledTimes(2);
    const [txnSql, , , txnUser] = mockGetAllAsync.mock.calls[0];
    const [itemSql, , , itemUser] = mockGetAllAsync.mock.calls[1];
    expect(String(txnSql)).toContain("(user_id = ? OR user_id IS NULL)");
    expect(txnUser).toBe("user-b");
    expect(String(itemSql)).toContain("(t.user_id = ? OR t.user_id IS NULL)");
    expect(itemUser).toBe("user-b");
  });
});

describe("getPeriodTransactions", () => {
  it("returns no rows without querying SQLite when userId is absent", async () => {
    mockGetAllAsync.mockClear();
    const result = await getPeriodTransactions(
      "2026-12-01T00:00:00.000Z",
      "2026-12-15T00:00:00.000Z",
      null,
    );
    expect(mockGetAllAsync).not.toHaveBeenCalled();
    expect(result).toEqual({ rows: [], itemRows: [] });
  });

  it("scopes both queries to the active user (plus legacy NULL rows)", async () => {
    mockGetAllAsync.mockClear();
    mockGetAllAsync.mockResolvedValue([]);

    await getPeriodTransactions(
      "2026-12-01T00:00:00.000Z",
      "2026-12-15T00:00:00.000Z",
      "user-b",
    );

    expect(mockGetAllAsync).toHaveBeenCalledTimes(2);
    const [txnSql, from, to, txnUser] = mockGetAllAsync.mock.calls[0];
    const [itemSql, , , itemUser] = mockGetAllAsync.mock.calls[1];
    expect(String(txnSql)).toContain("sold_at >= ? AND sold_at < ?");
    expect(String(txnSql)).toContain("(user_id = ? OR user_id IS NULL)");
    expect([from, to, txnUser]).toEqual([
      "2026-12-01T00:00:00.000Z",
      "2026-12-15T00:00:00.000Z",
      "user-b",
    ]);
    expect(String(itemSql)).toContain("(t.user_id = ? OR t.user_id IS NULL)");
    expect(itemUser).toBe("user-b");
  });
});
