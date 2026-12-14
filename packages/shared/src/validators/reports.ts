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
