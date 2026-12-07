import { z } from "zod";

const productName = z.string().trim().min(1).max(120);
const noReceipt = z.string().trim().min(1).max(40);
const rupiahPositive = z.number().int().positive();
const rupiahNonNegative = z.number().int().min(0);

export const syncTransactionItemSchema = z
  .object({
    productId: z.string().uuid().nullable(),
    productName,
    price: rupiahPositive,
    qty: z.number().int().positive(),
  })
  .strict();

export const syncTransactionSchema = z
  .object({
    id: z.string().uuid(),
    noReceipt,
    total: rupiahPositive,
    amountPaid: rupiahNonNegative,
    change: rupiahNonNegative,
    soldAt: z.iso.datetime(),
    items: z.array(syncTransactionItemSchema).min(1).max(100),
  })
  .strict()
  .superRefine((value, ctx) => {
    const expectedTotal = value.items.reduce(
      (sum, item) => sum + item.price * item.qty,
      0,
    );
    if (value.total !== expectedTotal) {
      ctx.addIssue({
        code: "custom",
        path: ["total"],
        message: "Transaction total must equal the sum of its items.",
      });
    }
    if (value.amountPaid < value.total) {
      ctx.addIssue({
        code: "custom",
        path: ["amountPaid"],
        message: "Amount paid cannot be less than total.",
      });
    }
    if (value.change !== value.amountPaid - value.total) {
      ctx.addIssue({
        code: "custom",
        path: ["change"],
        message: "Change must equal amountPaid minus total.",
      });
    }
  });

// Capped at 25 transactions per batch so payloads stay well under 100 kB.
export const syncTransactionsSchema = z
  .object({
    transactions: z.array(syncTransactionSchema).min(1).max(25),
  })
  .strict();

export const listTransactionsSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export type SyncTransactionItemInput = z.infer<
  typeof syncTransactionItemSchema
>;
export type SyncTransactionInput = z.infer<typeof syncTransactionSchema>;
export type SyncTransactionsInput = z.infer<typeof syncTransactionsSchema>;
export type ListTransactionsInput = z.infer<typeof listTransactionsSchema>;
