import { describe, expect, it } from "vitest";
import { formatTransactionsCsv, localDateKey } from "@starter/shared/csv";
import { roleHasPermission } from "@starter/shared/permissions";
import {
  listProductsQuerySchema,
  syncProductsSchema,
} from "@starter/shared/validators/products";
import {
  adminDailyReportQuerySchema,
  adminPeriodReportQuerySchema,
  dailyReportQuerySchema,
  periodReportQuerySchema,
} from "@starter/shared/validators/reports";

describe("dailyReportQuerySchema", () => {
  it("accepts a valid 24-hour UTC ISO window", () => {
    const parsed = dailyReportQuerySchema.safeParse({
      from: "2026-12-13T17:00:00.000Z",
      to: "2026-12-14T17:00:00.000Z",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects equal, reversed, or over-24h windows", () => {
    expect(
      dailyReportQuerySchema.safeParse({
        from: "2026-12-14T00:00:00.000Z",
        to: "2026-12-14T00:00:00.000Z",
      }).success,
    ).toBe(false);

    expect(
      dailyReportQuerySchema.safeParse({
        from: "2026-12-14T10:00:00.000Z",
        to: "2026-12-14T09:00:00.000Z",
      }).success,
    ).toBe(false);

    expect(
      dailyReportQuerySchema.safeParse({
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T18:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid datetimes and unknown keys", () => {
    expect(
      dailyReportQuerySchema.safeParse({
        from: "2026-12-14",
        to: "2026-12-15",
      }).success,
    ).toBe(false);

    expect(
      dailyReportQuerySchema.safeParse({
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T17:00:00.000Z",
        userId: "other",
      }).success,
    ).toBe(false);
  });
});

describe("periodReportQuerySchema", () => {
  it("accepts a 31-day window and coerces utcOffsetMinutes", () => {
    const parsed = periodReportQuerySchema.safeParse({
      from: "2026-11-30T17:00:00.000Z",
      to: "2026-12-31T17:00:00.000Z",
      utcOffsetMinutes: "420",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.utcOffsetMinutes).toBe(420);
    }
  });

  it("defaults utcOffsetMinutes to 0", () => {
    const parsed = periodReportQuerySchema.safeParse({
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-08T00:00:00.000Z",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.utcOffsetMinutes).toBe(0);
    }
  });

  it("rejects ranges over 93 days, invalid offsets, and unknown keys", () => {
    expect(
      periodReportQuerySchema.safeParse({
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-06-01T00:00:00.000Z",
      }).success,
    ).toBe(false);

    expect(
      periodReportQuerySchema.safeParse({
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-08T00:00:00.000Z",
        utcOffsetMinutes: 900,
      }).success,
    ).toBe(false);

    expect(
      periodReportQuerySchema.safeParse({
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-08T00:00:00.000Z",
        mode: "month",
      }).success,
    ).toBe(false);
  });
});

const row = (
  overrides: Partial<{
    noReceipt: string;
    cashierName: string;
    soldAt: string;
    total: number;
    amountPaid: number;
    change: number;
    items: { productName: string; price: number; qty: number }[];
  }> = {},
) => ({
  noReceipt: "TRX-001",
  soldAt: "2026-12-13T18:00:00.000Z",
  total: 50000,
  amountPaid: 60000,
  change: 10000,
  items: [
    { productName: "Kopi Susu", price: 25000, qty: 2 },
    { productName: "Teh Manis", price: 10000, qty: 1 },
  ],
  ...overrides,
});

describe("localDateKey", () => {
  it("shifts ISO timestamps by utcOffsetMinutes", () => {
    expect(localDateKey("2026-12-13T18:00:00.000Z", 420)).toBe("2026-12-14");
    expect(localDateKey("2026-12-13T18:00:00.000Z", 0)).toBe("2026-12-13");
  });
});

describe("formatTransactionsCsv", () => {
  it("shifts soldAt to local time and formats items", () => {
    expect(formatTransactionsCsv([row()], 420)).toBe(
      [
        "no_receipt,sold_at,total,amount_paid,change,items",
        "TRX-001,2026-12-14 01:00,50000,60000,10000,\"2x Kopi Susu (25000); 1x Teh Manis (10000)\"",
        "",
      ].join("\n"),
    );
    expect(
      formatTransactionsCsv([row()], 0, false).startsWith(
        "TRX-001,2026-12-13 18:00",
      ),
    ).toBe(true);
  });

  it("neutralizes CSV formula injection and quotes cells with commas/quotes", () => {
    const unsafe = formatTransactionsCsv(
      [
        row({
          noReceipt: "=SUM(A1:A9)",
          items: [
            {
              productName: 'Teh "+1", Kue, "Lembut',
              price: 5000,
              qty: 1,
            },
          ],
        }),
      ],
      0,
    );
    expect(unsafe).toContain("'=SUM(A1:A9)");
    expect(unsafe).toContain(
      '"1x Teh ""+1"", Kue, ""Lembut (5000)"',
    );
    expect(
      formatTransactionsCsv([row({ noReceipt: " =SUM(1,2)" })], 0),
    ).toContain("' =SUM(1,2)");
    expect(
      formatTransactionsCsv([row({ noReceipt: "\n=1+1" })], 0),
    ).toContain("'\n=1+1");
    expect(formatTransactionsCsv([], 0, false)).toBe("");
  });

  it("includes escaped cashier column when includeCashier is true", () => {
    const csv = formatTransactionsCsv(
      [row({ cashierName: "=Budi" })],
      420,
      true,
      true,
    );
    expect(csv).toBe(
      [
        "no_receipt,cashier,sold_at,total,amount_paid,change,items",
        'TRX-001,\'=Budi,2026-12-14 01:00,50000,60000,10000,"2x Kopi Susu (25000); 1x Teh Manis (10000)"',
        "",
      ].join("\n"),
    );
  });
});

describe("multi-kasir permissions and schemas", () => {
  it("grants products:manage and reports:read-any to admin only", () => {
    expect(
      roleHasPermission("admin", {
        products: ["manage"],
        reports: ["read-any"],
      }),
    ).toBe(true);
    expect(roleHasPermission("user", { products: ["manage"] })).toBe(false);
    expect(roleHasPermission("user", { reports: ["read-any"] })).toBe(false);
    expect(roleHasPermission(null, { products: ["manage"] })).toBe(false);
  });

  it("validates syncProductsSchema and listProductsQuerySchema", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(
      syncProductsSchema.safeParse({
        products: [
          {
            id,
            name: "Kopi Susu",
            price: 12000,
            stock: null,
            deletedAt: null,
            updatedAt: "2026-12-14T10:00:00.000Z",
          },
        ],
      }).success,
    ).toBe(true);

    expect(syncProductsSchema.safeParse({ products: [] }).success).toBe(false);
    expect(
      syncProductsSchema.safeParse({
        products: [
          {
            id,
            name: "Kopi Susu",
            price: 0,
            stock: 5,
            deletedAt: null,
            updatedAt: "2026-12-14T10:00:00.000Z",
          },
        ],
      }).success,
    ).toBe(false);

    expect(listProductsQuerySchema.safeParse({}).success).toBe(true);
    expect(
      listProductsQuerySchema.safeParse({ since: "2026-12-14T00:00:00.000Z" })
        .success,
    ).toBe(true);
    expect(listProductsQuerySchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it("validates admin report schemas with optional cashierId", () => {
    expect(
      adminDailyReportQuerySchema.safeParse({
        from: "2026-12-13T17:00:00.000Z",
        to: "2026-12-14T17:00:00.000Z",
        cashierId: "kasir-1",
      }).success,
    ).toBe(true);

    expect(
      adminPeriodReportQuerySchema.safeParse({
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-08T00:00:00.000Z",
        utcOffsetMinutes: 420,
        cashierId: "kasir-1",
      }).success,
    ).toBe(true);

    expect(
      adminPeriodReportQuerySchema.safeParse({
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-08T00:00:00.000Z",
        cashierId: "",
      }).success,
    ).toBe(false);
  });
});
