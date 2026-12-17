import { queryOptions } from "@tanstack/react-query";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import {
  buildPeriodCsv,
  dayKey,
  periodWindow,
  summarizePeriod,
  type DailyReport,
  type PeriodMode,
} from "./report";
import { getDailyReport, getPeriodTransactions } from "./store";

export const reportsKeys = {
  all: ["reports"] as const,
  daily: (key: string) => [...reportsKeys.all, "daily", key] as const,
  period: (mode: PeriodMode, day = dayKey(new Date())) =>
    [...reportsKeys.all, "period", mode, day] as const,
};

export async function loadDailyReport(day: Date): Promise<DailyReport> {
  return getDailyReport(day);
}

export function dailyReportQuery(day: Date) {
  return queryOptions({
    queryKey: reportsKeys.daily(dayKey(day)),
    queryFn: () => loadDailyReport(day),
    networkMode: "offlineFirst" as const,
  });
}

export async function loadPeriodReport(
  mode: PeriodMode,
  now: Date = new Date(),
) {
  const { from, to, utcOffsetMinutes } = periodWindow(mode, now);
  const local = await getPeriodTransactions(from, to);
  return summarizePeriod(local.rows, local.itemRows, utcOffsetMinutes);
}

export function periodReportQuery(mode: PeriodMode, now: Date = new Date()) {
  return queryOptions({
    queryKey: reportsKeys.period(mode, dayKey(now)),
    queryFn: () => loadPeriodReport(mode, now),
    networkMode: "offlineFirst" as const,
  });
}

export type ExportResult =
  { ok: true; method: "shared" | "copied" } | { ok: false; message: string };

export async function exportPeriodReport(
  mode: PeriodMode,
): Promise<ExportResult> {
  const { from, to, utcOffsetMinutes } = periodWindow(mode);
  const local = await getPeriodTransactions(from, to);
  const csv = buildPeriodCsv(local.rows, local.itemRows, utcOffsetMinutes);

  try {
    const res = await Share.share({ message: csv, title: "Laporan Kasir" });
    if (res.action !== Share.dismissedAction) {
      return { ok: true, method: "shared" };
    }
  } catch {
    // Share sheet unavailable (e.g. web/unsupported); fall through to clipboard.
  }
  await setStringAsync(csv);
  return { ok: true, method: "copied" };
}
