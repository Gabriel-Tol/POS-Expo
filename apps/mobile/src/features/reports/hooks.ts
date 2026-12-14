import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { dailyReportQuery } from "./queries";

export function useDailyReport(day: Date) {
  const { data: session } = authClient.useSession();
  return useQuery(dailyReportQuery(day, session?.user.id ?? null));
}
