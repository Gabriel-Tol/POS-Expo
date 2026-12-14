import { describe, expect, it } from "vitest";
import { dailyReportQuerySchema } from "@starter/shared/validators/reports";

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
