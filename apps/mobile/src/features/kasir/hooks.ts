import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CheckoutInput } from "@starter/shared/validators/products";
import { productsKeys } from "@/features/products/queries";
import { reportsKeys } from "@/features/reports/queries";
import { syncKeys } from "@/features/sync/hooks";
import { resetSyncBackoff, runSync } from "@/features/sync/sync";
import { authClient, refreshSession } from "@/lib/auth-client";
import { saveTransaction } from "./store";

// A sale changes stock (products), daily totals (reports), and pending sync.
export function useCheckout() {
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;

  return useMutation({
    mutationFn: (input: CheckoutInput) => saveTransaction(input, userId),
    networkMode: "offlineFirst",
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      queryClient.invalidateQueries({ queryKey: reportsKeys.all });
      queryClient.invalidateQueries({ queryKey: syncKeys.all });
      if (userId) {
        resetSyncBackoff({ resumeAutoRetry: true });
        void runSync(userId, {
          rerunIfActive: true,
          onBatchSynced: () => {
            queryClient.invalidateQueries({ queryKey: syncKeys.all });
            queryClient.invalidateQueries({ queryKey: reportsKeys.all });
          },
        }).then((res) => {
          if (res.stoppedReason === "auth") refreshSession();
        });
      }
    },
  });
}
