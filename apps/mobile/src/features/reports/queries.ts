import { queryOptions } from "@tanstack/react-query";
import { dayKey } from "./report";
import { getDailyReport } from "./store";

export const reportsKeys = {
  all: ["reports"] as const,
  daily: (key: string) => [...reportsKeys.all, "daily", key] as const,
};

export function dailyReportQuery(day: Date) {
  return queryOptions({
    queryKey: reportsKeys.daily(dayKey(day)),
    queryFn: () => getDailyReport(day),
    networkMode: "offlineFirst" as const,
  });
}
