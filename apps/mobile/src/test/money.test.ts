import { describe, expect, it } from "@jest/globals";
import { formatRupiah, parseAmount } from "@/lib/money";

describe("formatRupiah", () => {
  it("groups thousands with dots", () => {
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(12500)).toBe("Rp12.500");
    expect(formatRupiah(1_234_567)).toBe("Rp1.234.567");
  });

  it("keeps a minus sign in front for negatives", () => {
    expect(formatRupiah(-2000)).toBe("-Rp2.000");
  });
});

describe("parseAmount", () => {
  it("reads whatever a user types into a money field", () => {
    expect(parseAmount("12.500")).toBe(12500);
    expect(parseAmount("Rp 12500")).toBe(12500);
    expect(parseAmount("abc")).toBe(0);
    expect(parseAmount("")).toBe(0);
  });
});
