import { describe, expect, it } from "@jest/globals";
import {
  addLine,
  canAdd,
  cartTotal,
  changeDue,
  checkoutError,
  removeLine,
  setQty,
  toCheckoutLines,
  type CartLine,
  type CartProduct,
} from "@/features/kasir/cart";

const kopi: CartProduct = { id: "p1", name: "Kopi", price: 12000, stock: 10 };
const teh: CartProduct = { id: "p2", name: "Teh", price: 5000, stock: 1 };
const roti: CartProduct = { id: "p3", name: "Roti", price: 8000, stock: null };

describe("cart", () => {
  it("adds a product once and increments its quantity", () => {
    let lines: CartLine[] = [];
    lines = addLine(lines, kopi);
    lines = addLine(lines, kopi);
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(2);
    expect(cartTotal(lines)).toBe(24000);
  });

  it("refuses to exceed tracked stock", () => {
    let lines: CartLine[] = [];
    lines = addLine(lines, teh);
    expect(canAdd(lines, teh)).toBe(false);
    const after = addLine(lines, teh);
    expect(after[0].qty).toBe(1);
  });

  it("never runs out of stock for untracked products", () => {
    let lines: CartLine[] = [];
    for (let i = 0; i < 50; i++) lines = addLine(lines, roti);
    expect(lines[0].qty).toBe(50);
  });

  it("clamps quantity between 1 and the stock on hand", () => {
    const lines: CartLine[] = [
      { productId: "p1", name: "Kopi", price: 12000, qty: 3, stock: 10 },
    ];
    expect(setQty(lines, "p1", 0)[0].qty).toBe(1);
    expect(setQty(lines, "p1", 99)[0].qty).toBe(10);
    expect(removeLine(lines, "p1")).toHaveLength(0);
  });

  it("computes the change due and blocks underpayment", () => {
    const lines = addLine([], kopi); // 12000
    expect(changeDue(12000, 20000)).toBe(8000);
    expect(checkoutError(lines, 20000)).toBeNull();
    expect(checkoutError(lines, 11999)).toBe(
      "Uang diterima kurang dari total.",
    );
    expect(checkoutError([], 1000)).toBe("Keranjang kosong.");
  });

  it("converts lines into the shared checkout input", () => {
    const lines = addLine([], kopi);
    expect(toCheckoutLines(lines)).toEqual([
      { productId: "p1", name: "Kopi", price: 12000, qty: 1 },
    ]);
  });
});
