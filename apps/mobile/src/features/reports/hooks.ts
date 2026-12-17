import { useQuery } from "@tanstack/react-query";
import { dailyReportQuery, periodReportQuery } from "./queries";
import type { PeriodMode } from "./report";

export function useDailyReport(day: Date) {
  return useQuery(dailyReportQuery(day));
}

export function usePeriodReport(mode: PeriodMode, now?: Date) {
  return useQuery(periodReportQuery(mode, now));
}
