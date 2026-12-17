import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Share } from "react-native";
import type { PeriodReportDto } from "@starter/shared/types";
import { ApiError } from "@/lib/api/client";
import {
  mergePeriodReport,
  periodWindow,
  summarizePeriod,
  type ItemRow,
  type TxnRow,
} from "@/features/reports/report";
import {
  exportPeriodReport,
  loadMergedPeriodReport,
  reportsKeys,
} from "@/features/reports/queries";

const mockSetStringAsync = jest.fn<(value: string) => Promise<void>>();
const mockGetPeriodTransactions =
  jest.fn<
    (
      from: string,
      to: string,
      userId?: string | null,
    ) => Promise<{ rows: TxnRow[]; itemRows: ItemRow[] }>
  >();
const mockFetchPeriodReport =
  jest.fn<
    (
      from: string,
      to: string,
      utcOffsetMinutes: number,
      signal?: AbortSignal,
    ) => Promise<PeriodReportDto>
  >();
const mockFetchPeriodCsv =
  jest.fn<
    (
      from: string,
      to: string,
      utcOffsetMinutes: number,
      signal?: AbortSignal,
    ) => Promise<string>
  >();
const mockRefreshSession = jest.fn();

jest.mock("expo-clipboard", () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));
jest.mock("@/lib/auth-client", () => ({
  authClient: { getCookie: jest.fn(async () => null), useSession: jest.fn() },
  refreshSession: () => mockRefreshSession(),
}));
jest.mock("@/features/reports/store", () => ({
  getPeriodTransactions: (from: string, to: string, userId?: string | null) =>
    mockGetPeriodTransactions(from, to, userId),
}));
jest.mock("@/features/reports/api", () => ({
  fetchPeriodReport: (
    from: string,
    to: string,
    utcOffsetMinutes: number,
    signal?: AbortSignal,
  ) => mockFetchPeriodReport(from, to, utcOffsetMinutes, signal),
  fetchPeriodCsv: (
    from: string,
    to: string,
    utcOffsetMinutes: number,
    signal?: AbortSignal,
  ) => mockFetchPeriodCsv(from, to, utcOffsetMinutes, signal),
}));

function txn(overrides: Partial<TxnRow> = {}): TxnRow {
  return {
    id: "local-pending",
    no_receipt: "TRX-LOCAL",
    total: 24000,
    amount_paid: 50000,
    change: 26000,
    sold_at: "2026-12-13T18:00:00.000Z",
    sync_status: "pending",
    ...overrides,
  };
}

const serverReport: PeriodReportDto = {
  totalOmzet: 64000,
  transactionCount: 2,
  averageTicket: 32000,
  topProducts: [
    { name: "Teh Manis", qty: 4, revenue: 20000 },
    { name: "Kopi Susu", qty: 2, revenue: 24000 },
  ],
  dailyBreakdown: [
    { date: "2026-12-14", totalOmzet: 24000, transactionCount: 1 },
    { date: "2026-12-10", totalOmzet: 40000, transactionCount: 1 },
  ],
};

const localRows: TxnRow[] = [
  txn(),
  txn({
    id: "local-synced",
    no_receipt: "TRX-SYNCED",
    sync_status: "synced",
    total: 99000,
    amount_paid: 99000,
    change: 0,
    sold_at: "2026-12-14T02:00:00.000Z",
  }),
];
const localItems: ItemRow[] = [
  {
    transaction_id: "local-pending",
    product_name: "Kopi Susu",
    price: 12000,
    qty: 2,
  },
  {
    transaction_id: "local-synced",
    product_name: "Legacy",
    price: 99000,
    qty: 1,
  },
];

