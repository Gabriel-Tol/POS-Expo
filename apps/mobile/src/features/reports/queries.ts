import { queryOptions } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/client";
import { refreshSession } from "@/lib/auth-client";
import { fetchDailyReport } from "./api";
import {
  dayKey,
  dayWindow,
  mergeDailyReport,
  type DailyReport,
} from "./report";
import { getDailyReport } from "./store";

export const reportsKeys = {
  all: ["reports"] as const,
  daily: (key: string, userId?: string | null) =>
    [...reportsKeys.all, "daily", key, userId ?? "anon"] as const,
};

export async function loadMergedDailyReport(
  day: Date,
  userId?: string | null,
  signal?: AbortSignal,
): Promise<DailyReport> {
  const local = await getDailyReport(day, userId);
  if (!userId) return local;

  const { from, to } = dayWindow(day);
  try {
    const server = await fetchDailyReport(from, to, signal);
    return mergeDailyReport(local, server);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError && error.status === 401) {
      refreshSession();
    }
    return local;
  }
}

export function dailyReportQuery(day: Date, userId?: string | null) {
  return queryOptions({
    queryKey: reportsKeys.daily(dayKey(day), userId),
    queryFn: ({ signal }) => loadMergedDailyReport(day, userId, signal),
    networkMode: "offlineFirst" as const,
  });
}
