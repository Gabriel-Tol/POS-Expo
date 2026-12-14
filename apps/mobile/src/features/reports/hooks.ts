import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { dailyReportQuery, periodReportQuery } from "./queries";
import type { PeriodMode } from "./report";

export function useDailyReport(day: Date) {
  const { data: session } = authClient.useSession();
  return useQuery(dailyReportQuery(day, session?.user.id ?? null));
}

export function usePeriodReport(mode: PeriodMode, now?: Date) {
  const { data: session } = authClient.useSession();
  return useQuery(periodReportQuery(mode, session?.user.id ?? null, now));
}
