import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CheckoutInput } from "@starter/shared/validators/products";
import { productsKeys } from "@/features/products/queries";
import { reportsKeys } from "@/features/reports/queries";
import { saveTransaction } from "./store";

export function useCheckout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CheckoutInput) => saveTransaction(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productsKeys.all });
      queryClient.invalidateQueries({ queryKey: reportsKeys.all });
    },
  });
}
