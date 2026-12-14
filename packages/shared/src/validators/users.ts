import { z } from "zod";

export const createCashierSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
  })
  .strict();

export type CreateCashierInput = z.infer<typeof createCashierSchema>;
