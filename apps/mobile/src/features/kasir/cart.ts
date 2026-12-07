import type { CheckoutLineInput } from "@starter/shared/validators/products";

// Pure cart logic — no React, no SQLite — so the money math is unit-testable.
export type CartProduct = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
};
export type CartLine = {
  productId: string;
  name: string;
  price: number;
  qty: number;
  stock: number | null;
};

export function findLine(lines: CartLine[], productId: string) {
  return lines.find((line) => line.productId === productId);
}

// null stock = unlimited. Otherwise the cart may hold at most `stock` units.
export function canAdd(lines: CartLine[], product: CartProduct): boolean {
  if (product.stock === null) return true;
  return (findLine(lines, product.id)?.qty ?? 0) < product.stock;
}

export function addLine(lines: CartLine[], product: CartProduct): CartLine[] {
  if (!canAdd(lines, product)) return lines;
  const existing = findLine(lines, product.id);
  if (existing)
    return lines.map((line) =>
      line.productId === product.id ? { ...line, qty: line.qty + 1 } : line,
    );
  return [
    ...lines,
    {
      productId: product.id,
      name: product.name,
      price: product.price,
      qty: 1,
      stock: product.stock,
    },
  ];
}

export function setQty(
  lines: CartLine[],
  productId: string,
  qty: number,
): CartLine[] {
  return lines.map((line) => {
    if (line.productId !== productId) return line;
    const max = line.stock ?? Number.POSITIVE_INFINITY;
    return { ...line, qty: Math.max(1, Math.min(qty, max)) };
  });
}

export function removeLine(lines: CartLine[], productId: string): CartLine[] {
  return lines.filter((line) => line.productId !== productId);
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.qty, 0);
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.price * line.qty, 0);
}

export function changeDue(total: number, amountPaid: number): number {
  return amountPaid - total;
}

// null when the sale can go through; otherwise the message to show the cashier.
export function checkoutError(
  lines: CartLine[],
  amountPaid: number,
): string | null {
  if (lines.length === 0) return "Keranjang kosong.";
  if (amountPaid < cartTotal(lines)) return "Uang diterima kurang dari total.";
  return null;
}

export function toCheckoutLines(lines: CartLine[]): CheckoutLineInput[] {
  return lines.map((line) => ({
    productId: line.productId,
    name: line.name,
    price: line.price,
    qty: line.qty,
  }));
}
