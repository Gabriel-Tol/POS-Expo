import { describe, expect, it, jest } from "@jest/globals";
import { getDailyReport } from "@/features/reports/store";

const mockGetAllAsync = jest.fn<(...args: unknown[]) => Promise<unknown[]>>();

jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));
jest.mock("@/lib/db", () => ({
  getDb: async () => ({
    getAllAsync: (...args: unknown[]) => mockGetAllAsync(...args),
  }),
}));

describe("getDailyReport", () => {
  it("scopes local SQLite queries to the active user (plus legacy NULL rows)", async () => {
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
