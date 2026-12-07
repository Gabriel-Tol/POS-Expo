import type { DataResponse, SyncTransactionsResult } from "@starter/shared/types";
import type { SyncTransactionInput } from "@starter/shared/validators/transactions";
import { apiFetch } from "@/lib/api/client";

export async function pushTransactionsBatch(
  transactions: SyncTransactionInput[],
): Promise<SyncTransactionsResult> {
  const res = await apiFetch<DataResponse<SyncTransactionsResult>>(
    "/api/transactions/sync",
    { method: "POST", body: { transactions } },
  );
  return res.data;
}
