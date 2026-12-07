import { useQuery } from "@tanstack/react-query";
import { dailyReportQuery } from "./queries";

export function useDailyReport(day: Date) {
  return useQuery(dailyReportQuery(day));
}
