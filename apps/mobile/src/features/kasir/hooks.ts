import { useMutation, useQueryClient } from "@tanstack/react-query";
import { productsKeys } from "@/features/products/queries";
import { reportsKeys } from "@/features/reports/queries";
import { saveTransaction } from "./store";

// A sale changes stock (products) and the daily totals (reports).
export function useCheckout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveTransaction,
    networkMode: "offlineFirst",
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      queryClient.invalidateQueries({ queryKey: reportsKeys.all });
    },
  });
}
