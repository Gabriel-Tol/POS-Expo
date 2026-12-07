import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CheckoutInput } from "@starter/shared/validators/products";
import { productsKeys } from "@/features/products/queries";
import { reportsKeys } from "@/features/reports/queries";
import { authClient } from "@/lib/auth-client";
import { saveTransaction } from "./store";

// A sale changes stock (products) and the daily totals (reports).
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
    },
  });
}
