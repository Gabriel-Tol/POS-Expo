import { z } from "zod";

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;

function checkRange(
  value: { from: string; to: string },
  ctx: z.RefinementCtx,
  maxMs: number,
  maxMessage: string,
) {
  const fromMs = Date.parse(value.from);
  const toMs = Date.parse(value.to);
  if (fromMs >= toMs) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: "'to' must be after 'from'.",
    });
    return;
  }
  if (toMs - fromMs > maxMs) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: maxMessage,
    });
  }
}

export const dailyReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
  })
  .strict()
  .superRefine((value, ctx) =>
    checkRange(
      value,
      ctx,
      MAX_WINDOW_MS,
      "Daily report window cannot exceed 24 hours.",
    ),
  );

export type DailyReportQueryInput = z.infer<typeof dailyReportQuerySchema>;

const MAX_PERIOD_WINDOW_MS = 93 * 24 * 60 * 60 * 1000;

export const periodReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
    utcOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  })
  .strict()
  .superRefine((value, ctx) =>
    checkRange(
      value,
      ctx,
      MAX_PERIOD_WINDOW_MS,
      "Period report window cannot exceed 93 days.",
    ),
  );

export type PeriodReportQueryInput = z.infer<typeof periodReportQuerySchema>;

const optionalCashierId = z.string().trim().min(1).max(128).optional();

export const adminDailyReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
    cashierId: optionalCashierId,
  })
  .strict()
  .superRefine((value, ctx) =>
    checkRange(
      value,
      ctx,
      MAX_WINDOW_MS,
      "Daily report window cannot exceed 24 hours.",
    ),
  );

export type AdminDailyReportQueryInput = z.infer<
  typeof adminDailyReportQuerySchema
>;

export const adminPeriodReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
    utcOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
    cashierId: optionalCashierId,
  })
  .strict()
  .superRefine((value, ctx) =>
    checkRange(
      value,
      ctx,
      MAX_PERIOD_WINDOW_MS,
      "Period report window cannot exceed 93 days.",
    ),
  );

export type AdminPeriodReportQueryInput = z.infer<
  typeof adminPeriodReportQuerySchema
>;
