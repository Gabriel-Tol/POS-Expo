import type {
  DataResponse,
  DailyReportDto,
  PeriodReportDto,
} from "@starter/shared/types";
import { apiFetch, apiFetchText } from "@/lib/api/client";

export async function fetchDailyReport(
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<DailyReportDto> {
  const { data } = await apiFetch<DataResponse<DailyReportDto>>(
    "/api/reports/daily",
    {
      query: { from, to },
      signal,
    },
  );
  return data;
}

export async function fetchPeriodReport(
  from: string,
  to: string,
  utcOffsetMinutes: number,
  signal?: AbortSignal,
): Promise<PeriodReportDto> {
  const { data } = await apiFetch<DataResponse<PeriodReportDto>>(
    "/api/reports/summary",
    {
      query: { from, to, utcOffsetMinutes },
      signal,
    },
  );
  return data;
}

export async function fetchPeriodCsv(
  from: string,
  to: string,
  utcOffsetMinutes: number,
  signal?: AbortSignal,
): Promise<string> {
  return apiFetchText("/api/reports/export", {
    query: { from, to, utcOffsetMinutes },
    signal,
  });
}

export async function fetchAdminDailyReport(
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<DailyReportDto> {
  const { data } = await apiFetch<DataResponse<DailyReportDto>>(
    "/api/admin/reports/daily",
    {
      query: { from, to },
      signal,
    },
  );
  return data;
}

export async function fetchAdminPeriodReport(
  from: string,
  to: string,
  utcOffsetMinutes: number,
  signal?: AbortSignal,
): Promise<PeriodReportDto> {
  const { data } = await apiFetch<DataResponse<PeriodReportDto>>(
    "/api/admin/reports/summary",
    {
      query: { from, to, utcOffsetMinutes },
      signal,
    },
  );
  return data;
}

export async function fetchAdminPeriodCsv(
  from: string,
  to: string,
  utcOffsetMinutes: number,
  signal?: AbortSignal,
): Promise<string> {
  return apiFetchText("/api/admin/reports/export", {
    query: { from, to, utcOffsetMinutes },
    signal,
  });
}
