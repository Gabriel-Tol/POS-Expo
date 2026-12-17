import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Share } from "react-native";
import {
  periodWindow,
  summarizePeriod,
  type ItemRow,
  type TxnRow,
} from "@/features/reports/report";
import { exportPeriodReport, reportsKeys } from "@/features/reports/queries";

const mockSetStringAsync = jest.fn<(value: string) => Promise<void>>();
const mockGetPeriodTransactions =
  jest.fn<
    (
      from: string,
      to: string,
    ) => Promise<{ rows: TxnRow[]; itemRows: ItemRow[] }>
  >();

jest.mock("expo-clipboard", () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));
jest.mock("@/features/reports/store", () => ({
  getPeriodTransactions: (from: string, to: string) =>
    mockGetPeriodTransactions(from, to),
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

describe("summarizePeriod", () => {
  it("summarises all local rows regardless of their former sync status", () => {
    const local = summarizePeriod(localRows, localItems, 420);

    expect(local.totalOmzet).toBe(123000);
    expect(local.transactionCount).toBe(2);
    expect(local.averageTicket).toBe(61500);
    expect(local.topProducts).toEqual([
      { name: "Kopi Susu", qty: 2, revenue: 24000 },
      { name: "Legacy", qty: 1, revenue: 99000 },
    ]);
    expect(local.dailyBreakdown).toEqual([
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

describe("exportPeriodReport", () => {
  const shareSpy = jest.spyOn(Share, "share");

  beforeEach(() => {
    mockGetPeriodTransactions.mockReset();
    shareSpy.mockReset();
    shareSpy.mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    mockSetStringAsync.mockReset();
    mockSetStringAsync.mockResolvedValue(undefined);
  });

  it("shares CSV containing every local transaction", async () => {
    mockGetPeriodTransactions.mockResolvedValue({
      rows: localRows,
      itemRows: localItems,
    });

    const result = await exportPeriodReport("week");

    expect(result).toEqual({ ok: true, method: "shared" });
    const message = shareSpy.mock.calls[0]?.[0].message ?? "";
    expect(message).toContain("TRX-LOCAL");
    expect(message).toContain("TRX-SYNCED");
    expect(message).toContain("Legacy");
    expect(message.split("\n")[0]).toBe(
      "no_receipt,sold_at,total,amount_paid,change,items",
    );
  });

  it("copies to the clipboard when the share sheet is unavailable", async () => {
    mockGetPeriodTransactions.mockResolvedValue({ rows: [], itemRows: [] });
    shareSpy.mockRejectedValue(new Error("Share unavailable"));

    const result = await exportPeriodReport("week");

    expect(result).toEqual({ ok: true, method: "copied" });
    expect(mockSetStringAsync).toHaveBeenCalledTimes(1);
    expect(mockSetStringAsync.mock.calls[0]?.[0]).toContain("no_receipt");
  });
});

describe("reportsKeys.period", () => {
  it("varies by calendar day so midnight rollover invalidates cache", () => {
    expect(reportsKeys.period("week", "2026-12-14")).not.toEqual(
      reportsKeys.period("week", "2026-12-15"),
    );
  });
});
