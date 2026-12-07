import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UpdateProductInput } from "@starter/shared/validators/products";
import { createProduct, deleteProduct, updateProduct } from "./store";
import { productsKeys, productsListQuery } from "./queries";

// Components touch products only through these hooks.
export function useProducts(search: string) {
  return useQuery(productsListQuery(search));
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createProduct,
    networkMode: "offlineFirst",
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProductInput }) =>
      updateProduct(id, input),
    networkMode: "offlineFirst",
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteProduct,
    networkMode: "offlineFirst",
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productsKeys.all }),
  });
}