describe("periodWindow", () => {
  it("builds a rolling 7-day window from local midnight", () => {
    const now = new Date(2026, 11, 14, 15, 30);
    const { from, to, utcOffsetMinutes } = periodWindow("week", now);
    expect(from).toBe(new Date(2026, 11, 8, 0, 0, 0, 0).toISOString());
    expect(to).toBe(new Date(2026, 11, 15, 0, 0, 0, 0).toISOString());
    expect(utcOffsetMinutes).toBe(-now.getTimezoneOffset());
  });

  it("builds a month-to-date window from the 1st", () => {
    const { from, to } = periodWindow("month", new Date(2026, 11, 14, 15, 30));
    expect(from).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).toISOString());
    expect(to).toBe(new Date(2026, 11, 15, 0, 0, 0, 0).toISOString());
  });
});

describe("mergePeriodReport", () => {
  it("adds only local pending rows on top of the server numbers", () => {
    const merged = mergePeriodReport(localRows, localItems, serverReport, 420);

    expect(merged.totalOmzet).toBe(88000);
    expect(merged.transactionCount).toBe(3);
    expect(merged.averageTicket).toBe(29333);
    expect(merged.topProducts).toEqual([
      { name: "Kopi Susu", qty: 4, revenue: 48000 },
      { name: "Teh Manis", qty: 4, revenue: 20000 },
    ]);
    expect(merged.topProducts.some((p) => p.name === "Legacy")).toBe(false);
    expect(merged.dailyBreakdown).toEqual([
      { date: "2026-12-14", totalOmzet: 48000, transactionCount: 2 },
      { date: "2026-12-10", totalOmzet: 40000, transactionCount: 1 },
    ]);
  });

  it("summarises every local row when the server is unreachable", () => {
    const offline = mergePeriodReport(localRows, localItems, null, 420);

    expect(offline.totalOmzet).toBe(123000);
    expect(offline.transactionCount).toBe(2);
    expect(offline.averageTicket).toBe(61500);
    expect(offline.topProducts).toEqual([
      { name: "Kopi Susu", qty: 2, revenue: 24000 },
      { name: "Legacy", qty: 1, revenue: 99000 },
    ]);
    expect(offline.dailyBreakdown).toEqual([
      { date: "2026-12-14", totalOmzet: 123000, transactionCount: 2 },
    ]);
  });
});

describe("summarizePeriod", () => {
  it("groups by the local date given by utcOffsetMinutes", () => {
    const summary = summarizePeriod([txn()], localItems, 420);
    expect(summary.dailyBreakdown).toEqual([
      { date: "2026-12-14", totalOmzet: 24000, transactionCount: 1 },
    ]);
  });

  it("returns an empty report for no rows", () => {
    expect(summarizePeriod([], [], 0)).toEqual({
      totalOmzet: 0,
      transactionCount: 0,
      averageTicket: 0,
      topProducts: [],
      dailyBreakdown: [],
    });
  });
});

describe("loadMergedPeriodReport", () => {
  beforeEach(() => {
    mockGetPeriodTransactions.mockReset();
    mockFetchPeriodReport.mockReset();
    mockRefreshSession.mockReset();
  });

  it("falls back to the local summary when the server is unreachable", async () => {
    mockGetPeriodTransactions.mockResolvedValue({
      rows: localRows,
      itemRows: localItems,
    });
    mockFetchPeriodReport.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "Offline"),
    );

    const now = new Date(2026, 11, 14, 15, 30);
    const result = await loadMergedPeriodReport("week", "user-1", { now });

    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(result).toEqual(
      mergePeriodReport(localRows, localItems, null, -now.getTimezoneOffset()),
    );
  });

  it("refreshes the session on 401 and still returns local numbers", async () => {
    mockGetPeriodTransactions.mockResolvedValue({ rows: [], itemRows: [] });
    mockFetchPeriodReport.mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", "Expired"),
    );

    const result = await loadMergedPeriodReport("month", "user-1");

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(result.transactionCount).toBe(0);
  });

  it("skips both reads when userId is absent", async () => {
    const result = await loadMergedPeriodReport("week", null);

    expect(mockGetPeriodTransactions).not.toHaveBeenCalled();
    expect(mockFetchPeriodReport).not.toHaveBeenCalled();
    expect(result.transactionCount).toBe(0);
  });
});

