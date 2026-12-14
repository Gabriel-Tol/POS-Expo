import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { DailyReportDto } from "@starter/shared/types";
import { ApiError } from "@/lib/api/client";
import {
  dayWindow,
  mergeDailyReport,
  type DailyReport,
} from "@/features/reports/report";
import { loadMergedDailyReport } from "@/features/reports/queries";

const mockGetDailyReport =
  jest.fn<(day: Date, userId?: string | null) => Promise<DailyReport>>();
const mockFetchDailyReport =
  jest.fn<
    (from: string, to: string, signal?: AbortSignal) => Promise<DailyReportDto>
  >();
const mockRefreshSession = jest.fn();

jest.mock("@/lib/auth-client", () => ({
  authClient: { getCookie: jest.fn(async () => null) },
  refreshSession: () => mockRefreshSession(),
}));
jest.mock("@/features/reports/store", () => ({
  getDailyReport: (day: Date, userId?: string | null) =>
    mockGetDailyReport(day, userId),
}));
jest.mock("@/features/reports/api", () => ({
  fetchDailyReport: (from: string, to: string, signal?: AbortSignal) =>
    mockFetchDailyReport(from, to, signal),
}));

const emptyLocal: DailyReport = {
  totalOmzet: 0,
  transactionCount: 0,
  topProducts: [],
  transactions: [],
};

describe("dayWindow", () => {
  it("returns local midnight start and +24h end as ISO strings", () => {
    const day = new Date(2026, 11, 14, 15, 30);
    const { from, to } = dayWindow(day);
    const start = new Date(2026, 11, 14, 0, 0, 0, 0);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    expect(from).toBe(start.toISOString());
    expect(to).toBe(end.toISOString());
    expect(Date.parse(to) - Date.parse(from)).toBe(24 * 60 * 60 * 1000);
  });
});

describe("mergeDailyReport", () => {
  it("returns local unchanged when server is null", () => {
    const local: DailyReport = {
      totalOmzet: 12000,
      transactionCount: 1,
      topProducts: [{ name: "Kopi", qty: 1 }],
      transactions: [
        {
          id: "id-1",
          no_receipt: "TRX-1",
          total: 12000,
          amount_paid: 15000,
          change: 3000,
          sold_at: "2026-12-14T08:00:00.000Z",
          sync_status: "pending",
          items: [{ name: "Kopi", price: 12000, qty: 1 }],
        },
      ],
    };
    expect(mergeDailyReport(local, null)).toBe(local);
  });

  it("deduplicates matching UUIDs, preserves local pending rows, and includes server-only rows", () => {
    const local: DailyReport = {
      totalOmzet: 30000,
      transactionCount: 2,
      topProducts: [],
      transactions: [
        {
          id: "id-1",
          no_receipt: "TRX-1",
          total: 20000,
          amount_paid: 20000,
          change: 0,
          sold_at: "2026-12-14T07:00:00.000Z",
          sync_status: "pending",
          items: [{ name: "Kopi Susu", price: 10000, qty: 2 }],
        },
        {
          id: "id-2",
          no_receipt: "TRX-2",
          total: 10000,
          amount_paid: 10000,
          change: 0,
          sold_at: "2026-12-14T09:00:00.000Z",
          sync_status: "pending",
          items: [{ name: "Teh Manis", price: 5000, qty: 2 }],
        },
        {
          id: "id-stale-synced",
          no_receipt: "TRX-STALE",
          total: 99000,
          amount_paid: 99000,
          change: 0,
          sold_at: "2026-12-14T08:00:00.000Z",
          sync_status: "synced",
          items: [{ name: "Legacy", price: 99000, qty: 1 }],
        },
      ],
    };

    const server: DailyReportDto = {
      totalOmzet: 50000,
      transactionCount: 2,
      topProducts: [],
      transactions: [
        {
          id: "id-1",
          noReceipt: "TRX-1",
          total: 20000,
          amountPaid: 20000,
          change: 0,
          soldAt: "2026-12-14T07:00:00.000Z",
          createdAt: "2026-12-14T07:00:01.000Z",
          items: [
            {
              id: "item-1",
              productId: null,
              productName: "Kopi Susu",
              price: 10000,
              qty: 2,
            },
          ],
        },
        {
          id: "id-3",
          noReceipt: "TRX-3",
          total: 30000,
          amountPaid: 50000,
          change: 20000,
          soldAt: "2026-12-14T10:00:00.000Z",
          createdAt: "2026-12-14T10:00:01.000Z",
          items: [
            {
              id: "item-3",
              productId: null,
              productName: "Roti Bakar",
              price: 10000,
              qty: 3,
            },
          ],
        },
      ],
    };

    const merged = mergeDailyReport(local, server);
    expect(merged.totalOmzet).toBe(60000);
    expect(merged.transactionCount).toBe(3);
    expect(merged.transactions.map((t) => [t.id, t.sync_status])).toEqual([
      ["id-3", "synced"],
      ["id-2", "pending"],
      ["id-1", "synced"],
    ]);
    expect(merged.topProducts).toEqual([
      { name: "Roti Bakar", qty: 3 },
      { name: "Kopi Susu", qty: 2 },
      { name: "Teh Manis", qty: 2 },
    ]);
  });
});

describe("loadMergedDailyReport", () => {
  beforeEach(() => {
    mockGetDailyReport.mockReset();
    mockFetchDailyReport.mockReset();
    mockRefreshSession.mockReset();
  });

  it("falls back to local report when fetchDailyReport fails", async () => {
    const local: DailyReport = {
      ...emptyLocal,
      totalOmzet: 15000,
      transactionCount: 1,
    };
    mockGetDailyReport.mockResolvedValue(local);
    mockFetchDailyReport.mockRejectedValue(
      new ApiError(0, "NETWORK", "Offline"),
    );

    const day = new Date(2026, 11, 14, 12, 0);
    const result = await loadMergedDailyReport(day, "user-1");

    expect(mockGetDailyReport).toHaveBeenCalledWith(day, "user-1");
    expect(mockFetchDailyReport).toHaveBeenCalledTimes(1);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(result).toEqual(local);
  });

  it("refreshes session on 401 and still returns local report", async () => {
    mockGetDailyReport.mockResolvedValue(emptyLocal);
    mockFetchDailyReport.mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", "Expired"),
    );

    const result = await loadMergedDailyReport(
      new Date(2026, 11, 14, 12, 0),
      "user-1",
    );

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(result).toEqual(emptyLocal);
  });

  it("rethrows when the request signal is aborted", async () => {
    const controller = new AbortController();
    mockGetDailyReport.mockResolvedValue(emptyLocal);
    mockFetchDailyReport.mockImplementation(async () => {
      controller.abort();
      throw new Error("Aborted");
    });

    await expect(
      loadMergedDailyReport(
        new Date(2026, 11, 14, 12, 0),
        "user-1",
        controller.signal,
      ),
    ).rejects.toThrow("Aborted");
  });

  it("skips local and server reads when userId is absent", async () => {
    const day = new Date(2026, 11, 14, 12, 0);
    const result = await loadMergedDailyReport(day, null);

    expect(mockGetDailyReport).not.toHaveBeenCalled();
    expect(mockFetchDailyReport).not.toHaveBeenCalled();
    expect(result).toEqual(emptyLocal);
  });
});
