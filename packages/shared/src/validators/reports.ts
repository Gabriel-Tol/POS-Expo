import { z } from "zod";

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;

export const dailyReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
  })
  .strict()
  .superRefine((value, ctx) => {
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
    if (toMs - fromMs > MAX_WINDOW_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "Daily report window cannot exceed 24 hours.",
      });
    }
  });

export type DailyReportQueryInput = z.infer<typeof dailyReportQuerySchema>;

const MAX_PERIOD_WINDOW_MS = 93 * 24 * 60 * 60 * 1000;

export const periodReportQuerySchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
    utcOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  })
  .strict()
  .superRefine((value, ctx) => {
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
    if (toMs - fromMs > MAX_PERIOD_WINDOW_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "Period report window cannot exceed 93 days.",
      });
    }
  });

export type PeriodReportQueryInput = z.infer<typeof periodReportQuerySchema>;