describe("exportPeriodReport", () => {
  const serverCsv =
    "no_receipt,sold_at,total,amount_paid,change,items\nSRV,2026-12-10 10:00,1000,1000,0,\n";
  const shareSpy = jest.spyOn(Share, "share");

  beforeEach(() => {
    mockGetPeriodTransactions.mockReset();
    mockFetchPeriodCsv.mockReset();
    shareSpy.mockReset();
    shareSpy.mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    mockSetStringAsync.mockReset();
    mockSetStringAsync.mockResolvedValue(undefined);
  });

  it("appends only pending local rows to the server CSV and shares it", async () => {
    mockFetchPeriodCsv.mockResolvedValue(serverCsv);
    mockGetPeriodTransactions.mockResolvedValue({
      rows: localRows,
      itemRows: localItems,
    });

    const result = await exportPeriodReport("week", "user-1");

    expect(result).toEqual({ ok: true, method: "shared" });
    const message = shareSpy.mock.calls[0][0].message ?? "";
    expect(message.startsWith(serverCsv)).toBe(true);
    expect(message).toContain("TRX-LOCAL");
    expect(message).not.toContain("TRX-SYNCED");
    expect(message).not.toContain("Legacy");
    expect(message.split("\n")[0]).toBe(
      "no_receipt,sold_at,total,amount_paid,change,items",
    );
    expect(message.split("\n")).toHaveLength(4);
  });

  it("surfaces 422 instead of exporting incomplete local data", async () => {
    mockFetchPeriodCsv.mockRejectedValue(
      new ApiError(422, "EXPORT_TOO_LARGE", "Terlalu banyak transaksi."),
    );

    const result = await exportPeriodReport("month", "user-1");

    expect(result).toEqual({
      ok: false,
      message: "Terlalu banyak transaksi.",
    });
    expect(mockGetPeriodTransactions).not.toHaveBeenCalled();
    expect(shareSpy).not.toHaveBeenCalled();
  });

  it("builds the CSV from SQLite when the network fails", async () => {
    mockFetchPeriodCsv.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "Offline"),
    );
    mockGetPeriodTransactions.mockResolvedValue({
      rows: localRows,
      itemRows: localItems,
    });

    const result = await exportPeriodReport("week", "user-1");

    expect(result).toEqual({ ok: true, method: "shared" });
    const message = shareSpy.mock.calls[0][0].message;
    expect(message).toContain("TRX-LOCAL");
    expect(message).toContain("Legacy");
  });

  it("copies to the clipboard when the share sheet is unavailable", async () => {
    mockFetchPeriodCsv.mockResolvedValue(serverCsv);
    mockGetPeriodTransactions.mockResolvedValue({ rows: [], itemRows: [] });
    shareSpy.mockRejectedValue(new Error("User dismissed"));

    const result = await exportPeriodReport("week", "user-1");

    expect(result).toEqual({ ok: true, method: "copied" });
    expect(mockSetStringAsync).toHaveBeenCalledTimes(1);
    expect(mockSetStringAsync.mock.calls[0][0]).toBe(serverCsv);
  });

  it("copies to the clipboard when the share sheet is dismissed", async () => {
    mockFetchPeriodCsv.mockResolvedValue(serverCsv);
    mockGetPeriodTransactions.mockResolvedValue({ rows: [], itemRows: [] });
    shareSpy.mockResolvedValue({
      action: Share.dismissedAction,
      activityType: undefined,
    });

    const result = await exportPeriodReport("week", "user-1");

    expect(result).toEqual({ ok: true, method: "copied" });
    expect(mockSetStringAsync).toHaveBeenCalledWith(serverCsv);
  });
});

describe("reportsKeys.period", () => {
  it("varies by calendar day so midnight rollover invalidates cache", () => {
    expect(reportsKeys.period("week", "u1", "2026-12-14")).not.toEqual(
      reportsKeys.period("week", "u1", "2026-12-15"),
    );
  });
});
