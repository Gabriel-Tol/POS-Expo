import { queryOptions } from "@tanstack/react-query";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import type { PeriodReportDto } from "@starter/shared/types";
import { ApiError } from "@/lib/api/client";
import { refreshSession } from "@/lib/auth-client";
import { fetchDailyReport, fetchPeriodCsv, fetchPeriodReport } from "./api";
import {
  buildPeriodCsv,
  dayKey,
  dayWindow,
  mergeDailyReport,
  mergePeriodReport,
  periodWindow,
  summarize,
  summarizePeriod,
  type DailyReport,
  type PeriodMode,
} from "./report";
import { getDailyReport, getPeriodTransactions } from "./store";

export const reportsKeys = {
  all: ["reports"] as const,
  daily: (key: string, userId?: string | null) =>
    [...reportsKeys.all, "daily", key, userId ?? "anon"] as const,
  period: (mode: PeriodMode, userId?: string | null, day = dayKey(new Date())) =>
    [...reportsKeys.all, "period", mode, day, userId ?? "anon"] as const,
};

export async function loadMergedDailyReport(
  day: Date,
  userId?: string | null,
  signal?: AbortSignal,
): Promise<DailyReport> {
  if (!userId) return summarize([], []);
  const local = await getDailyReport(day, userId);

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
    enabled: Boolean(userId),
    networkMode: "offlineFirst" as const,
  });
}

export async function loadMergedPeriodReport(
  mode: PeriodMode,
  userId?: string | null,
  options: { signal?: AbortSignal; now?: Date } = {},
): Promise<PeriodReportDto> {
  if (!userId) return summarizePeriod([], [], 0);

  const { from, to, utcOffsetMinutes } = periodWindow(mode, options.now);
  const local = await getPeriodTransactions(from, to, userId);
  try {
    const server = await fetchPeriodReport(
      from,
      to,
      utcOffsetMinutes,
      options.signal,
    );
    return mergePeriodReport(local.rows, local.itemRows, server, utcOffsetMinutes);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error instanceof ApiError && error.status === 401) {
      refreshSession();
    }
    return summarizePeriod(local.rows, local.itemRows, utcOffsetMinutes);
  }
}

export function periodReportQuery(
  mode: PeriodMode,
  userId?: string | null,
  now: Date = new Date(),
) {
  return queryOptions({
    queryKey: reportsKeys.period(mode, userId, dayKey(now)),
    queryFn: ({ signal }) => loadMergedPeriodReport(mode, userId, { signal, now }),
    enabled: Boolean(userId),
    networkMode: "offlineFirst" as const,
  });
}

export type ExportResult =
  | { ok: true; method: "shared" | "copied" }
  | { ok: false; message: string };

export async function exportPeriodReport(
  mode: PeriodMode,
  userId: string,
): Promise<ExportResult> {
  const { from, to, utcOffsetMinutes } = periodWindow(mode);

  let csv: string;
  try {
    const serverCsv = await fetchPeriodCsv(from, to, utcOffsetMinutes);
    const local = await getPeriodTransactions(from, to, userId);
    const pendingIds = new Set(
      local.rows
        .filter((row) => row.sync_status === "pending")
        .map((row) => row.id),
    );
    const pendingRows = local.rows.filter((row) => pendingIds.has(row.id));
    const pendingItems = local.itemRows.filter((item) =>
      pendingIds.has(item.transaction_id),
    );
    // Appending keeps the header from the server response instead of
    // repeating it before the local rows.
    csv =
      pendingRows.length === 0
        ? serverCsv
        : serverCsv +
          buildPeriodCsv(pendingRows, pendingItems, utcOffsetMinutes, false);
  } catch (error) {
    // 422 means the server refused the range, so a local-only backup would
    // silently be missing every other device's sales.
    if (error instanceof ApiError && error.status === 422) {
      return { ok: false, message: error.message };
    }
    if (error instanceof ApiError && error.status === 401) {
      refreshSession();
    }
    const local = await getPeriodTransactions(from, to, userId);
    csv = buildPeriodCsv(local.rows, local.itemRows, utcOffsetMinutes);
  }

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
