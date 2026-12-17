import { describe, expect, it } from "@jest/globals";
import { dayWindow } from "@/features/reports/report";

describe("dayWindow", () => {
  it("returns local midnight start and next midnight as ISO strings", () => {
    const day = new Date(2026, 11, 14, 15, 30);
    const { from, to } = dayWindow(day);
    const start = new Date(2026, 11, 14, 0, 0, 0, 0);
    const end = new Date(2026, 11, 15, 0, 0, 0, 0);
    expect(from).toBe(start.toISOString());
    expect(to).toBe(end.toISOString());
  });
});
