import { z } from "zod";

// Input schemas for the cashier app (Fase 1: validated on the device;
// v1.1 reuses them when transactions sync to the API).
const name = z
  .string()
  .trim()
  .min(1, "Nama wajib diisi.")
  .max(120, "Nama maksimal 120 karakter.");
const price = z
  .number()
  .int("Harga harus bilangan bulat.")
  .positive("Harga harus lebih dari 0.");
// null = stock not tracked (always available).
const stock = z
  .number()
  .int("Stok harus bilangan bulat.")
  .min(0, "Stok tidak boleh negatif.")
  .nullable();

export const createProductSchema = z
  .object({ name, price, stock: stock.default(null) })
  .strict();
export const updateProductSchema = z
  .object({
    name: name.optional(),
    price: price.optional(),
    stock: stock.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.price !== undefined ||
      value.stock !== undefined,
    "Provide a field to update.",
  );
export const productIdSchema = z.string().uuid();

export const checkoutLineSchema = z
  .object({
    productId: productIdSchema,
    name,
    price,
    qty: z.number().int().positive("Jumlah harus lebih dari 0."),
  })
  .strict();
export const checkoutSchema = z
  .object({
    amountPaid: z.number().int().min(0, "Uang diterima tidak valid."),
    lines: z
      .array(checkoutLineSchema)
      .min(1, "Keranjang kosong.")
      .max(100),
  })
  .strict();

export const syncProductItemSchema = z
  .object({
    id: productIdSchema,
    name,
    price,
    stock,
    deletedAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime(),
  })
  .strict();

export const syncProductsSchema = z
  .object({
    products: z.array(syncProductItemSchema).min(1).max(100),
  })
  .strict();

export const listProductsQuerySchema = z
  .object({
    since: z.iso.datetime().optional(),
  })
  .strict();

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CheckoutLineInput = z.infer<typeof checkoutLineSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type SyncProductItemInput = z.infer<typeof syncProductItemSchema>;
export type SyncProductsInput = z.infer<typeof syncProductsSchema>;
export type ListProductsQueryInput = z.infer<typeof listProductsQuerySchema>;
