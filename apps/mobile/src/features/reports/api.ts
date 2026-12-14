import type { DailyReportDto, DataResponse } from "@starter/shared/types";
import { apiFetch } from "@/lib/api/client";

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
